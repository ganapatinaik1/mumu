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
import { useQueryClient } from '@tanstack/react-query';
import type { Song, Playlist } from '../types/music';

type LibraryTab = 'all' | 'my_playlists' | 'public_playlists' | 'favorites';

const TABS: { id: LibraryTab; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'my_playlists', label: 'Playlists' },
  { id: 'public_playlists', label: 'Public' },
  { id: 'favorites', label: 'Favorites' },
];

// Subtle curated dark-neutral & muted card tints inspired by the reference UI
const CARD_TINTS = [
  'from-zinc-800/90 to-zinc-900/95 border-white/10',
  'from-stone-800/85 to-zinc-900/95 border-stone-400/15',
  'from-neutral-800/90 to-neutral-950/95 border-white/10',
  'from-slate-800/80 to-zinc-900/95 border-slate-400/15',
  'from-zinc-700/70 to-zinc-900/95 border-zinc-400/15',
];

const SMOOTH_SPRING = { type: 'spring' as const, stiffness: 380, damping: 32, mass: 0.8 };

const MenuTrigger = React.memo(() => (
  <div className="p-2 text-zinc-400 hover:text-white transition-colors cursor-pointer">
    <MoreVertical className="h-4 w-4" />
  </div>
));
MenuTrigger.displayName = 'MenuTrigger';

// ─── Tinted Horizontal Playlist Row ────────────────────────────
const PlaylistCard: React.FC<{ playlist: Playlist; index: number }> = React.memo(({ playlist, index }) => {
  const navigate = useNavigate();
  const tint = CARD_TINTS[index % CARD_TINTS.length];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ ...SMOOTH_SPRING, delay: Math.min(index, 12) * 0.03 }}
      whileTap={{ scale: 0.98 }}
      onClick={() => navigate(`/playlist/${playlist.id}`)}
      className={`flex items-center gap-3.5 p-2.5 rounded-2xl bg-gradient-to-r ${tint} border active:brightness-110 transition-all text-left cursor-pointer shadow-md shadow-black/30`}
    >
      <div className="w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 flex-shrink-0 border border-white/10 shadow-sm flex items-center justify-center">
        {playlist.cover_image_url ? (
          <img src={playlist.cover_image_url} alt="" loading="lazy" className="w-full h-full object-cover" />
        ) : (
          <Music2 className="h-5 w-5 text-zinc-400" />
        )}
      </div>

      <span className="text-base font-extrabold text-zinc-400 w-5 text-center tabular-nums">
        {index + 1}
      </span>

      <div className="flex-1 min-w-0">
        <p className="text-sm font-bold text-white truncate">{playlist.name}</p>
        <div className="flex items-center gap-1.5 mt-0.5">
          {playlist.is_public ? (
            <Globe className="h-3 w-3 text-emerald-400/80 flex-shrink-0" />
          ) : (
            <Lock className="h-3 w-3 text-zinc-400 flex-shrink-0" />
          )}
          <span className="text-[11px] text-zinc-400 truncate">
            {playlist.is_public ? 'Public' : 'Private'}
            {typeof playlist.song_count === 'number' ? ` · ${playlist.song_count} tracks` : ''}
          </span>
        </div>
      </div>

      <ChevronRight className="h-4 w-4 text-zinc-500 mr-1 flex-shrink-0" />
    </motion.div>
  );
});
PlaylistCard.displayName = 'PlaylistCard';

// ─── Tinted Horizontal Song Row (Top-8 Inspired) ───────────────
interface LibrarySongRowProps {
  song: Song;
  queue: Song[];
  index: number;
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
    index,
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
    const tint = CARD_TINTS[index % CARD_TINTS.length];

    const handleClick = useCallback(
      () => (isCurrent ? onTogglePlay() : onPlay(song, queue)),
      [isCurrent, onTogglePlay, onPlay, song, queue]
    );

