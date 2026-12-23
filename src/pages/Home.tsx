import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Music2, Users, MoreVertical, Play, Pause, ListMusic, Library, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '../hooks/useAuth';
import { useSongs, useRecentlyPlayed, SONGS_QUERY_KEY } from '../hooks/useSongs';
import { useMyPlaylists } from '../hooks/usePlaylists';
import { useFriendships } from '../hooks/useFriends';
import { usePlayer } from '../hooks/usePlayer';
import { useSync } from '../contexts/SyncContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchYTMusicRecommended } from '../services/ytmusicClient';
import { ytHomeFeed, type BrowseItem } from '../services/ytBrowse';
import { streamYTMusicTrack, type YTMusicResult } from '../services/songs';
import { resolveCover, getTimeGreeting, enhanceCoverUrl } from '../utils/formatTime';
import { extractCardPalette, getFallbackPalette, type CardPalette } from '../utils/cardColor';
import { SongActionMenu } from '../components/common/SongActionMenu';
import type { Song, Playlist } from '../types/music';



// ─── Reference-Style Color-Matched Song Banner Card (No Numbers) ─────────────
interface ColoredSongCardProps {
  song: Song;
  queue: Song[];
  isCurrent: boolean;
  isPlaying: boolean;
  playlists: Playlist[];
  onPlay: (song: Song, queue: Song[]) => void;
  onTogglePlay: () => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
}

