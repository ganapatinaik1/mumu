import { apiFetch } from './api';
import { normalizeSong } from './normalize';
import type { Song } from '../types/music';

export const fetchSongs = async (): Promise<Song[]> => {
  const { songs } = await apiFetch<{ songs: any[] }>('/api/songs');
  return (songs ?? []).map(normalizeSong);
};

export const fetchSongById = async (id: string): Promise<Song> => {
  const { song } = await apiFetch<{ song: any }>(`/api/songs/${encodeURIComponent(id)}`);
  return normalizeSong(song);
};

export const fetchSongsByGenre = async (genre: string): Promise<Song[]> => {
  const { songs } = await apiFetch<{ songs: any[] }>(
    `/api/songs?genre=${encodeURIComponent(genre)}`
  );
  return (songs ?? []).map(normalizeSong);
};

export const fetchRecentlyPlayed = async (): Promise<Song[]> => {
  const { history } = await apiFetch<{ history: any[] }>('/api/catalog/history/me');
  return (history ?? []).map(normalizeSong);
};

export const incrementPlayCount = async (id: string): Promise<void> => {
  try {
    await apiFetch(`/api/songs/${encodeURIComponent(id)}/play`, {
      method: 'POST',
      body: JSON.stringify({ listened_seconds: 0, completed: false }),
    });
  } catch {
    // fire-and-forget
  }
};
