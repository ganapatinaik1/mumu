import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Music2, Users, MoreVertical, Play, Pause } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { useAuth } from '../hooks/useAuth';
import { useSongs, useRecentlyPlayed } from '../hooks/useSongs';
import { useMyPlaylists } from '../hooks/usePlaylists';
import { useFriendships } from '../hooks/useFriends';
import { usePlayer } from '../hooks/usePlayer';
import { useSync } from '../contexts/SyncContext';
import { resolveCover, getTimeGreeting } from '../utils/formatTime';
import { extractCardPalette, getFallbackPalette, type CardPalette } from '../utils/cardColor';
import { SongActionMenu } from '../components/common/SongActionMenu';
import { AddToLibraryButton } from '../components/common/AddToLibraryButton';
import type { Song, Playlist } from '../types/music';

type HomeTab = 'all' | 'recent';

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

        {/* Right Actions: Spotify-style Add to Library + Menu */}
        <div
          onClick={(e) => e.stopPropagation()}
          className={`flex items-center gap-1 flex-shrink-0 pr-0.5 ${iconColor}`}
        >
          <AddToLibraryButton song={song} size="sm" />
          <SongActionMenu
            song={song}
            playlists={playlists}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
          >
            <div className="p-1.5 transition-colors">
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

  const [tab, setTab] = useState<HomeTab>('all');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);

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

        {/* Small Top Nav Bar: All Songs | Recently Played */}
        <div className="flex items-center gap-1.5 px-4 pb-2.5">
          {[
            { id: 'all' as const, label: 'All Songs', count: songs.length },
            { id: 'recent' as const, label: 'Recently Played', count: recentSongs.length },
          ].map((item) => {
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setTab(item.id)}
                className={`relative px-3.5 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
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
                <span className="ml-1.5 text-[10px] text-zinc-400">{item.count}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Infinitely Scrollable Colored Song Cards */}
      <div className="px-3 pt-3">
        {isLoading ? (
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