    return (
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ ...SMOOTH_SPRING, delay: Math.min(index, 10) * 0.02 }}
        whileTap={{ scale: 0.985 }}
        onClick={handleClick}
        style={{ contentVisibility: 'auto', containIntrinsicSize: '68px' }}
        className={`w-full flex items-center gap-3 p-2.5 rounded-2xl bg-gradient-to-r ${tint} border ${
          isCurrent ? 'ring-1 ring-white/30 bg-zinc-800' : ''
        } transition-all text-left cursor-pointer shadow-md shadow-black/25`}
      >
        <div className="relative w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 flex-shrink-0 shadow-sm border border-white/10">
          {cover ? (
            <img src={cover} alt="" loading="lazy" className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Music2 className="h-5 w-5 text-zinc-500" />
            </div>
          )}
          {isCurrent && isPlaying && (
            <div className="absolute inset-0 bg-black/50 flex items-center justify-center">
              <div className="flex gap-[2px] items-end h-3.5">
                {[1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="w-[2.5px] bg-white rounded-full animate-pulse"
                    style={{ height: `${[55, 100, 70][i - 1]}%`, animationDelay: `${i * 0.12}s` }}
                  />
                ))}
              </div>
            </div>
          )}
        </div>

        <span className="text-sm font-extrabold text-zinc-400 w-5 text-center tabular-nums flex-shrink-0">
          {index + 1}
        </span>

        <div className="flex-1 min-w-0">
          <p className={`text-sm font-bold truncate ${isCurrent ? 'text-white' : 'text-zinc-100'}`}>
            {song.title}
          </p>
          <p className="text-xs text-zinc-400 truncate mt-0.5">{song.artist?.name ?? 'Unknown'}</p>
        </div>

        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0">
          <FavoriteButton songId={song.id} size="sm" />
        </div>

        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0">
          <SongActionMenu
            song={song}
            playlists={playlists}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
          >
            <MenuTrigger />
          </SongActionMenu>
        </div>
      </motion.div>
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
  <div className="flex items-center justify-between px-4 mb-2.5">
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

