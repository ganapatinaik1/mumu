import { Capacitor, registerPlugin } from '@capacitor/core';

interface YtBrowsePlugin {
  search(options: { query: string; filter?: string; cookie?: string }): Promise<{
    song: any[];
    album: any[];
    artist: any[];
    playlist: any[];
  }>;
  artistPage(options: { browseId: string; cookie?: string }): Promise<any>;
  playlistPage(options: { browseId: string; cookie?: string }): Promise<any>;
  homeFeed(options: { cookie?: string }): Promise<{ shelves: { title: string; items: any[] }[] }>;
  albumPage(options: { browseId: string; cookie?: string }): Promise<any>;
}

const YtBrowse = registerPlugin<YtBrowsePlugin>('YtBrowse');

async function cookieHeader(): Promise<string | undefined> {
  if (!Capacitor.isNativePlatform()) return undefined;
  try {
    const { getYTCookie } = await import('./ytmusicClient');
    return getYTCookie() || undefined;
  } catch {
    return undefined;
  }
}

export interface BrowseItem {
  type: 'song' | 'album' | 'artist' | 'playlist';
  id: string;
  title: string;
  thumbnail: string | null;
  artists?: { name: string; id: string | null }[];
  album?: { name: string; id: string } | null;
  duration?: string | null;
  year?: string | null;
}

export interface BrowsePageResult {
  found?: boolean;
  artist?: { id: string; title: string; thumbnail: string | null };
  album?: { id: string; title: string; thumbnail: string | null; artists?: { name: string; id: string | null }[]; year?: string | null };
  songs?: any[];
  albums?: any[];
  related?: any[];
}

export async function ytBrowseSearch(
  query: string,
  filter: 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists'
): Promise<Record<string, BrowseItem[]>> {
  if (!Capacitor.isNativePlatform()) return { song: [], album: [], artist: [], playlist: [] };
  const cookie = await cookieHeader();
  const res = await YtBrowse.search({ query, filter: filter === 'all' ? undefined : filter, cookie });
  const map = (arr: any[] = [], type: string): BrowseItem[] =>
    (arr || []).map((it) => ({
      type: it.type ?? type,
      id: it.id,
      title: it.title,
      thumbnail: it.thumbnail ?? null,
      artists: it.artists ?? [],
      album: it.album ?? null,
      duration: it.duration ?? null,
      year: it.year ?? null,
    }));
  return {
    song: map(res.song, 'song'),
    album: map(res.album, 'album'),
    artist: map(res.artist, 'artist'),
    playlist: map(res.playlist, 'playlist'),
  };
}

export async function ytHomeFeed(): Promise<{ title: string; items: any[] }[]> {
  if (!Capacitor.isNativePlatform()) return [];
  const cookie = await cookieHeader();
  const res = await YtBrowse.homeFeed({ cookie });
  return res?.shelves ?? [];
}

export async function ytPlaylistPage(browseId: string): Promise<any> {
  if (!Capacitor.isNativePlatform()) return {};
  const cookie = await cookieHeader();
  return YtBrowse.playlistPage({ browseId, cookie });
}

export async function ytArtistPage(browseId: string): Promise<BrowsePageResult> {
  if (!Capacitor.isNativePlatform()) return {};
  const cookie = await cookieHeader();
  return YtBrowse.artistPage({ browseId, cookie });
}

export async function ytAlbumPage(browseId: string): Promise<BrowsePageResult> {
  if (!Capacitor.isNativePlatform()) return {};
  const cookie = await cookieHeader();
  return YtBrowse.albumPage({ browseId, cookie });
}