import { Capacitor, registerPlugin } from '@capacitor/core';
import { Innertube, ClientType } from 'youtubei.js';
import type { YTMusicResult } from './songs';

interface YTStreamProxyPlugin {
  getBaseUrl(): Promise<{ url: string }>;
  setCookie(options: { cookie: string }): Promise<void>;
  getSignedIn(): Promise<{ signedIn: boolean }>;
  signIn(): Promise<{ signedIn: boolean }>;
  signOut(): Promise<void>;
}

const YTStreamProxy = registerPlugin<YTStreamProxyPlugin>('YTStreamProxy');

interface YtExtractPlugin {
  extract(options: { videoId: string; cookie?: string; quality: string }): Promise<{
    audioUrl: string;
    headers: Record<string, string>;
    mimeType: string;
  }>;
}
const YtExtract = registerPlugin<YtExtractPlugin>('YtExtract');
let nativeProxyBaseUrl: string | null = null;
const YT_COOKIE_KEY = 'mumu_yt_cookie';

export function getYTCookie(): string {
  try {
    return localStorage.getItem(YT_COOKIE_KEY) || '';
  } catch {
    return '';
  }
}

export async function setYTCookie(cookie: string): Promise<void> {
  const trimmed = cookie.trim();
  try {
    if (trimmed) {
      localStorage.setItem(YT_COOKIE_KEY, trimmed);
    } else {
      localStorage.removeItem(YT_COOKIE_KEY);
    }
  } catch {
    // ignore
  }
  if (Capacitor.isNativePlatform()) {
    await YTStreamProxy.setCookie({ cookie: trimmed });
    nativeProxyBaseUrl = null;
  }
}

let ytPromise: Promise<Innertube> | null = null;

export async function isYouTubeSignedIn(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await YTStreamProxy.getSignedIn();
    return !!res.signedIn;
  } catch {
    return false;
  }
}

export async function signInToYouTube(): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const res = await YTStreamProxy.signIn();
    if (res?.signedIn) {
      const cookie = getYTCookie();
      if (cookie) await YTStreamProxy.setCookie({ cookie });
      nativeProxyBaseUrl = null; // force re-resolve base URL / refresh
      return true;
    }
    return false;
  } catch (err) {
    console.warn('YouTube sign-in failed:', err);
    return false;
  }
}

export async function signOutFromYouTube(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    await YTStreamProxy.signOut();
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(YT_COOKIE_KEY);
  } catch {
    // ignore
  }
  nativeProxyBaseUrl = null;
}

function getClientInnertube(clientType: ClientType = ClientType.WEB): Promise<Innertube> {
  if (clientType === ClientType.WEB && ytPromise) return ytPromise;
  const p = Innertube.create({
    client_type: clientType,
    retrieve_player: clientType === ClientType.WEB,
  }).catch((err) => {
    if (clientType === ClientType.WEB) ytPromise = null;
    throw err;
  });
  if (clientType === ClientType.WEB) ytPromise = p;
  return p;
}

const streamUrlCache = new Map<string, { url: string; expiresAt: number }>();
const STREAM_TTL_MS = 45 * 60 * 1000; // 45 minutes

