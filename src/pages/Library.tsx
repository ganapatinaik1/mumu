import { useBackDismiss } from '../hooks/useBackDismiss';
import React, { useState, useCallback, useMemo, useRef, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Music2,
  Plus,
  Globe,
  Lock,
  MoreVertical,
  X,
  Check,
  Loader2,
  RefreshCw,
  Upload,
  Search,
  ChevronRight,
  Play,
  Pause,
} from 'lucide-react';
import { usePlayer } from '../hooks/usePlayer';
import { useAuth } from '../hooks/useAuth';
import {
  useMyPlaylists,
  usePublicPlaylists,
  useCreatePlaylist,
  useFavoriteSongs,
  useEnsureFavoritesPlaylist,
} from '../hooks/usePlaylists';
import { SongActionMenu } from '../components/common/SongActionMenu';
import { FavoriteButton } from '../components/common/FavoriteButton';
import { resolveCover } from '../utils/formatTime';
import { extractCardPalette, getFallbackPalette, type CardPalette } from '../utils/cardColor';
import { useQueryClient } from '@tanstack/react-query';
import type { Song, Playlist } from '../types/music';

type LibraryTab = 'all' | 'my_playlists' | 'public_playlists' | 'favorites';

const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'my_playlists', label: 'Playlists' },
  { id: 'public_playlists', label: 'Public' },
  { id: 'favorites', label: 'Favorites' },
];

const TAB_SPRING = { type: 'spring' as const, stiffness: 450, damping: 36, mass: 0.7 };
const PAGE_SIZE = 25;

const MenuTrigger: React.FC<{ className?: string }> = React.memo(({ className = 'text-zinc-400 hover:text-white' }) => (
  <div className={`p-2 transition-colors cursor-pointer ${className}`}>
    <MoreVertical className="h-5 w-5" />
  </div>
));
MenuTrigger.displayName = 'MenuTrigger';

// ─── Reference-Style Color-Matched Playlist Card (No Numbers) ──
const PlaylistCard: React.FC<{ playlist: Playlist }> = React.memo(({ playlist }) => {
  const navigate = useNavigate();
  const [palette, setPalette] = useState<CardPalette>(() => getFallbackPalette(playlist.id));

  useEffect(() => {
    let active = true;
    if (!playlist.cover_image_url) return;
    extractCardPalette(playlist.cover_image_url, playlist.id).then((res) => {
      if (active) setPalette(res);
    });
    return () => {
      active = false;
    };
  }, [playlist.cover_image_url, playlist.id]);

  const titleColor = palette.isLight ? 'text-zinc-950' : 'text-white';
  const subColor = palette.isLight ? 'text-zinc-800/80' : 'text-white/75';
  const iconColor = palette.isLight ? 'text-zinc-900/75' : 'text-white/75';

  return (
    <div
      onClick={() => navigate(`/playlist/${playlist.id}`)}
      style={{
        backgroundColor: palette.bg,
        contentVisibility: 'auto',
        containIntrinsicSize: '72px',
      }}
      className="flex items-center gap-3.5 px-2.5 py-2 rounded-[18px] active:scale-[0.985] transition-transform duration-150 text-left cursor-pointer select-none shadow-md shadow-black/30"
    >
      <div className="w-14 h-14 rounded-xl overflow-hidden bg-black/25 flex-shrink-0 shadow-sm flex items-center justify-center">
        {playlist.cover_image_url ? (
          <img
            src={playlist.cover_image_url}
            alt=""
            loading="lazy"
            decoding="async"
            className="w-full h-full object-cover"
          />
        ) : (
          <Music2 className={`h-6 w-6 ${subColor}`} />
        )}
      </div>

      <div className="flex-1 min-w-0">
        <p className={`text-[15px] font-bold truncate leading-snug ${titleColor}`}>
          {playlist.name}
        </p>
        <div className="flex items-center gap-1.5 mt-0.5">
          {playlist.is_public ? (
            <Globe className={`h-3 w-3 flex-shrink-0 ${subColor}`} />
          ) : (
            <Lock className={`h-3 w-3 flex-shrink-0 ${subColor}`} />
          )}
          <span className={`text-xs font-medium truncate ${subColor}`}>
            {playlist.is_public ? 'Public' : 'Private'}
            {typeof playlist.song_count === 'number' ? ` · ${playlist.song_count} tracks` : ''}
          </span>
        </div>
      </div>

      <ChevronRight className={`h-5 w-5 mr-1 flex-shrink-0 ${iconColor}`} />
    </div>
  );
});
PlaylistCard.displayName = 'PlaylistCard';

