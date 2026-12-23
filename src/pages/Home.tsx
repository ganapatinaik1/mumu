import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Music2, Users, MoreVertical, Play, Pause, ListMusic } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../hooks/useAuth';
import { useSongs, useRecentlyPlayed, SONGS_QUERY_KEY } from '../hooks/useSongs';
import { useMyPlaylists } from '../hooks/usePlaylists';
import { useFriendships } from '../hooks/useFriends';
import { usePlayer } from '../hooks/usePlayer';
import { useSync } from '../contexts/SyncContext';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchYTMusicRecommended } from '../services/ytmusicClient';
import { streamYTMusicTrack, type YTMusicResult } from '../services/songs';
import { resolveCover, getTimeGreeting, enhanceCoverUrl } from '../utils/formatTime';
import { extractCardPalette, getFallbackPalette, type CardPalette } from '../utils/cardColor';
import { SongActionMenu } from '../components/common/SongActionMenu';
import type { Song, Playlist } from '../types/music';

type HomeTab = 'for_you' | 'all' | 'recent';

const PAGE_SIZE = 25;
const SMOOTH_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.8 };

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
const MadeForYouCard: React.FC<{
  title: string;
  subtitle: string;
  cover: string | null;
  onClick: () => void;
}> = ({ title, subtitle, cover, onClick }) => (
  <button
    onClick={onClick}
    className="w-[45%] max-w-[220px] flex items-center gap-3 rounded-xl bg-white/5 hover:bg-white/10 active:scale-[0.98] transition-all overflow-hidden text-left pr-2"
  >
    <div className="w-16 h-16 flex-shrink-0 overflow-hidden">
      {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><Music2 className="h-6 w-6 text-zinc-500" /></div>}
    </div>
    <div className="min-w-0 flex-1 py-2">
      <p className="text-sm font-bold text-white truncate">{title}</p>
      <p className="text-xs text-zinc-400 truncate">{subtitle}</p>
    </div>
  </button>
);

