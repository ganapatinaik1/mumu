import { Capacitor, registerPlugin } from '@capacitor/core';
import { Innertube, ClientType } from 'youtubei.js';
import type { YTMusicResult } from './songs';

interface YTStreamProxyPlugin {
  getBaseUrl(): Promise<{ url: string }>;
  setCookie(options: { cookie: string }): Promise<void>;
}

const YTStreamProxy = registerPlugin<YTStreamProxyPlugin>('YTStreamProxy');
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
  }
}

let ytPromise: Promise<Innertube> | null = null;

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
  const match = audioUrl.match(/\/api\/ytmusic\/stream\/([a-zA-Z0-9_-]{6,20})/);
  return match ? match[1] : null;
}

/**
 * Search YouTube Music directly from the user's device (uses user's own IP).
 */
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
    const artists = Array.isArray(item.artists)
      ? item.artists.map((a: any) => a?.name).filter(Boolean).join(', ')
      : item.author?.name || 'Unknown Artist';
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
 * Resolve a direct audio stream URL on the user's device via youtubei.js.
 */
export async function resolveYTStreamUrl(videoId: string): Promise<string> {
  // On native Android, use the local Java InnerTube proxy (proper User-Agent + zero 403)
  if (Capacitor.isNativePlatform()) {
    if (!nativeProxyBaseUrl) {
      const savedCookie = getYTCookie();
      if (savedCookie) {
        await YTStreamProxy.setCookie({ cookie: savedCookie });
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
        const artists = Array.isArray(item.artists)
          ? item.artists.map((a: any) => a?.name).filter(Boolean).join(', ')
          : item.subtitle?.text || 'YouTube Music';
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