// ─── Reference-Style Color-Matched Song Card (No Numbers) ──────
interface LibrarySongRowProps {
  song: Song;
  queue: Song[];
  currentSong: Song | null;
  isPlaying: boolean;
  playlists: Playlist[];
  onPlay: (song: Song, queue: Song[]) => void;
  onTogglePlay: () => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
}

const LibrarySongRow: React.FC<LibrarySongRowProps> = React.memo(
  ({
    song,
    queue,
    currentSong,
    isPlaying,
    playlists,
    onPlay,
    onTogglePlay,
    onPlayNext,
    onAddToQueue,
  }) => {
    const isCurrent = currentSong?.id === song.id;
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
        className={`w-full flex items-center gap-3.5 px-2.5 py-2 rounded-[18px] active:scale-[0.985] transition-transform duration-150 text-left cursor-pointer select-none shadow-md shadow-black/30 ${
          isCurrent ? 'ring-2 ring-white/80' : ''
        }`}
      >
        <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-black/25 flex-shrink-0 shadow-sm">
          {cover ? (
            <img
              src={cover}
              alt=""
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

        <div className="flex-1 min-w-0">
          <p className={`text-[15px] font-bold truncate leading-snug ${titleColor}`}>
            {song.title}
          </p>
          <p className={`text-xs font-medium truncate mt-0.5 ${subColor}`}>
            {song.artist?.name ?? 'Unknown'}
          </p>
        </div>

        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0">
          <FavoriteButton songId={song.id} size="sm" />
        </div>

        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0 pr-0.5">
          <SongActionMenu
            song={song}
            playlists={playlists}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
          >
            <MenuTrigger className={iconColor} />
          </SongActionMenu>
        </div>
      </div>
    );
  }
);
LibrarySongRow.displayName = 'LibrarySongRow';

// ─── Section Pill Header ───────────────────────────────────────
const SectionHeader: React.FC<{
  title: string;
  count: number;
  onSeeAll?: () => void;
}> = ({ title, count, onSeeAll }) => (
  <div className="flex items-center justify-between px-1 mb-2.5">
    <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-zinc-800/90 border border-white/10 text-xs font-bold text-zinc-200 shadow-sm">
      {title}
      <span className="text-zinc-400 font-semibold">{count}</span>
    </span>
    {onSeeAll && (
      <button
        onClick={onSeeAll}
        className="text-xs font-semibold text-zinc-400 hover:text-white flex items-center gap-0.5 transition-colors"
      >
        See all <ChevronRight className="h-3.5 w-3.5" />
      </button>
    )}
  </div>
);

// ─── Library Page (User-Specific: Playlists + Favorites) ────────
export const Library: React.FC = () => {
  const { user } = useAuth();
  const { data: myPlaylists = [], isLoading: myPlaylistsLoading } = useMyPlaylists(user?.id);
  const { data: publicPlaylists = [] } = usePublicPlaylists();
  const { data: favoriteSongs = [], isLoading: favoritesLoading } = useFavoriteSongs(user?.id);
  const { playSong, currentSong, isPlaying, togglePlay, playNext, addToQueue } = usePlayer();
  const queryClient = useQueryClient();

  const createPlaylistMutation = useCreatePlaylist(user?.id);
  const ensureFavoritesMutation = useEnsureFavoritesPlaylist(user?.id);

  useEffect(() => {
    if (user?.id && myPlaylists.length > 0 && !myPlaylists.some((p) => p.is_system)) {
      ensureFavoritesMutation.mutate();
    }
  }, [user?.id, myPlaylists, ensureFavoritesMutation]);

  const [tab, setTab] = useState<LibraryTab>('all');
  const [filterQuery, setFilterQuery] = useState('');
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const loadMoreRef = useRef<HTMLDivElement>(null);

  const [showCreateModal, setShowCreateModal] = useState(false);
  useBackDismiss(showCreateModal, () => setShowCreateModal(false));
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [tab, filterQuery]);

  useEffect(() => {
    if (showCreateModal) {
      const original = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
      return () => {
        document.body.style.overflow = original;
      };
    }
  }, [showCreateModal]);

  const touchStartY = useRef(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing) return;
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['my_playlists', user?.id] }),
        queryClient.invalidateQueries({ queryKey: ['public_playlists'] }),
        queryClient.invalidateQueries({ queryKey: ['favorite_song_ids', user?.id] }),
        queryClient.invalidateQueries({ queryKey: ['favorite_songs', user?.id] }),
      ]);
    } catch (err: any) {
      setRefreshError(err.message || 'Failed to refresh library');
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, queryClient, user?.id]);

  const handleTouchStart = useCallback((e: React.TouchEvent) => {
    if ((e.target as HTMLElement)?.scrollTop === 0) {
      touchStartY.current = e.touches[0].clientY;
    }
  }, []);

  const handleTouchMove = useCallback((e: React.TouchEvent) => {
    const container = e.target as HTMLElement;
    if (container.scrollTop === 0 && e.touches[0].clientY > touchStartY.current + 80) {
      e.preventDefault();
    }
  }, []);

  const handleTouchEnd = useCallback(
    async (e: React.TouchEvent) => {
      const container = e.target as HTMLElement;
      if (container.scrollTop === 0 && e.changedTouches[0].clientY > touchStartY.current + 80) {
        await handleRefresh();
      }
    },
    [handleRefresh]
  );

  const handleCoverChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCoverError(null);
    setCoverFile(file);
  };

  const handleCreate = async () => {
    if (!newPlaylistName.trim()) return;
    try {
      await createPlaylistMutation.mutateAsync({
        name: newPlaylistName.trim(),
        description: newPlaylistDesc.trim() || undefined,
        isPublic,
        coverFile,
      });
      setNewPlaylistName('');
      setNewPlaylistDesc('');
      setCoverFile(null);
      setCoverError(null);
      if (coverInputRef.current) coverInputRef.current.value = '';
      setShowCreateModal(false);
      setTab('my_playlists');
    } catch (err: any) {
      setCoverError(err.message || 'Failed to create playlist');
    }
  };

  const normalizedQuery = filterQuery.trim().toLowerCase();

  const userPlaylists = useMemo(
    () => myPlaylists.filter((p) => !p.is_system),
    [myPlaylists]
  );

  const filteredMyPlaylists = useMemo(() => {
    if (!normalizedQuery) return userPlaylists;
    return userPlaylists.filter((p) => p.name.toLowerCase().includes(normalizedQuery));
  }, [userPlaylists, normalizedQuery]);

  const filteredPublicPlaylists = useMemo(() => {
    if (!normalizedQuery) return publicPlaylists;
    return publicPlaylists.filter((p) => p.name.toLowerCase().includes(normalizedQuery));
  }, [publicPlaylists, normalizedQuery]);

  const filteredFavorites = useMemo(() => {
    if (!normalizedQuery) return favoriteSongs;
    return favoriteSongs.filter(
      (s) =>
        s.title.toLowerCase().includes(normalizedQuery) ||
        (s.artist?.name ?? '').toLowerCase().includes(normalizedQuery)
    );
  }, [favoriteSongs, normalizedQuery]);

  const activeListLength =
    tab === 'my_playlists'
      ? filteredMyPlaylists.length
      : tab === 'public_playlists'
        ? filteredPublicPlaylists.length
        : tab === 'favorites'
          ? filteredFavorites.length
          : 0;

  useEffect(() => {
    const el = loadMoreRef.current;
    if (!el || activeListLength === 0) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          setVisibleCount((prev) => Math.min(prev + PAGE_SIZE, activeListLength));
        }
      },
      { rootMargin: '300px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [activeListLength]);

  return (
    <div className="min-h-screen bg-black pb-36">
      {/* Lightweight Sticky Header */}
      <div className="sticky top-0 z-20 bg-black/95 pt-safe border-b border-white/5">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <h1 className="text-xl font-extrabold font-outfit text-white tracking-tight">
            Library
          </h1>
          <button
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-white/10 rounded-full text-xs font-bold shadow-md active:scale-95 transition-transform cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> New Playlist
          </button>
        </div>

        {/* Smooth Sliding Filter Tabs */}
        <div className="flex items-center gap-1 px-4 overflow-x-auto scrollbar-none pb-2">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative px-3.5 py-1.5 text-xs font-bold rounded-full transition-colors whitespace-nowrap cursor-pointer ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="libraryActiveTab"
                    transition={TAB_SPRING}
                    className="absolute inset-0 bg-zinc-800 border border-white/10 rounded-full -z-10"
                  />
                )}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Inline Filter Input */}
        <div className="px-4 pb-3 pt-1">
          <div className="relative flex items-center border-b border-white/10 focus-within:border-zinc-400 transition-colors pb-1.5">
            <Search className="h-4 w-4 text-zinc-500 mr-2.5 flex-shrink-0" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter playlists & favorites..."
              className="w-full bg-transparent text-sm font-semibold text-white placeholder-zinc-600 focus:outline-none"
            />
            {filterQuery && (
              <button
                onClick={() => setFilterQuery('')}
                className="p-1 text-zinc-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Content */}
      <div
        ref={scrollContainerRef}
        className="px-3 pt-3"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        {isRefreshing && (
          <div className="flex items-center justify-center py-2 text-xs text-zinc-400 font-semibold">
            <RefreshCw className="h-3.5 w-3.5 animate-spin mr-2" />
            Refreshing library...
          </div>
        )}

        {refreshError && (
          <div className="flex items-center justify-center py-2 text-xs text-red-400 font-semibold">
            {refreshError}
          </div>
        )}

        <AnimatePresence mode="wait" initial={false}>
          {/* ─── ALL VIEW (User-Specific: Playlists + Favorites) ─── */}
          {tab === 'all' && (
            <motion.div
              key="tab-all"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
              className="space-y-6"
            >
              {/* My Playlists */}
              <section>
                <SectionHeader
                  title="Playlists"
                  count={filteredMyPlaylists.length}
                  onSeeAll={() => setTab('my_playlists')}
                />
                {myPlaylistsLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse" />
                    ))}
                  </div>
                ) : filteredMyPlaylists.length === 0 ? (
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className="w-full py-4 rounded-2xl border border-dashed border-white/10 text-xs text-zinc-400 hover:text-white hover:border-white/20 transition-colors"
                  >
                    + Create your first playlist
                  </button>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredMyPlaylists.slice(0, 6).map((pl) => (
                      <PlaylistCard key={pl.id} playlist={pl} />
                    ))}
                  </div>
                )}
              </section>

              {/* Favorites */}
              <section>
                <SectionHeader
                  title="Favorites"
                  count={filteredFavorites.length}
                  onSeeAll={() => setTab('favorites')}
                />
                {favoritesLoading ? (
                  <div className="space-y-2">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div key={i} className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse" />
                    ))}
                  </div>
                ) : filteredFavorites.length === 0 ? (
                  <p className="px-1 text-xs text-zinc-500">
                    Tap the star on any song to save it to your Favorites.
                  </p>
                ) : (
                  <div className="flex flex-col gap-2">
                    {filteredFavorites.slice(0, 8).map((song) => (
                      <LibrarySongRow
                        key={song.id}
                        song={song}
                        queue={filteredFavorites}
                        currentSong={currentSong}
                        isPlaying={isPlaying}
                        playlists={myPlaylists}
                        onPlay={playSong}
                        onTogglePlay={togglePlay}
                        onPlayNext={playNext}
                        onAddToQueue={addToQueue}
                      />
                    ))}
                  </div>
                )}
              </section>
            </motion.div>
          )}

          {/* ─── MY PLAYLISTS TAB ─── */}
          {tab === 'my_playlists' && (
            <motion.div
              key="tab-my-playlists"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <SectionHeader title="Playlists" count={filteredMyPlaylists.length} />
              {myPlaylistsLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 5 }).map((_, i) => (
                    <div key={i} className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse" />
                  ))}
                </div>
              ) : filteredMyPlaylists.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-20 text-center px-8">
                  <Music2 className="h-10 w-10 text-zinc-600 mb-2" />
                  <p className="text-white font-semibold mb-1">No playlists yet</p>
                  <button
                    onClick={() => setShowCreateModal(true)}
                    className="mt-3 px-4 py-2 bg-zinc-700 hover:bg-zinc-600 text-white font-bold rounded-full text-xs transition-colors"
                  >
                    Create First Playlist
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {filteredMyPlaylists.slice(0, visibleCount).map((pl) => (
                    <PlaylistCard key={pl.id} playlist={pl} />
                  ))}
                  {visibleCount < filteredMyPlaylists.length && (
                    <div ref={loadMoreRef} className="py-4 text-center text-xs text-zinc-500">
                      Loading more...
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* ─── PUBLIC PLAYLISTS TAB ─── */}
          {tab === 'public_playlists' && (
            <motion.div
              key="tab-public-playlists"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <SectionHeader title="Public Playlists" count={filteredPublicPlaylists.length} />
              {filteredPublicPlaylists.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-20 text-center px-8">
                  <Globe className="h-10 w-10 text-zinc-600 mb-2" />
                  <p className="text-white font-semibold">No public playlists</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {filteredPublicPlaylists.slice(0, visibleCount).map((pl) => (
                    <PlaylistCard key={pl.id} playlist={pl} />
                  ))}
                  {visibleCount < filteredPublicPlaylists.length && (
                    <div ref={loadMoreRef} className="py-4 text-center text-xs text-zinc-500">
                      Loading more...
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}

          {/* ─── FAVORITES TAB ─── */}
          {tab === 'favorites' && (
            <motion.div
              key="tab-favorites"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: [0.22, 1, 0.36, 1] }}
            >
              <SectionHeader title="Favorites" count={filteredFavorites.length} />
              {favoritesLoading ? (
                <div className="space-y-2">
                  {Array.from({ length: 6 }).map((_, i) => (
                    <div key={i} className="h-[72px] rounded-[18px] bg-zinc-900/90 animate-pulse" />
                  ))}
                </div>
              ) : filteredFavorites.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-20 text-center px-8">
                  <Music2 className="h-10 w-10 text-zinc-600 mb-2" />
                  <p className="text-white font-semibold">No favorite songs yet</p>
                  <p className="text-sm text-zinc-500 mt-1">Tap the star on any song to add it here.</p>
                </div>
              ) : (
                <div className="flex flex-col gap-2">
                  {filteredFavorites.slice(0, visibleCount).map((song) => (
                    <LibrarySongRow
                      key={song.id}
                      song={song}
                      queue={filteredFavorites}
                      currentSong={currentSong}
                      isPlaying={isPlaying}
                      playlists={myPlaylists}
                      onPlay={playSong}
                      onTogglePlay={togglePlay}
                      onPlayNext={playNext}
                      onAddToQueue={addToQueue}
                    />
                  ))}
                  {visibleCount < filteredFavorites.length && (
                    <div ref={loadMoreRef} className="py-4 text-center text-xs text-zinc-500">
                      Loading more...
                    </div>
                  )}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Create Playlist Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <motion.div
            key="create-playlist-backdrop"
            className="fixed inset-0 z-[60] bg-black/75 flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => !createPlaylistMutation.isPending && setShowCreateModal(false)}
            onKeyDown={(e) => e.key === 'Escape' && !createPlaylistMutation.isPending && setShowCreateModal(false)}
            tabIndex={-1}
          >
            <motion.div
              key="create-playlist-modal"
              className="w-full max-w-lg bg-zinc-950 border border-white/10 rounded-3xl p-5 shadow-2xl"
              initial={{ opacity: 0, scale: 0.96, y: 10 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 10 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-center justify-between pb-4 border-b border-white/5 mb-4">
                <h3 className="text-base font-bold text-white">Create New Playlist</h3>
                <button
                  onClick={() => setShowCreateModal(false)}
                  className="text-zinc-400 hover:text-white transition-colors"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div className="flex flex-col items-center mb-5">
                <div
                  onClick={() => !createPlaylistMutation.isPending && coverInputRef.current?.click()}
                  className="relative w-36 h-36 rounded-2xl bg-zinc-900 border-2 border-white/10 border-dashed flex items-center justify-center overflow-hidden mb-2 transition-colors hover:border-white/25 cursor-pointer"
                >
                  {coverFile ? (
                    <img
                      src={URL.createObjectURL(coverFile)}
                      alt="Cover preview"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="flex flex-col items-center justify-center text-zinc-500">
                      <Upload className="h-6 w-6 mb-1" />
                      <span className="text-xs">Choose Cover</span>
                    </div>
                  )}
                  {coverFile && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        setCoverFile(null);
                        setCoverError(null);
                        if (coverInputRef.current) coverInputRef.current.value = '';
                      }}
                      className="absolute top-1.5 right-1.5 bg-zinc-900/90 hover:bg-zinc-800 text-zinc-300 rounded-full p-1"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
                <input
                  type="file"
                  accept="image/png,image/jpg,image/jpeg,image/webp"
                  ref={coverInputRef}
                  onChange={handleCoverChange}
                  className="hidden"
                />
                <div className="text-[10px] text-zinc-500 text-center">
                  Tap to select or change cover image
                </div>
              </div>

              {coverError && (
                <div className="mb-3 p-2.5 bg-red-500/20 border border-red-500/30 rounded-xl text-red-300 text-xs">
                  {coverError}
                </div>
              )}

              <div className="mb-3">
                <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-wider mb-1">
                  Playlist Name
                </label>
                <input
                  type="text"
                  placeholder="My Awesome Mix"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  className="w-full px-3 py-2.5 bg-zinc-900 border border-white/10 rounded-xl text-white text-sm focus:outline-none focus:border-zinc-400 transition-colors"
                />
              </div>

              <div className="mb-4">
                <label className="block text-[11px] font-bold text-zinc-500 uppercase tracking-wider mb-1">
                  Description (Optional)
                </label>
                <textarea
                  placeholder="Chill tracks for weekend vibes"
                  value={newPlaylistDesc}
                  onChange={(e) => setNewPlaylistDesc(e.target.value)}
                  rows={2}
                  className="w-full px-3 py-2 bg-zinc-900 border border-white/10 rounded-xl text-white text-sm focus:outline-none focus:border-zinc-400 transition-colors"
                />
              </div>

              <div className="flex items-center justify-between p-3 bg-zinc-900/80 rounded-xl border border-white/5 mb-5">
                <div>
                  <p className="text-xs font-bold text-white">Public Playlist</p>
                  <p className="text-[11px] text-zinc-500">Make playlist publicly visible to everyone</p>
                </div>
                <input
                  type="checkbox"
                  checked={isPublic}
                  onChange={(e) => setIsPublic(e.target.checked)}
                  className="w-5 h-5 accent-zinc-500 rounded cursor-pointer"
                />
              </div>

              <button
                onClick={handleCreate}
                disabled={createPlaylistMutation.isPending || !newPlaylistName.trim()}
                className="w-full py-3 bg-zinc-200 hover:bg-white text-black font-bold rounded-xl text-xs flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
              >
                {createPlaylistMutation.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Check className="h-4 w-4" />
                )}
                Create Playlist
              </button>
            </motion.div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default Library;
