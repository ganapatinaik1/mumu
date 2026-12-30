import type { Song } from '../types/music';
import { Capacitor, registerPlugin } from '@capacitor/core';

interface YtBrowsePlugin {
  songCredits(options:{ids:string[];cookie?:string}):Promise<{credits:Record<string,string>}>;
  recommendations(options:{videoId:string;cookie?:string}):Promise<{songs:BrowseItem[]}>;
  continuePage(options:{cookie?:string;cursor:string}):Promise<BrowsePageResult>;
  search(options: { query: string; filter?: string; cookie?: string }): Promise<{
    cursor?:string;
    song: any[];
    album: any[];
    artist: any[];
    playlist: any[];
  }>;
  artistPage(options: { browseId: string; cookie?: string }): Promise<any>;
  playlistPage(options: { browseId: string; cookie?: string }): Promise<any>;
  homeFeed(options: { cookie?: string; browseId?: string; params?: string | null }): Promise<{ cursor?:string; shelves: Shelf[]; chips: BrowseItem[] }>;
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
  author?: string;
  subtitle?: string;
  explicit?: boolean;
  videoType?: string;
  params?: string | null;
  type: 'link' | 'song' | 'album' | 'artist' | 'playlist';
  id: string;
  title: string;
  thumbnail: string | null;
  artists?: { name: string; id: string | null }[];
  album?: { name: string; id: string } | null;
  duration?: string | null;
  year?: string | null;
}

export interface BrowsePageResult {
  cursor?: string;
  results?: BrowseItem[];
  shelves?: Shelf[];
  found?: boolean;
  sections?: Shelf[];
  description?: string;
  subtitle?: string;
  playlist?: BrowseItem;
  artist?: { id: string; title: string; thumbnail: string | null };
  album?: { id: string; title: string; thumbnail: string | null; artists?: { name: string; id: string | null }[]; year?: string | null };
  songs?: any[];
  albums?: any[];
  related?: any[];
}

export async function ytBrowseSearch(
  query: string,
  filter: 'all' | 'songs' | 'videos' | 'albums' | 'artists' | 'playlists' | 'community'
): Promise<{song:BrowseItem[];artist:BrowseItem[];album:BrowseItem[];playlist:BrowseItem[];cursor?:string}> {
  if (!Capacitor.isNativePlatform()) return { song: [], album: [], artist: [], playlist: [] };
  const cookie = await cookieHeader();
  const res = await YtBrowse.search({ query, filter: filter === 'all' ? undefined : filter, cookie });
  const map = (arr: any[] = [], type: string): BrowseItem[] =>
    (arr || []).map((it) => ({
      ...it,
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
    cursor:res.cursor,
    song: map(res.song, 'song'),
    album: map(res.album, 'album'),
    artist: map(res.artist, 'artist'),
    playlist: map(res.playlist, 'playlist'),
  };
}

export interface Shelf { title: string; items: BrowseItem[]; more?: BrowseItem }
export async function ytHomeFeed(link?: BrowseItem) {
  if (!Capacitor.isNativePlatform()) return { cursor:undefined, shelves: [] as Shelf[], chips: [] as BrowseItem[] };
  return YtBrowse.homeFeed({cookie: await cookieHeader(), browseId: link?.id || undefined, params: link?.params});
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
export function feedSong(it: BrowseItem): Song {
  return {
    id: it.id,
    title: it.title,
    artist_id: it.artists?.[0]?.id ?? null,
    album_id: it.album?.id ?? null,
    duration: Number(it.duration) || null,
    genre: null,
    release_year: null,
    audio_url: `ytmusic://${it.id}`,
    cover_image_url: it.thumbnail ?? null,
    play_count: 0,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    artist: it.artists?.[0] ? { id: it.artists[0].id ?? '', name: it.artists[0].name ?? 'Unknown Artist', bio: null, image_url: null, created_at: '', updated_at: '' } : undefined,
    album: it.album ? { id: it.album.id ?? '', title: it.album.name ?? '', artist_id: null, cover_image_url: null, release_year: null, created_at: '', updated_at: '' } : undefined,
  };
}


export async function continuePage(cursor:string) {
  return YtBrowse.continuePage({cursor,cookie:await cookieHeader()});
}

export async function songRadio(videoId:string) {
  const result = await YtBrowse.recommendations({videoId,cookie:await cookieHeader()});
  return result.songs.filter(it=>it.id !== videoId && it.videoType !== 'MUSIC_VIDEO_TYPE_PODCAST_EPISODE');
}

export async function songCredits(ids:string[]):Promise<Record<string,string>> {
  if (!ids.length || !Capacitor.isNativePlatform()) return {};
  return (await YtBrowse.songCredits({ids,cookie:await cookieHeader()})).credits;
}
