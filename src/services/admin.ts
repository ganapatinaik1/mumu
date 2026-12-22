import { apiFetch, apiUpload } from './api';
import { normalizeSong, normalizeArtist, normalizeAlbum } from './normalize';
import type { Song, Artist, Album } from '../types/music';

// ─── Songs ───────────────────────────────────────────────────
export const adminGetSongs = async (): Promise<Song[]> => {
  const { songs } = await apiFetch<{ songs: any[] }>('/api/songs?limit=500');
  return (songs ?? []).map(normalizeSong);
};

export const adminUpdateSong = async (
  id: string,
  updates: Partial<Pick<Song, 'title' | 'artist_id' | 'album_id' | 'duration' | 'genre' | 'release_year' | 'cover_image_url' | 'audio_url' | 'compressed_audio_url'>>
): Promise<Song> => {
  const { song } = await apiFetch<{ song: any }>(`/api/songs/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return normalizeSong(song);
};

export const adminDeleteSong = async (id: string): Promise<void> => {
  await apiFetch(`/api/songs/${encodeURIComponent(id)}`, { method: 'DELETE' });
};

export const adminCreateSong = async (
  song: Pick<Song, 'title' | 'audio_url'> & Partial<Omit<Song, 'id' | 'created_at' | 'updated_at' | 'play_count'>>
): Promise<Song> => {
  const { song: created } = await apiFetch<{ song: any }>('/api/songs/json', {
    method: 'POST',
    body: JSON.stringify(song),
  });
  return normalizeSong(created);
};

// ─── Artists ─────────────────────────────────────────────────
export const adminGetArtists = async (): Promise<Artist[]> => {
  const { artists } = await apiFetch<{ artists: any[] }>('/api/catalog/artists');
  return (artists ?? []).map(normalizeArtist).filter(Boolean) as Artist[];
};

export const adminCreateArtist = async (
  artist: Pick<Artist, 'name'> & Partial<Pick<Artist, 'bio' | 'image_url'>>
): Promise<Artist> => {
  const { artist: created } = await apiFetch<{ artist: any }>('/api/catalog/artists', {
    method: 'POST',
    body: JSON.stringify(artist),
  });
  return normalizeArtist(created)!;
};

export const adminUpdateArtist = async (
  id: string,
  updates: Partial<Pick<Artist, 'name' | 'bio' | 'image_url'>>
): Promise<Artist> => {
  const { artist } = await apiFetch<{ artist: any }>(`/api/catalog/artists/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return normalizeArtist(artist)!;
};

export const adminDeleteArtist = async (id: string): Promise<void> => {
  await apiFetch(`/api/catalog/artists/${encodeURIComponent(id)}`, { method: 'DELETE' });
};

// ─── Albums ──────────────────────────────────────────────────
export const adminGetAlbums = async (): Promise<Album[]> => {
  const { albums } = await apiFetch<{ albums: any[] }>('/api/catalog/albums');
  return (albums ?? []).map(normalizeAlbum).filter(Boolean) as Album[];
};

export const adminCreateAlbum = async (
  album: Pick<Album, 'title'> & Partial<Pick<Album, 'artist_id' | 'cover_image_url' | 'release_year'>>
): Promise<Album> => {
  const { album: created } = await apiFetch<{ album: any }>('/api/catalog/albums', {
    method: 'POST',
    body: JSON.stringify(album),
  });
  return normalizeAlbum(created)!;
};

export const adminUpdateAlbum = async (
  id: string,
  updates: Partial<Pick<Album, 'title' | 'artist_id' | 'cover_image_url' | 'release_year'>>
): Promise<Album> => {
  const { album } = await apiFetch<{ album: any }>(`/api/catalog/albums/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    body: JSON.stringify(updates),
  });
  return normalizeAlbum(album)!;
};

export const adminDeleteAlbum = async (id: string): Promise<void> => {
  await apiFetch(`/api/catalog/albums/${encodeURIComponent(id)}`, { method: 'DELETE' });
};

// ─── Storage ─────────────────────────────────────────────────

/** Upload original audio and return its public URL */
export const adminUploadAudio = async (file: File): Promise<string> => {
  const fileExt = file.name.split('.').pop() || 'mp3';
  const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}.${fileExt}`;
  return apiUpload('audio-files', file, fileName);
};

/** Upload a pre-compressed audio blob to compressed/ path */
export const adminUploadCompressedAudio = async (
  blob: Blob,
  baseName: string,
  ext: string
): Promise<string> => {
  const safeBase = baseName.replace(/[^a-z0-9]/gi, '_').toLowerCase();
  const fileName = `${Date.now()}-${Math.random().toString(36).substring(7)}-${safeBase}.${ext}`;
  return apiUpload('audio-files', blob, fileName, 'compressed');
};

export const adminUploadCover = async (file: Blob, nameStr: string): Promise<string> => {
  const fileName = `${Date.now()}-${nameStr.replace(/[^a-z0-9]/gi, '_').toLowerCase()}.jpg`;
  return apiUpload('cover-art', file, fileName);
};
