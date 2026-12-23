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

export interface SoundCloudResult {
  id: string;
  title: string;
  artist: string;
  duration: number | null;
  thumbnail: string | null;
  url: string;
}

export const searchSoundCloud = async (
  query: string,
  signal?: AbortSignal
): Promise<SoundCloudResult[]> => {
  const { results } = await apiFetch<{ results: SoundCloudResult[] }>(
    `/api/soundcloud/search?q=${encodeURIComponent(query)}`,
    { signal }
  );
  return results ?? [];
};

export const downloadSoundCloudTrack = async (track: SoundCloudResult): Promise<Song> => {
  const { song } = await apiFetch<{ song: any }>('/api/soundcloud/download', {
    method: 'POST',
    body: JSON.stringify(track),
  });
  return normalizeSong(song);
};

export interface TorrentSearchResult {
  id: string;
  title: string;
  indexer: string;
  sizeBytes: number;
  sizeMb: number;
  seeders: number;
  leechers: number;
  magnet: string | null;
  downloadUrl: string | null;
  tooLarge: boolean;
}

export const searchTorrents = async (
  query: string,
  signal?: AbortSignal
): Promise<TorrentSearchResult[]> => {
  const { results } = await apiFetch<{ results: TorrentSearchResult[] }>(
    `/api/torrents/search?q=${encodeURIComponent(query)}`,
    { signal }
  );
  return results ?? [];
};

export const downloadTorrent = async (
  item: TorrentSearchResult
): Promise<{ torrentId: number | null; queued?: boolean }> => {
  return apiFetch<{ ok: boolean; torrentId: number | null; queued?: boolean }>(
    '/api/torrents/download',
    {
      method: 'POST',
      body: JSON.stringify({
        magnet: item.magnet,
        downloadUrl: item.downloadUrl,
        sizeBytes: item.sizeBytes,
        title: item.title,
      }),
    }
  );
};

export const getTorrentJob = async (
  torrentId: number
): Promise<{ status: string; progressPct: number; song: any | null; error: string | null }> => {
  return apiFetch(`/api/torrents/job/${torrentId}`);
};

export interface YTMusicResult {
  id: string;
  title: string;
  artist: string;
  duration: number | null;
  thumbnail: string | null;
  url: string;
}

export const searchYTMusic = async (
  query: string,
  signal?: AbortSignal
): Promise<YTMusicResult[]> => {
  const { results } = await apiFetch<{ results: YTMusicResult[] }>(
    `/api/ytmusic/search?q=${encodeURIComponent(query)}`,
    { signal }
  );
  return results ?? [];
};

export const streamYTMusicTrack = async (track: YTMusicResult): Promise<Song> => {
  const { song } = await apiFetch<{ song: any }>('/api/ytmusic/play', {
    method: 'POST',
    body: JSON.stringify(track),
  });
  return normalizeSong(song);
};

export const downloadYTMusicTrack = async (track: YTMusicResult): Promise<Song> => {
  const { song } = await apiFetch<{ song: any }>('/api/ytmusic/download', {
    method: 'POST',
    body: JSON.stringify(track),
  });
  return normalizeSong(song);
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