// ─── Library Page ─────────────────────────────────────────────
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
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [newPlaylistDesc, setNewPlaylistDesc] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverError, setCoverError] = useState<string | null>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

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
        queryClient.invalidateQueries({ queryKey: ['songs'] }),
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

  return (
    <div className="min-h-screen bg-black/95 pb-36">
      {/* Lightweight Sticky Header (no heavy backdrop-blur for 60fps Android scroll) */}
      <div className="sticky top-0 z-20 bg-black/95 pt-safe border-b border-white/5">
        <div className="px-4 pt-4 pb-2 flex items-center justify-between">
          <h1 className="text-xl font-extrabold font-outfit text-white tracking-tight">
            My Music
          </h1>
          <motion.button
            whileTap={{ scale: 0.94 }}
            onClick={() => setShowCreateModal(true)}
            className="flex items-center gap-1.5 px-3.5 py-1.5 bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-white/10 rounded-full text-xs font-bold shadow-md active:scale-95 transition-colors cursor-pointer"
          >
            <Plus className="h-3.5 w-3.5" /> New Playlist
          </motion.button>
        </div>

        {/* Smooth Sliding Filter Tabs */}
        <div className="flex items-center gap-1 px-4 overflow-x-auto scrollbar-none pb-2">
          {TABS.map((t) => {
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={`relative px-3.5 py-1.5 text-xs font-bold rounded-full transition-colors whitespace-nowrap ${
                  active ? 'text-white' : 'text-zinc-500 hover:text-zinc-300'
                }`}
              >
                {active && (
                  <motion.div
                    layoutId="libraryActiveTab"
                    transition={SMOOTH_SPRING}
                    className="absolute inset-0 bg-zinc-800 border border-white/10 rounded-full -z-10"
                  />
                )}
                {t.label}
              </button>
            );
          })}
        </div>

        {/* Inline Search Input (matching reference) */}
        <div className="px-4 pb-3 pt-1">
          <div className="relative flex items-center border-b border-white/10 focus-within:border-zinc-400 transition-colors pb-1.5">
            <Search className="h-4 w-4 text-zinc-500 mr-2.5 flex-shrink-0" />
            <input
              type="text"
              value={filterQuery}
              onChange={(e) => setFilterQuery(e.target.value)}
              placeholder="Filter songs, playlists..."
              className="w-full bg-transparent text-base font-semibold text-white placeholder-zinc-600 focus:outline-none"
            />
            <AnimatePresence>
              {filterQuery && (
                <motion.button
                  initial={{ opacity: 0, scale: 0.8 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.8 }}
                  onClick={() => setFilterQuery('')}
                  className="p-1 text-zinc-400 hover:text-white"
                >
                  <X className="h-4 w-4" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Content */}
      <div
        ref={scrollContainerRef}
        className="pt-4"
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
      >
        <AnimatePresence>
          {isRefreshing && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="flex items-center justify-center py-2 text-xs text-zinc-400 font-semibold"
            >
              <RefreshCw className="h-3.5 w-3.5 animate-spin mr-2" />
              Refreshing library...
            </motion.div>
          )}
        </AnimatePresence>

        {refreshError && (
          <div className="flex items-center justify-center py-2 text-xs text-red-400 font-semibold">
            {refreshError}
          </div>
        )}

        <AnimatePresence mode="wait">
          {/* ─── ALL VIEW (User-Specific: Playlists + Favorites) ─── */}
          {tab === 'all' && (
            <motion.div
              key="tab-all"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="space-y-6"
            >
              {/* My Playlists Section */}
              <section>
                <SectionHeader
                  title="My Playlists"
                  count={filteredMyPlaylists.length}
                  onSeeAll={() => setTab('my_playlists')}
                />
                {myPlaylistsLoading ? (
                  <div className="px-4 text-xs text-zinc-500">Loading playlists...</div>
                ) : filteredMyPlaylists.length === 0 ? (
                  <div className="px-4">
                    <button
                      onClick={() => setShowCreateModal(true)}
                      className="w-full py-4 rounded-2xl border border-dashed border-white/10 text-xs text-zinc-400 hover:text-white hover:border-white/20 transition-colors"
                    >
                      + Create your first playlist
                    </button>
                  </div>
                ) : (
                  <div className="px-4 space-y-2.5">
                    {filteredMyPlaylists.slice(0, 6).map((pl, i) => (
                      <PlaylistCard key={pl.id} playlist={pl} index={i} />
                    ))}
                  </div>
                )}
              </section>

              {/* Favorites Quick List */}
              <section>
                <SectionHeader
                  title="Favorites"
                  count={filteredFavorites.length}
                  onSeeAll={() => setTab('favorites')}
                />
                {favoritesLoading ? (
                  <div className="px-4 text-xs text-zinc-500">Loading favorites...</div>
                ) : filteredFavorites.length === 0 ? (
                  <p className="px-4 text-xs text-zinc-500">
                    Tap the star on any song to save it to your Favorites.
                  </p>
                ) : (
                  <div className="px-4 space-y-2.5">
                    {filteredFavorites.slice(0, 8).map((song, i) => (
                      <LibrarySongRow
                        key={song.id}
                        song={song}
                        queue={filteredFavorites}
                        index={i}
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
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="px-4"
            >
              <SectionHeader title="My Playlists" count={filteredMyPlaylists.length} />
              {myPlaylistsLoading ? (
                <div className="p-4 text-xs text-zinc-500">Loading playlists...</div>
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
                <div className="space-y-2.5">
                  {filteredMyPlaylists.map((pl, i) => (
                    <PlaylistCard key={pl.id} playlist={pl} index={i} />
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ─── PUBLIC PLAYLISTS TAB ─── */}
          {tab === 'public_playlists' && (
            <motion.div
              key="tab-public-playlists"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="px-4"
            >
              <SectionHeader title="Public Playlists" count={filteredPublicPlaylists.length} />
              {filteredPublicPlaylists.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-20 text-center px-8">
                  <Globe className="h-10 w-10 text-zinc-600 mb-2" />
                  <p className="text-white font-semibold">No public playlists</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredPublicPlaylists.map((pl, i) => (
                    <PlaylistCard key={pl.id} playlist={pl} index={i} />
                  ))}
                </div>
              )}
            </motion.div>
          )}

          {/* ─── FAVORITES TAB ─── */}
          {tab === 'favorites' && (
            <motion.div
              key="tab-favorites"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
              className="px-4"
            >
              <SectionHeader title="Favorites" count={filteredFavorites.length} />
              {favoritesLoading ? (
                <div className="space-y-2.5">
                  {Array.from({ length: 8 }).map((_, i) => (
                    <div key={i} className="flex items-center gap-3 p-2.5 rounded-2xl bg-zinc-900/70 animate-pulse">
                      <div className="w-12 h-12 rounded-xl bg-zinc-800 flex-shrink-0" />
                      <div className="flex-1">
                        <div className="h-3.5 bg-zinc-800 rounded w-2/3 mb-1.5" />
                        <div className="h-3 bg-zinc-800 rounded w-1/3" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredFavorites.length === 0 ? (
                <div className="flex flex-col items-center justify-center pt-20 text-center px-8">
                  <Music2 className="h-10 w-10 text-zinc-600 mb-2" />
                  <p className="text-white font-semibold">No favorite songs yet</p>
                  <p className="text-sm text-zinc-500 mt-1">Tap the star on any song to add it here.</p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {filteredFavorites.map((song, i) => (
                    <LibrarySongRow
                      key={song.id}
                      song={song}
                      queue={filteredFavorites}
                      index={i}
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
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Create Playlist Modal */}
      <AnimatePresence>
        {showCreateModal && (
          <motion.div
            key="create-playlist-backdrop"
            className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => !createPlaylistMutation.isPending && setShowCreateModal(false)}
            onKeyDown={(e) => e.key === 'Escape' && !createPlaylistMutation.isPending && setShowCreateModal(false)}
            tabIndex={-1}
          >
            <motion.div
              key="create-playlist-modal"
              className="w-full max-w-lg bg-zinc-950/95 backdrop-blur-xl border border-white/10 rounded-3xl p-5 shadow-2xl"
              initial={{ opacity: 0, scale: 0.94, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.94, y: 12 }}
              transition={SMOOTH_SPRING}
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

              {/* Cover Image Selector */}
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