const PlaylistCard: React.FC<{
  playlist: { id: string; name: string; cover_image_url: string | null; song_count?: number; songs?: unknown[] };
  onClick: () => void;
}> = ({ playlist, onClick }) => (
  <button
    onClick={onClick}
    className="w-[45%] max-w-[220px] flex items-center gap-3 rounded-xl bg-white/5 hover:bg-white/10 active:scale-[0.98] transition-all overflow-hidden text-left pr-2"
  >
    <div className="w-16 h-16 flex-shrink-0 overflow-hidden">
      {playlist.cover_image_url ? (
        <img src={enhanceCoverUrl(playlist.cover_image_url) ?? ''} alt="" className="w-full h-full object-cover" />
      ) : (
        <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><ListMusic className="h-6 w-6 text-zinc-500" /></div>
      )}
    </div>
    <div className="min-w-0 flex-1 py-2">
      <p className="text-sm font-bold text-white truncate">{playlist.name}</p>
      <p className="text-xs text-zinc-400 truncate">{playlist.song_count ?? playlist.songs?.length ?? 0} tracks</p>
    </div>
  </button>
);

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

  const [tab, setTab] = useState<HomeTab>('for_you');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadingRecId, setLoadingRecId] = useState<string | null>(null);
  const loadMoreRef = useRef<HTMLDivElement>(null);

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

  const activeList = useMemo(
    () => (tab === 'all' ? songs : recentSongs),
    [tab, songs, recentSongs]
  );

  // Reset visible slice when switching tabs
  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [tab]);

  // Infinite scroll observer
  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, activeList.length));
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeList.length]);

  const visibleSongs = useMemo(
    () => activeList.slice(0, visibleCount),
    [activeList, visibleCount]
  );

  const isLoading = tab === 'all' ? songsLoading : recentLoading;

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

        {/* Small Top Nav Bar: For You | All Songs | Recently Played */}
        <div className="flex items-center gap-1.5 px-4 pb-2.5 overflow-x-auto scrollbar-none">
          {[
            { id: 'for_you' as const, label: 'For You', count: null },
            { id: 'all' as const, label: 'All Songs', count: songs.length },
            { id: 'recent' as const, label: 'Recently Played', count: recentSongs.length },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer whitespace-nowrap ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="homeNavTab"
                    transition={SMOOTH_SPRING}
                    className="absolute inset-0 bg-zinc-800 border border-white/10 rounded-full -z-10"
                  />
                )}
                {item.label}
                {item.count !== null && (
                  <span className="ml-1.5 text-[10px] text-zinc-400">{item.count}</span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* Made For You — quick-pick mix row (Spotify/Metrolist style) */}
      {tab === 'for_you' && (
        <div className="px-3 pt-1">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800/90 border border-white/10 text-xs font-bold text-zinc-200">
              Made For You
            </span>
            <button onClick={() => setTab('recent')} className="text-xs font-semibold text-zinc-400 hover:text-white">
              See all
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
            {recommended.slice(0, 6).map((item) => (
              <div key={`mfy-${item.id}`} className="flex-shrink-0 snap-start">
                <MadeForYouCard
                  title={item.title}
                  subtitle={item.artist}
                  cover={item.thumbnail}
                  onClick={() => handlePlayRecommended(item)}
                />
              </div>
            ))}
            {myPlaylists.slice(0, 4).map((pl: any) => (
              <div key={`mfy-pl-${pl.id}`} className="flex-shrink-0 snap-start">
                <MadeForYouCard
                  title={pl.name || 'Playlist'}
                  subtitle={`${pl.track_count ?? pl.songs?.length ?? 0} tracks`}
                  cover={resolveCover(pl) ?? null}
                  onClick={() => nav(`/playlist/${pl.id}`)}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Your Playlists row */}
      {tab === 'for_you' && myPlaylists.length > 0 && (
        <div className="px-3 pt-1">
          <div className="flex items-center justify-between px-1 mb-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800/90 border border-white/10 text-xs font-bold text-zinc-200">
              Your Playlists
            </span>
            <button onClick={() => nav('/library')} className="text-xs font-semibold text-zinc-400 hover:text-white">
              See all
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-1 snap-x">
            {myPlaylists.slice(0, 8).map((pl: any) => (
              <div key={`pl-${pl.id}`} className="flex-shrink-0 snap-start">
                <PlaylistCard
                  playlist={pl}
                  onClick={() => nav(`/playlist/${pl.id}`)}
                />
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Curated Home Feed OR Infinitely Scrollable Colored Song Cards */}
      <div className="px-3 pt-3">
        {tab === 'for_you' ? (
          <div className="space-y-6">
            {/* Jump Back In (Recently Played) */}
            {recentSongs.length > 0 && (
              <section>
                <div className="flex items-center justify-between px-1 mb-2.5">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800/90 border border-white/10 text-xs font-bold text-zinc-200">
                    Jump Back In
                  </span>
                  <button
                    onClick={() => setTab('recent')}
                    className="text-xs font-semibold text-zinc-400 hover:text-white"
                  >
                    See all
                  </button>
                </div>
                <div className="flex flex-col gap-2">
                  {recentSongs.slice(0, 4).map((song) => (
                    <ColoredSongCard
                      key={`jbi-${song.id}`}
                      song={song}
                      queue={recentSongs}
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
              </section>
            )}

            {/* Recommended For You (Client-Side InnerTube) */}
            <section>
              <div className="flex items-center justify-between px-1 mb-2.5">
                <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800/90 border border-white/10 text-xs font-bold text-zinc-200">
                  Recommended For You
                </span>
              </div>
              {recLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 4 }).map((_, i) => (
                    <div key={i} className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse" />
                  ))}
                </div>
              ) : recommended.length === 0 ? (
                <div className="flex flex-col gap-2">
                  {songs.slice(0, 6).map((song) => (
                    <ColoredSongCard
                      key={`rec-fallback-${song.id}`}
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
              ) : (
                <div className="flex flex-col gap-2">
                  {recommended.map((item) => {
                    const pal = getFallbackPalette(item.id);
                    const isBusy = loadingRecId === item.id;
                    return (
                      <div
                        key={`rec-${item.id}`}
                        onClick={() => handlePlayRecommended(item)}
                        style={{
                          backgroundColor: pal.bg,
                          contentVisibility: 'auto',
                          containIntrinsicSize: '72px',
                        }}
                        className="w-full flex items-center gap-3.5 px-2.5 py-2 rounded-[18px] cursor-pointer select-none active:scale-[0.985] transition-transform duration-150 shadow-md shadow-black/30"
                      >
                        <div className="w-14 h-14 rounded-xl overflow-hidden bg-black/25 flex-shrink-0">
                          {item.thumbnail ? (
                            <img src={item.thumbnail} alt="" loading="lazy" className="w-full h-full object-cover" />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center">
                              <Music2 className="h-6 w-6 text-white/70" />
                            </div>
                          )}
                        </div>
                        <div className="flex-1 min-w-0">
                          <p className={`text-[15px] font-bold truncate ${pal.isLight ? 'text-zinc-950' : 'text-white'}`}>
                            {item.title}
                          </p>
                          <p className={`text-xs font-medium truncate mt-0.5 ${pal.isLight ? 'text-zinc-800/80' : 'text-white/75'}`}>
                            {item.artist}
                          </p>
                        </div>
                        <div className="pr-2 flex-shrink-0">
                          {isBusy ? (
                            <div className="w-5 h-5 border-2 border-current border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <Play className={`h-5 w-5 fill-current ${pal.isLight ? 'text-zinc-900' : 'text-white'}`} />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        ) : isLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div
                key={i}
                className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse px-2.5 flex items-center gap-3.5"
              >
                <div className="w-14 h-14 rounded-xl bg-zinc-800 flex-shrink-0" />
                <div className="flex-1">
                  <div className="h-3.5 bg-zinc-800 rounded w-1/2 mb-2" />
                  <div className="h-2.5 bg-zinc-800 rounded w-1/3" />
                </div>
              </div>
            ))}
          </div>
        ) : visibleSongs.length === 0 ? (
          <div className="flex flex-col items-center justify-center pt-24 text-center px-6">
            <Music2 className="h-10 w-10 text-zinc-600 mb-3" />
            <p className="text-white font-bold text-sm">
              {tab === 'recent' ? 'No recently played songs yet' : 'No songs available'}
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              {tab === 'recent'
                ? 'Play any song from All Songs and it will show up here.'
                : 'Upload tracks from the Admin panel to populate the catalog.'}
            </p>
          </div>
        ) : (
          <AnimatePresence mode="wait">
            <motion.div
              key={tab}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.15 }}
              className="flex flex-col gap-2"
            >
              {visibleSongs.map((song) => (
                <ColoredSongCard
                  key={`${tab}-${song.id}`}
                  song={song}
                  queue={activeList}
                  isCurrent={currentSong?.id === song.id}
                  isPlaying={isPlaying}
                  playlists={myPlaylists}
                  onPlay={playSong}
                  onTogglePlay={togglePlay}
                  onPlayNext={playNext}
                  onAddToQueue={addToQueue}
                />
              ))}

              {/* Infinite scroll sentinel */}
              {visibleCount < activeList.length && (
                <div ref={loadMoreRef} className="py-4 text-center text-xs text-zinc-500">
                  Loading more...
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        )}
      </div>
    </div>
  );
};

export default Home;