export function extractYTVideoId(audioUrl: string | null | undefined): string | null {
  if (!audioUrl) return null;
  if (audioUrl.startsWith('ytmusic://')) {
    return audioUrl.slice('ytmusic://'.length).trim() || null;
  }
  const match =
    audioUrl.match(/\/api\/ytmusic\/stream\/([a-zA-Z0-9_-]{6,20})/) ||
    audioUrl.match(/[?&]v=([a-zA-Z0-9_-]{11})/) ||
    audioUrl.match(/youtu\.be\/([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : null;
}

/**
 * Search YouTube Music directly from the user's device (uses user's own IP).
 */

/**
 * Resolve an artist display name from an InnerTube item, trying several common
 * shapes so tracks don't show "Unknown Artist".
 */
export function resolveYTArtist(item: any): string {
  if (!item) return 'Unknown Artist';
  const fromArr = Array.isArray(item.artists)
    ? item.artists.map((a: any) => a?.name).filter(Boolean).join(', ')
    : '';
  if (fromArr) return fromArr;
  const direct = item.artist?.name || item.artist || item.author?.name || item.owner?.name || item.uploader;
  if (direct) return String(direct);
  // Subtitle often looks like "Artist • Album" or "Artist"
  const sub = item.subtitle?.text || item.subtitle || item.line3;
  if (typeof sub === 'string' && sub.trim()) {
    const head = sub.split(' • ')[0].split(' - ')[0].trim();
    if (head && head.length < 120) return head;
  }
  // Title sometimes contains " - Artist"
  const title = String(item.title || '');
  const dash = title.split(' - ');
  if (dash.length > 1 && dash[dash.length - 1].length < 120) return dash[dash.length - 1].trim();
  return 'Unknown Artist';
}

export async function searchYTMusicClient(query: string): Promise<YTMusicResult[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  const yt = await getClientInnertube();
  const search = await yt.music.search(q, { type: 'song' });

  const results: YTMusicResult[] = [];
  const songItems = (search as any)?.songs?.contents || [];
  const shelfItems = ((search as any)?.contents || []).flatMap((c: any) => c?.contents || []);
  const items = songItems.length > 0 ? songItems : shelfItems;

  for (const item of items) {
    const videoId = item?.id;
    if (!videoId) continue;
    const artists = resolveYTArtist(item);
    const thumbs = item.thumbnails || item.thumbnail?.contents || [];
    const thumb =
      Array.isArray(thumbs) && thumbs.length > 0
        ? thumbs[0]?.url || thumbs[thumbs.length - 1]?.url || null
        : null;
    const durationSec = item.duration?.seconds ? Number(item.duration.seconds) : null;

    results.push({
      id: String(videoId),
      title: String(item.title || 'Untitled'),
      artist: String(artists || 'Unknown Artist'),
      duration: durationSec,
      thumbnail: thumb,
      url: `https://music.youtube.com/watch?v=${videoId}`,
    });
    if (results.length >= 10) break;
  }

  return results;
}

/**
 * Resolve a direct audio stream URL on the user's device using the native
 * innertubex extractor (handles player cipher + PO token). Falls back to the
 * Java proxy if extraction fails.
 */
export async function extractStreamUrl(videoId: string, quality: "LOW"|"AUTO"|"HIGH"="HIGH"): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const signedIn = await isYouTubeSignedIn();
      const cookie = signedIn ? undefined : (getYTCookie() || undefined);
      const res = await YtExtract.extract({ videoId, cookie, quality });
      if (res?.audioUrl) return res.audioUrl;
    } catch (e) {
      console.warn('YtExtract failed, falling back to proxy', e);
    }
    // Fallback: Java proxy stream endpoint
    if (!nativeProxyBaseUrl) {
      const signedIn = await isYouTubeSignedIn();
      if (!signedIn) {
        const savedCookie = getYTCookie();
        if (savedCookie) await YTStreamProxy.setCookie({ cookie: savedCookie });
      }
      const res = await YTStreamProxy.getBaseUrl();
      nativeProxyBaseUrl = res.url;
    }
    return `${nativeProxyBaseUrl}/stream/${videoId}`;
  }

  const cached = streamUrlCache.get(videoId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.url;
  }

  // Try ANDROID and IOS first (direct URLs, no JS player decipher needed), then WEB
  for (const ct of [ClientType.ANDROID, ClientType.IOS, ClientType.WEB]) {
    try {
      const yt = await getClientInnertube(ct);
      const info = await yt.getBasicInfo(videoId);
      const format = info.chooseFormat({ type: 'audio', quality: 'best' });
      const url = format
        ? ct === ClientType.WEB
          ? await format.decipher(yt.session.player)
          : format.url || (await format.decipher(yt.session.player))
        : null;

      if (url) {
        streamUrlCache.set(videoId, { url, expiresAt: Date.now() + STREAM_TTL_MS });
        return url;
      }
    } catch (err) {
      console.warn(`YT stream resolve failed for ${ct}:`, err);
    }
  }

  throw new Error('Could not resolve audio stream');
}

/**
 * Fetch curated YouTube Music home recommendations directly from InnerTube.
 */
export async function fetchYTMusicRecommended(): Promise<YTMusicResult[]> {
  try {
    const yt = await getClientInnertube();
    const home = await yt.music.getHomeFeed();
    const results: YTMusicResult[] = [];
    const sections = (home as any)?.sections || [];

    for (const sec of sections) {
      const items = sec?.contents || [];
      for (const item of items) {
        const videoId = item?.id;
        if (!videoId || typeof videoId !== 'string' || videoId.length !== 11) continue;
        const artists = resolveYTArtist(item);
        const thumbs = item.thumbnails || item.thumbnail?.contents || [];
        const thumb =
          Array.isArray(thumbs) && thumbs.length > 0
            ? thumbs[0]?.url || thumbs[thumbs.length - 1]?.url || null
            : null;

        results.push({
          id: videoId,
          title: String(item.title || 'Untitled'),
          artist: String(artists || 'YouTube Music'),
          duration: item.duration?.seconds ? Number(item.duration.seconds) : null,
          thumbnail: thumb,
          url: `https://music.youtube.com/watch?v=${videoId}`,
        });
        if (results.length >= 16) return results;
      }
    }
    return results;
  } catch {
    return [];
  }
}
