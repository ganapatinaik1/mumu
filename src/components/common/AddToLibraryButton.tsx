import React, { useState, useCallback, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Plus, Check, Star, Music2, Loader2, X, Globe, Lock } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import {
  useFavoriteSongIds,
  useToggleFavorite,
  useMyPlaylists,
  useAddSongToPlaylist,
  useCreatePlaylist,
} from '../../hooks/usePlaylists';
import { resolveCover } from '../../utils/formatTime';
import type { Song } from '../../types/music';

interface AddToLibraryButtonProps {
  song: Song;
  size?: 'sm' | 'md';
  className?: string;
}

export const AddToLibraryButton: React.FC<AddToLibraryButtonProps> = React.memo(
  ({ song, size = 'md', className = '' }) => {
    const { user } = useAuth();
    const { data: favoriteIds } = useFavoriteSongIds(user?.id);
    const { data: myPlaylists = [] } = useMyPlaylists(user?.id);
    const toggleFavoriteMutation = useToggleFavorite(user?.id);
    const addSongMutation = useAddSongToPlaylist(user?.id);
    const createPlaylistMutation = useCreatePlaylist(user?.id);

    const [open, setOpen] = useState(false);
    const [showNewPlaylist, setShowNewPlaylist] = useState(false);
    const [newName, setNewName] = useState('');
    const [isPublic, setIsPublic] = useState(false);
    const [addedIds, setAddedIds] = useState<Set<string>>(new Set());
    const [toast, setToast] = useState<string | null>(null);

    const isFavorited = favoriteIds?.has(song.id) ?? false;
    const userPlaylists = useMemo(
      () => myPlaylists.filter((p) => !p.is_system),
      [myPlaylists]
    );
    const cover = useMemo(() => resolveCover(song), [song]);

    const showToast = useCallback((msg: string) => {
      setToast(msg);
      setTimeout(() => setToast(null), 1800);
    }, []);

    const handleToggleFavorite = useCallback(() => {
      if (!user) return;
      toggleFavoriteMutation.mutate({ songId: song.id });
      showToast(isFavorited ? 'Removed from Favorites' : 'Added to Favorites');
    }, [user, toggleFavoriteMutation, song.id, isFavorited, showToast]);

    const handleAddToPlaylist = useCallback(
      (playlistId: string, playlistName: string) => {
        if (!user) return;
        addSongMutation.mutate(
          { playlistId, songId: song.id },
          {
            onSuccess: () => {
              setAddedIds((prev) => new Set(prev).add(playlistId));
              showToast(`Added to "${playlistName}"`);
            },
          }
        );
      },
      [user, addSongMutation, song.id, showToast]
    );

    const handleCreateAndAdd = useCallback(async () => {
      const trimmed = newName.trim();
      if (!trimmed || !user) return;
      try {
        const created = await createPlaylistMutation.mutateAsync({
          name: trimmed,
          isPublic,
        });
        await addSongMutation.mutateAsync({
          playlistId: created.id,
          songId: song.id,
        });
        setAddedIds((prev) => new Set(prev).add(created.id));
        setNewName('');
        setShowNewPlaylist(false);
        showToast(`Created "${trimmed}" & added song`);
      } catch {
        showToast('Failed to create playlist');
      }
    }, [newName, user, createPlaylistMutation, isPublic, addSongMutation, song.id, showToast]);

    const btnSize = size === 'sm' ? 'w-7 h-7' : 'w-8 h-8';
    const iconSize = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

    return (
      <>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            setOpen(true);
          }}
          aria-label="Add to library"
          className={`${btnSize} rounded-full flex items-center justify-center transition-all active:scale-90 cursor-pointer ${
            isFavorited
              ? 'bg-emerald-500 text-black shadow-sm'
              : 'bg-black/25 border border-current/25 hover:bg-black/40'
          } ${className}`}
        >
          {isFavorited ? (
            <Check className={`${iconSize} stroke-[2.8]`} />
          ) : (
            <Plus className={`${iconSize} stroke-[2.4]`} />
          )}
        </button>

        <AnimatePresence>
          {toast && (
            <motion.div
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 12 }}
              className="fixed bottom-28 left-1/2 -translate-x-1/2 z-[220] bg-zinc-200 text-black text-xs font-bold px-4 py-2 rounded-full shadow-xl pointer-events-none whitespace-nowrap"
            >
              {toast}
            </motion.div>
          )}
        </AnimatePresence>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.16 }}
              className="fixed inset-0 z-[180] bg-black/70 flex items-end sm:items-center justify-center p-0 sm:p-4"
              onClick={(e) => {
                e.stopPropagation();
                setOpen(false);
                setShowNewPlaylist(false);
              }}
            >
              <motion.div
                initial={{ y: '100%' }}
                animate={{ y: 0 }}
                exit={{ y: '100%' }}
                transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                onClick={(e) => e.stopPropagation()}
                className="w-full sm:max-w-sm bg-zinc-950 border-t sm:border border-white/10 rounded-t-3xl sm:rounded-3xl p-4 pb-6 shadow-2xl"
              >
                {/* Drag handle */}
                <div className="w-10 h-1 bg-zinc-700 rounded-full mx-auto mb-3 sm:hidden" />

                {/* Song Header */}
                <div className="flex items-center gap-3 pb-3.5 mb-3 border-b border-white/5">
                  <div className="w-12 h-12 rounded-xl overflow-hidden bg-zinc-900 flex-shrink-0">
                    {cover ? (
                      <img src={cover} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center">
                        <Music2 className="h-5 w-5 text-zinc-500" />
                      </div>
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-bold text-white truncate">{song.title}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {song.artist?.name ?? 'Unknown Artist'}
                    </p>
                  </div>
                  <button
                    onClick={() => setOpen(false)}
                    className="p-1.5 text-zinc-400 hover:text-white"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* Favorites Quick Toggle */}
                <button
                  onClick={handleToggleFavorite}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-2xl bg-zinc-900 hover:bg-zinc-800 border border-white/5 mb-3 transition-colors"
                >
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      isFavorited ? 'bg-emerald-500 text-black' : 'bg-zinc-800 text-zinc-300'
                    }`}
                  >
                    <Star className={`h-4 w-4 ${isFavorited ? 'fill-current' : ''}`} />
                  </div>
                  <div className="flex-1 text-left">
                    <p className="text-sm font-bold text-white">Favorites</p>
                    <p className="text-[11px] text-zinc-400">
                      {isFavorited ? 'Saved in your library' : 'Add to liked songs'}
                    </p>
                  </div>
                  {isFavorited && <Check className="h-4 w-4 text-emerald-400" />}
                </button>

                {/* New Playlist Inline Creator */}
                <div className="flex items-center justify-between px-1 mb-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-zinc-500">
                    Add to playlist
                  </span>
                  <button
                    onClick={() => setShowNewPlaylist((v) => !v)}
                    className="text-xs font-bold text-zinc-200 hover:text-white flex items-center gap-1"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    New Playlist
                  </button>
                </div>

                <AnimatePresence initial={false}>
                  {showNewPlaylist && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="overflow-hidden mb-3"
                    >
                      <div className="p-3 rounded-2xl bg-zinc-900 border border-white/10 space-y-2.5">
                        <input
                          type="text"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Playlist name..."
                          autoFocus
                          className="w-full px-3 py-2 bg-zinc-950 border border-white/10 rounded-xl text-sm text-white placeholder-zinc-500 focus:outline-none focus:border-zinc-400"
                        />
                        <div className="flex items-center justify-between">
                          <label className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isPublic}
                              onChange={(e) => setIsPublic(e.target.checked)}
                              className="accent-zinc-400 rounded"
                            />
                            Public playlist
                          </label>
                          <button
                            onClick={handleCreateAndAdd}
                            disabled={!newName.trim() || createPlaylistMutation.isPending}
                            className="px-3.5 py-1.5 rounded-full bg-zinc-200 hover:bg-white text-black text-xs font-bold disabled:opacity-50 flex items-center gap-1.5"
                          >
                            {createPlaylistMutation.isPending && (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            )}
                            Create & Add
                          </button>
                        </div>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>

                {/* Playlists List */}
                <div className="max-h-56 overflow-y-auto space-y-1.5 pr-0.5">
                  {userPlaylists.length === 0 ? (
                    <p className="text-xs text-zinc-500 py-4 text-center">
                      No playlists yet — create one above.
                    </p>
                  ) : (
                    userPlaylists.map((pl) => {
                      const isAdded = addedIds.has(pl.id);
                      return (
                        <button
                          key={pl.id}
                          onClick={() => handleAddToPlaylist(pl.id, pl.name)}
                          disabled={addSongMutation.isPending}
                          className="w-full flex items-center gap-3 px-2.5 py-2 rounded-xl hover:bg-white/5 active:bg-white/10 transition-colors text-left"
                        >
                          <div className="w-10 h-10 rounded-lg bg-zinc-900 flex items-center justify-center flex-shrink-0 overflow-hidden border border-white/5">
                            {pl.cover_image_url ? (
                              <img
                                src={pl.cover_image_url}
                                alt=""
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <Music2 className="h-4 w-4 text-zinc-500" />
                            )}
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm font-semibold text-white truncate">{pl.name}</p>
                            <div className="flex items-center gap-1 text-[11px] text-zinc-500">
                              {pl.is_public ? (
                                <Globe className="h-3 w-3" />
                              ) : (
                                <Lock className="h-3 w-3" />
                              )}
                              <span>{pl.is_public ? 'Public' : 'Private'}</span>
                            </div>
                          </div>
                          {isAdded ? (
                            <Check className="h-4 w-4 text-emerald-400 flex-shrink-0" />
                          ) : (
                            <Plus className="h-4 w-4 text-zinc-500 flex-shrink-0" />
                          )}
                        </button>
                      );
                    })
                  )}
                </div>
              </motion.div>
            </motion.div>
          )}
        </AnimatePresence>
      </>
    );
  }
);
AddToLibraryButton.displayName = 'AddToLibraryButton';
