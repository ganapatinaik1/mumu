import { apiFetch } from './api';
import { normalizeSong, normalizeArtist, normalizeAlbum, normalizeProfile } from './normalize';
import type { SearchResults } from '../types/search';

export const search = async (query: string, signal?: AbortSignal): Promise<SearchResults> => {
  const q = query.trim();
  if (!q) return { songs: [], artists: [], albums: [], users: [] };

  const data = await apiFetch<{
    songs: any[];
    artists: any[];
    albums: any[];
    users: any[];
  }>(`/api/catalog/search?q=${encodeURIComponent(q)}`, {signal});

  return {
    songs: (data.songs ?? []).map(normalizeSong),
    artists: (data.artists ?? []).map(normalizeArtist).filter(Boolean) as any[],
    albums: (data.albums ?? []).map(normalizeAlbum).filter(Boolean) as any[],
    users: (data.users ?? []).map(normalizeProfile).filter(Boolean) as any[],
  };
};
