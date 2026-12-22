import { apiFetch, apiUpload } from './api';
import { normalizePlaylist, normalizeSong } from './normalize';
import type { Playlist, Song } from '../types/music';

export interface PlaylistWithSongs extends Playlist {
  songs: Song[];
}

export const getMyPlaylists = async (_userId: string): Promise<Playlist[]> => {
  const { playlists } = await apiFetch<{ playlists: any[] }>('/api/playlists/me');
  return (playlists ?? []).map(normalizePlaylist);
};

export const getPublicPlaylists = async (): Promise<Playlist[]> => {
  const { playlists } = await apiFetch<{ playlists: any[] }>('/api/playlists/public');
  return (playlists ?? []).map(normalizePlaylist);
};

export const getPlaylistById = async (playlistId: string): Promise<PlaylistWithSongs> => {
  const { playlist } = await apiFetch<{ playlist: any }>(
    `/api/playlists/${encodeURIComponent(playlistId)}`
  );
  return normalizePlaylist(playlist) as PlaylistWithSongs;
};

export const createPlaylist = async (
  _userId: string,
  name: string,
  description?: string,
  isPublic = false
): Promise<Playlist> => {
  const { playlist } = await apiFetch<{ playlist: any }>('/api/playlists', {
    method: 'POST',
    body: JSON.stringify({
      name,
      description: description || null,
      is_public: isPublic,
    }),
  });
  return normalizePlaylist(playlist);
};

export const addSongToPlaylist = async (playlistId: string, songId: string): Promise<void> => {
  await apiFetch(`/api/playlists/${encodeURIComponent(playlistId)}/tracks`, {
    method: 'POST',
    body: JSON.stringify({ song_id: songId }),
  });
};

export const removeSongFromPlaylist = async (playlistId: string, songId: string): Promise<void> => {
  await apiFetch(
    `/api/playlists/${encodeURIComponent(playlistId)}/tracks/${encodeURIComponent(songId)}`,
    { method: 'DELETE' }
  );
};

export const deletePlaylist = async (playlistId: string): Promise<void> => {
  await apiFetch(`/api/playlists/${encodeURIComponent(playlistId)}`, {
    method: 'DELETE',
  });
};

export const uploadPlaylistCover = async (file: Blob, playlistId: string): Promise<string> => {
  const fileName = `playlists/${Date.now()}-${playlistId.substring(0, 8)}.jpg`;
  return apiUpload('cover-art', file, fileName, 'playlists');
};

export const updatePlaylist = async (
  playlistId: string,
  updates: Partial<Pick<Playlist, 'name' | 'description' | 'cover_image_url' | 'is_public'>>
): Promise<Playlist> => {
  const { playlist } = await apiFetch<{ playlist: any }>(
    `/api/playlists/${encodeURIComponent(playlistId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(updates),
    }
  );
  return normalizePlaylist(playlist);
};

// ─── Favorites ─────────────────────────────────────────────────

export const getUserFavoriteSongIds = async (_userId: string): Promise<Set<string>> => {
  const { songIds } = await apiFetch<{ songIds: string[] }>('/api/playlists/favorites/ids');
  return new Set(songIds ?? []);
};

export const toggleFavorite = async (_userId: string, songId: string): Promise<boolean> => {
  const { favorited } = await apiFetch<{ favorited: boolean }>('/api/playlists/favorites/toggle', {
    method: 'POST',
    body: JSON.stringify({ song_id: songId }),
  });
  return Boolean(favorited);
};

export const getFavoriteSongs = async (_userId: string): Promise<Song[]> => {
  const { songs } = await apiFetch<{ songs: any[] }>('/api/playlists/favorites/songs');
  return (songs ?? []).map(normalizeSong);
};

export const getUserFavoritesPlaylist = async (_userId: string): Promise<Playlist | null> => {
  const { playlist } = await apiFetch<{ playlist: any | null }>('/api/playlists/favorites/playlist');
  return playlist ? normalizePlaylist(playlist) : null;
};

export const ensureFavoritesPlaylist = async (_userId: string): Promise<string | null> => {
  const { playlistId } = await apiFetch<{ playlistId: string }>('/api/playlists/favorites/ensure', {
    method: 'POST',
  });
  return playlistId;
};