const ColoredSongCard: React.FC<ColoredSongCardProps> = React.memo(
  ({
    song,
    queue,
    isCurrent,
    isPlaying,
    playlists,
    onPlay,
    onTogglePlay,
    onPlayNext,
    onAddToQueue,
  }) => {
    const cover = resolveCover(song);
    const [palette, setPalette] = useState<CardPalette>(() => getFallbackPalette(song.id));

    useEffect(() => {
      let active = true;
      if (!cover) return;
      extractCardPalette(cover, song.id).then((res) => {
        if (active) setPalette(res);
      });
      return () => {
        active = false;
      };
    }, [cover, song.id]);

    const handleClick = useCallback(
      () => (isCurrent ? onTogglePlay() : onPlay(song, queue)),
      [isCurrent, onTogglePlay, onPlay, song, queue]
    );

    const titleColor = palette.isLight ? 'text-zinc-950' : 'text-white';
    const subColor = palette.isLight ? 'text-zinc-800/80' : 'text-white/75';
    const iconColor = palette.isLight ? 'text-zinc-900/80 hover:text-black' : 'text-white/80 hover:text-white';

    return (
      <div
        onClick={handleClick}
        style={{
          backgroundColor: palette.bg,
          contentVisibility: 'auto',
          containIntrinsicSize: '72px',
        }}
        className={`group relative w-full flex items-center gap-3.5 px-2.5 py-2 rounded-[18px] cursor-pointer select-none transition-transform duration-150 active:scale-[0.985] shadow-md shadow-black/30 ${
          isCurrent ? 'ring-2 ring-white/80' : ''
        }`}
      >
        {/* Left Artwork */}
        <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-black/25 flex-shrink-0 shadow-sm">
          {cover ? (
            <img
              src={cover}
              alt={song.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Music2 className={`h-6 w-6 ${subColor}`} />
            </div>
          )}

          {isCurrent && (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
              {isPlaying ? (
                <Pause className="h-5 w-5 text-white fill-white" />
              ) : (
                <Play className="h-5 w-5 text-white fill-white ml-0.5" />
              )}
            </div>
          )}
        </div>

        {/* Title & Artist */}
        <div className="flex-1 min-w-0">
          <p className={`text-[15px] font-bold truncate leading-snug ${titleColor}`}>
            {song.title}
          </p>
          <p className={`text-xs font-medium truncate mt-0.5 ${subColor}`}>
            {song.artist?.name ?? 'Unknown Artist'}
          </p>
        </div>

        {/* Right Action Icon */}
        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0 pr-0.5">
          <SongActionMenu
            song={song}
            playlists={playlists}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
          >
            <div className={`p-2 transition-colors ${iconColor}`}>
              <MoreVertical className="h-5 w-5" />
            </div>
          </SongActionMenu>
        </div>
      </div>
    );
  }
);
ColoredSongCard.displayName = 'ColoredSongCard';

// ─── Home Page ───────────────────────────────────────────────────────────────
export const Home: React.FC = () => {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const { data: songs = [], isLoading: songsLoading } = useSongs();
  const { data: recentSongs = [], isLoading: recentLoading } = useRecentlyPlayed(Boolean(user));
  const { data: myPlaylists = [] } = useMyPlaylists(user?.id);
  const { pendingRequests } = useSync();
  const { data: allFriendships = [] } = useFriendships(user?.id ?? '');
  const { playSong, currentSong, isPlaying, togglePlay, playNext, addToQueue } = usePlayer();

  const queryClient = useQueryClient();
  const { data: recommended = [], isLoading: recLoading } = useQuery({
    queryKey: ['ytmusic_recommended'],
    queryFn: fetchYTMusicRecommended,
    staleTime: 1000 * 60 * 15,
  });

  const [homeShelves, setHomeShelves] = useState<{ title: string; items: BrowseItem[] }[]>([]);

  useEffect(() => {
    let cancelled = false;
    ytHomeFeed()
      .then((shelves) => {
        if (!cancelled) setHomeShelves(shelves || []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const [loadingRecId, setLoadingRecId] = useState<string | null>(null);

  const handlePlayRecommended = useCallback(
    async (item: YTMusicResult) => {
      if (loadingRecId) return;
      setLoadingRecId(item.id);
      try {
        const song = await streamYTMusicTrack(item);
        queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
        playSong(song, [song]);
      } catch {
        // ignore
      } finally {
        setLoadingRecId(null);
      }
    },
    [loadingRecId, queryClient, playSong]
  );

  const greeting = getTimeGreeting();
  const displayName = (profile?.display_name || profile?.username || 'there').toUpperCase();

  const unreadFriendRequests = allFriendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === user?.id
  ).length;
  const unread = pendingRequests.length + unreadFriendRequests;




  return (
    <div className="min-h-screen bg-black pb-36">
      {/* Lightweight Sticky Header (no heavy backdrop-blur for 60fps Android scroll) */}
      <div className="sticky top-0 z-20 bg-black/95 pt-safe border-b border-white/5">
        <div className="px-4 pt-4 pb-2.5 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-widest">
              {greeting}
            </p>
            <h1 className="text-xl font-extrabold font-outfit text-white leading-tight truncate">
              {displayName}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => nav('/sync')}
              className={`px-3 py-1.5 rounded-full border text-[11px] font-bold text-white flex items-center gap-1.5 active:scale-95 transition-transform cursor-pointer ${
                pendingRequests.length > 0
                  ? 'bg-zinc-700/60 border-zinc-500/60'
                  : 'bg-zinc-900 border-white/10'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-zinc-300" />
              Sync
              {pendingRequests.length > 0 && (
                <span className="bg-zinc-300 text-black text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center">
                  {pendingRequests.length}
                </span>
              )}
            </button>

            <button
              onClick={() => nav('/notifications')}
              className="relative p-2 rounded-full bg-zinc-900 border border-white/10 active:scale-95 transition-transform cursor-pointer"
            >
              <Bell className="h-4 w-4 text-zinc-300" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-zinc-300 border border-black" />
              )}
            </button>
          </div>
        </div>

        {/* Greeting stays; single "For You" feed (no All/Recently tabs) */}
      </div>

      {/* ── Made For You: square mix cards ── */}
      <div className="px-4 pt-4">
        <div className="flex items-end justify-between mb-3">
          <h2 className="text-lg font-extrabold text-white tracking-tight">Made For You</h2>
          <button
            onClick={() => nav('/library')}
            className="text-xs font-bold text-zinc-400 hover:text-white"
          >
            See all
          </button>
        </div>
        {recLoading ? (
          <div className="grid grid-cols-2 gap-3">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="aspect-square rounded-2xl bg-zinc-900/90 animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3">
            {recommended.slice(0, 8).map((item, i) => {
              const pal = getFallbackPalette(item.id);
              const isBusy = loadingRecId === item.id;
              return (
                <motion.button
                  key={`mfy-${item.id}`}
                  initial={{ opacity: 0, scale: 0.96 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.03, duration: 0.2 }}
                  onClick={() => handlePlayRecommended(item)}
                  className="group relative aspect-square rounded-2xl overflow-hidden text-left active:scale-[0.98] transition-transform cursor-pointer shadow-lg shadow-black/30"
                >
                  {item.thumbnail ? (
                    <img
                      src={enhanceCoverUrl(item.thumbnail) ?? ''}
                      alt=""
                      loading="lazy"
                      className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: pal.bg }}>
                      <Music2 className={`h-8 w-8 ${pal.isLight ? 'text-zinc-900' : 'text-white'}`} />
                    </div>
                  )}
                  <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                    <p className="text-sm font-extrabold text-white leading-tight truncate">{item.title}</p>
                    <p className="text-[11px] text-white/70 truncate mt-0.5">{item.artist}</p>
                  </div>
                  <span className="absolute top-2 right-2 w-8 h-8 rounded-full bg-white/90 text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                    {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                  </span>
                </motion.button>
              );
            })}
          </div>
        )}
      </div>

      {/* ── Made for you mixes / community mixes from the home feed ── */}
      {homeShelves.length > 0 && (
        <div className="px-4 pt-4">
          <h2 className="text-lg font-extrabold text-white tracking-tight mb-3">Mixes</h2>
          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {homeShelves.slice(0, 6).map((shelf, si) => (
              <button
                key={`mix-${si}`}
                onClick={() => {
                  const songItems = shelf.items.filter((it) => it.type === 'song') as BrowseItem[];
                  if (songItems.length > 0) {
                    // Build songs locally (no server registration) so a mix plays
                    // even when the API is unavailable; the player resolves the
                    // audio natively via ytmusic://<videoId>.
                    const tracks: Song[] = songItems.slice(0, 50).map((it) => ({
                      id: it.id,
                      title: it.title,
                      artist_id: null,
                      album_id: null,
                      duration: null,
                      genre: null,
                      release_year: null,
                      audio_url: `ytmusic://${it.id}`,
                      cover_image_url: it.thumbnail ?? null,
                      play_count: 0,
                      created_at: new Date().toISOString(),
                      updated_at: new Date().toISOString(),
                      artist: it.artists?.[0] ? { id: it.artists[0].id ?? '', name: it.artists[0].name ?? 'Unknown Artist', bio: null, image_url: null, created_at: '', updated_at: '' } : undefined,
                      album: it.album ? { id: it.album.id ?? '', title: it.album.name ?? '', artist_id: null, cover_image_url: null, release_year: null, created_at: '', updated_at: '' } : undefined,
                    }));
                    if (tracks.length > 0) playSong(tracks[0], tracks);
                  } else if (shelf.items[0]?.type === 'playlist') {
                    nav(`/ytplaylist/${shelf.items[0].id}`);
                  }
                }}
                className="relative w-[58%] max-w-[260px] flex-shrink-0 snap-start rounded-2xl overflow-hidden text-left active:scale-[0.98] transition-transform"
              >
                {shelf.items[0]?.thumbnail ? (
                  <img src={enhanceCoverUrl(shelf.items[0].thumbnail) ?? ''} alt="" loading="lazy" className="w-full h-32 object-cover" />
                ) : (
                  <div className="w-full h-32 bg-zinc-800 flex items-center justify-center"><Music2 className="h-7 w-7 text-zinc-500" /></div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/90 to-black/40">
                  <p className="text-[13px] font-extrabold text-white truncate">{shelf.title || 'Mix'}</p>
                  <p className="text-[11px] text-white/70 truncate">{shelf.items.length} tracks</p>
                </div>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* ── Your Library: square blocks ── */}
      <div className="px-4 pt-6">
        <h2 className="text-lg font-extrabold text-white tracking-tight mb-3">Your Library</h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => nav('/library')}
            className="aspect-square rounded-2xl bg-gradient-to-br from-zinc-800 to-zinc-900 border border-white/10 p-4 flex flex-col items-start justify-between active:scale-[0.98] transition-transform text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-zinc-700/70 flex items-center justify-center">
              <Library className="h-5 w-5 text-white" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-white">Your Library</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Playlists, albums, favorites</p>
            </div>
          </button>

          {myPlaylists.slice(0, 1).map((pl: any) => (
            <button
              key={`libpl-${pl.id}`}
              onClick={() => nav(`/playlist/${pl.id}`)}
              className="aspect-square rounded-2xl overflow-hidden relative active:scale-[0.98] transition-transform text-left"
            >
              {pl.cover_image_url ? (
                <img src={enhanceCoverUrl(pl.cover_image_url) ?? ''} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><ListMusic className="h-8 w-8 text-zinc-500" /></div>
              )}
              <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                <p className="text-sm font-extrabold text-white truncate">{pl.name}</p>
                <p className="text-[11px] text-white/70">Playlist</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* ── Recommended: horizontal square cards ── */}
      <div className="px-4 pt-6">
        <div className="flex items-end justify-between mb-3">
          <h2 className="text-lg font-extrabold text-white tracking-tight">Recommended</h2>
          <button onClick={() => nav('/library')} className="text-xs font-bold text-zinc-400 hover:text-white">
            See all
          </button>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
          {recommended.slice(0, 14).map((item, i) => {
            const pal = getFallbackPalette(item.id);
            const isBusy = loadingRecId === item.id;
            return (
              <motion.button
                key={`rec-${item.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.02, duration: 0.2 }}
                onClick={() => handlePlayRecommended(item)}
                className="relative w-[42%] max-w-[210px] aspect-square flex-shrink-0 rounded-2xl overflow-hidden text-left active:scale-[0.97] transition-transform cursor-pointer shadow-lg shadow-black/30 snap-start"
              >
                {item.thumbnail ? (
                  <img
                    src={enhanceCoverUrl(item.thumbnail) ?? ''}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: pal.bg }}>
                    <Music2 className={`h-8 w-8 ${pal.isLight ? 'text-zinc-900' : 'text-white'}`} />
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                  <p className="text-[13px] font-extrabold text-white leading-tight truncate">{item.title}</p>
                  <p className="text-[11px] text-white/70 truncate mt-0.5">{item.artist}</p>
                </div>
                <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white/90 text-black flex items-center justify-center shadow-md">
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Recently played (compact row) — keeps the feature without the old tab */}
      {recentSongs.length > 0 && (
        <div className="px-4 pt-6">
          <div className="flex items-end justify-between mb-3">
            <h2 className="text-lg font-extrabold text-white tracking-tight">Recently played</h2>
            <button onClick={() => nav('/library')} className="text-xs font-bold text-zinc-400 hover:text-white">
              See all
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {recentSongs.slice(0, 12).map((song) => (
              <button
                key={`rp-${song.id}`}
                onClick={() => playSong(song, recentSongs)}
                className="relative w-[38%] max-w-[180px] aspect-square flex-shrink-0 rounded-2xl overflow-hidden active:scale-[0.97] transition-transform group"
              >
                {resolveCover(song) ? (
                  <img src={enhanceCoverUrl(resolveCover(song)) ?? ''} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                ) : (
                  <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><Music2 className="h-7 w-7 text-zinc-500" /></div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 to-transparent">
                  <p className="text-[12px] font-bold text-white truncate">{song.title}</p>
                  <p className="text-[10px] text-white/70 truncate">{song.artist?.name ?? 'Unknown Artist'}</p>
                </div>
                <span className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-white/90 text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  {currentSong?.id === song.id && isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Loading/empty for the fallback list when recommended is empty */}
      {!recLoading && recommended.length === 0 && songs.length > 0 && (
        <div className="px-4 pt-6">
          <h2 className="text-lg font-extrabold text-white tracking-tight mb-3">All songs</h2>
          <div className="flex flex-col gap-2">
            {songs.slice(0, 12).map((song) => (
              <ColoredSongCard
                key={`all-${song.id}`}
                song={song}
                queue={songs}
                isCurrent={currentSong?.id === song.id}
                isPlaying={isPlaying}
                playlists={myPlaylists}
                onPlay={playSong}
                onTogglePlay={togglePlay}
                onPlayNext={playNext}
                onAddToQueue={addToQueue}
              />
            ))}
          </div>
        </div>
      )}

      {songsLoading && recentLoading && recommended.length === 0 && (
        <div className="px-4 pt-6 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-zinc-900/90 animate-pulse" />
          ))}
        </div>
      )}
    </div>
  );
};

export default Home;
