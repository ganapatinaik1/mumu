import { Router, Response } from 'express';
import { execFile } from 'child_process';
import { promisify } from 'util';
import { Readable } from 'stream';
import path from 'path';
import fs from 'fs';
import { Innertube } from 'youtubei.js';
import { pool } from '../db.js';
import { AuthRequest, optionalAuth } from '../middleware/auth.js';

const execFileAsync = promisify(execFile);
const router = Router();

const YTDLP_BIN = process.env.YTDLP_BIN || '/usr/local/bin/yt-dlp';
const STORAGE_DIR = process.env.STORAGE_DIR || path.resolve('./storage');
const COMPRESSED_DIR = path.join(STORAGE_DIR, 'audio-files', 'compressed');
const COVER_DIR = path.join(STORAGE_DIR, 'cover-art');

fs.mkdirSync(COMPRESSED_DIR, { recursive: true });
fs.mkdirSync(COVER_DIR, { recursive: true });

export interface YTMusicResult {
  id: string;
  title: string;
  artist: string;
  duration: number | null;
  thumbnail: string | null;
  url: string;
}

let ytPromise: Promise<Innertube> | null = null;
function getInnertube(): Promise<Innertube> {
  if (!ytPromise) {
    ytPromise = Innertube.create({ retrieve_player: false }).catch((err) => {
      ytPromise = null;
      throw err;
    });
  }
  return ytPromise;
}

const searchCache = new Map<string, { results: YTMusicResult[]; expiresAt: number }>();
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000;

function safeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'track'
  );
}

// GET /api/ytmusic/search?q=...
router.get('/search', optionalAuth, async (req: AuthRequest, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.json({ results: [] });
    return;
  }

  const cacheKey = q.toLowerCase();
  const cached = searchCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ results: cached.results, cached: true });
    return;
  }

  try {
    const yt = await getInnertube();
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
      const thumb = Array.isArray(thumbs) && thumbs.length > 0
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
      if (results.length >= 8) break;
    }

    if (searchCache.size >= 100) {
      const oldest = searchCache.keys().next().value;
      if (oldest) searchCache.delete(oldest);
    }
    searchCache.set(cacheKey, { results, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });

    res.json({ results });
  } catch (err: any) {
    console.error('YTMusic search error:', err?.message || err);
    res.status(500).json({ error: 'YouTube Music search failed' });
  }
});

// GET /api/ytmusic/stream/:videoId — stream audio directly via youtubei.js (supports Range/Sync)
router.get('/stream/:videoId', async (req, res: Response) => {
  const videoId = String(req.params.videoId || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    res.status(400).json({ error: 'Invalid videoId' });
    return;
  }

  try {
    const yt = await getInnertube();
    const info = await yt.getBasicInfo(videoId);
    const format = info.chooseFormat({ type: 'audio', quality: 'best' });
    const streamUrl = format ? await format.decipher(yt.session.player) : null;

    if (streamUrl) {
      const headers: Record<string, string> = {};
      if (req.headers.range) {
        headers['Range'] = String(req.headers.range);
      }
      const upstream = await fetch(streamUrl, { headers });
      if (upstream.ok || upstream.status === 206) {
        res.status(upstream.status);
        res.setHeader('Content-Type', upstream.headers.get('content-type') || format.mime_type || 'audio/mp4');
        res.setHeader('Accept-Ranges', 'bytes');
        const contentLength = upstream.headers.get('content-length');
        if (contentLength) res.setHeader('Content-Length', contentLength);
        const contentRange = upstream.headers.get('content-range');
        if (contentRange) res.setHeader('Content-Range', contentRange);

        if (upstream.body) {
          Readable.fromWeb(upstream.body as any).pipe(res);
          return;
        }
      }
    }

    // Fallback: direct youtubei.js ReadableStream
    const webStream = await yt.download(videoId, { type: 'audio', quality: 'best', format: 'any' });
    res.status(200);
    res.setHeader('Content-Type', 'audio/mp4');
    Readable.fromWeb(webStream as any).pipe(res);
  } catch (err: any) {
    console.error('YTMusic stream error:', err?.message || err);
    if (!res.headersSent) {
      res.status(502).json({ error: 'Failed to stream audio' });
    }
  }
});

// POST /api/ytmusic/play — register track in DB with /api/ytmusic/stream/:id for instant play & sync
router.post('/play', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { id, title, artist, duration, thumbnail } = req.body || {};
  const videoId = String(id || '').trim();
  if (!/^[a-zA-Z0-9_-]{6,20}$/.test(videoId)) {
    res.status(400).json({ error: 'Valid YouTube videoId is required' });
    return;
  }

  try {
    const cleanTitle = String(title || 'Untitled').trim();
    const cleanArtist = String(artist || 'Unknown Artist').trim();
    const streamPath = `/api/ytmusic/stream/${videoId}`;

    const existingSong = await pool.query(
      `SELECT s.*,
         CASE WHEN a.id IS NOT NULL THEN json_build_object('id', a.id, 'name', a.name, 'image_url', a.image_url, 'is_verified', a.is_verified) ELSE NULL END AS artist
       FROM public.songs s
       LEFT JOIN public.artists a ON a.id = s.artist_id
       WHERE s.audio_url = $1 OR (LOWER(s.title) = LOWER($2) AND LOWER(COALESCE(a.name, '')) = LOWER($3))
       LIMIT 1`,
      [streamPath, cleanTitle, cleanArtist]
    );
    if (existingSong.rows[0]) {
      res.json({ song: existingSong.rows[0] });
      return;
    }

    let artistId: string | null = null;
    if (cleanArtist) {
      const existingArtist = await pool.query(
        'SELECT id FROM public.artists WHERE LOWER(name) = LOWER($1) LIMIT 1',
        [cleanArtist]
      );
      if (existingArtist.rows[0]) {
        artistId = existingArtist.rows[0].id;
      } else {
        const created = await pool.query(
          'INSERT INTO public.artists (name) VALUES ($1) RETURNING id',
          [cleanArtist]
        );
        artistId = created.rows[0].id;
      }
    }

    const insertRes = await pool.query(
      `INSERT INTO public.songs (
         title, artist_id, duration, audio_url, cover_image_url, audio_format
       ) VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING *`,
      [
        cleanTitle,
        artistId,
        duration ? Math.round(Number(duration)) : 0,
        streamPath,
        thumbnail || null,
        'm4a',
      ]
    );

    const song = insertRes.rows[0];
    res.status(201).json({
      song: {
        ...song,
        artist: artistId ? { id: artistId, name: cleanArtist, image_url: null, is_verified: false } : null,
      },
    });
  } catch (err: any) {
    console.error('YTMusic play register error:', err?.message || err);
    res.status(500).json({ error: 'Failed to register stream' });
  }
});

// POST /api/ytmusic/download
router.post('/download', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { id, url, title, artist, duration, thumbnail } = req.body || {};
  const videoId = String(id || '').trim();
  const trackUrl = String(url || (videoId ? `https://music.youtube.com/watch?v=${videoId}` : '')).trim();

  if (!trackUrl || !trackUrl.startsWith('http')) {
    res.status(400).json({ error: 'Valid track URL or ID is required' });
    return;
  }

  try {
    const cleanTitle = String(title || 'Untitled').trim();
    const cleanArtist = String(artist || 'Unknown Artist').trim();

    // Return existing song if same title & artist already imported
    const existingSong = await pool.query(
      `SELECT s.*,
         CASE WHEN a.id IS NOT NULL THEN json_build_object('id', a.id, 'name', a.name, 'image_url', a.image_url, 'is_verified', a.is_verified) ELSE NULL END AS artist
       FROM public.songs s
       LEFT JOIN public.artists a ON a.id = s.artist_id
       WHERE LOWER(s.title) = LOWER($1) AND LOWER(COALESCE(a.name, '')) = LOWER($2)
       LIMIT 1`,
      [cleanTitle, cleanArtist]
    );
    if (existingSong.rows[0]) {
      res.json({ song: existingSong.rows[0], cached: true });
      return;
    }

    const baseName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${safeSlug(cleanTitle)}`;
    const outTemplate = path.join(COMPRESSED_DIR, `${baseName}.%(ext)s`);

    await execFileAsync(
      YTDLP_BIN,
      [
        '-x',
        '--audio-format', 'mp3',
        '--audio-quality', '128K',
        '--no-playlist',
        '--no-warnings',
        '-o', outTemplate,
        trackUrl,
      ],
      { timeout: 120000 }
    );

    const mp3File = `${baseName}.mp3`;
    const mp3Path = path.join(COMPRESSED_DIR, mp3File);
    if (!fs.existsSync(mp3Path)) {
      res.status(500).json({ error: 'Downloaded audio file not found' });
      return;
    }

    const stat = fs.statSync(mp3Path);

    let coverUrl: string | null = null;
    if (thumbnail && typeof thumbnail === 'string' && thumbnail.startsWith('http')) {
      try {
        const imgResp = await fetch(thumbnail);
        if (imgResp.ok) {
          const buf = Buffer.from(await imgResp.arrayBuffer());
          const coverName = `${baseName}.jpg`;
          fs.writeFileSync(path.join(COVER_DIR, coverName), buf);
          coverUrl = `/storage/cover-art/${coverName}`;
        }
      } catch {
        coverUrl = null;
      }
    }

    let artistId: string | null = null;
    if (cleanArtist) {
      const existingArtist = await pool.query(
        'SELECT id FROM public.artists WHERE LOWER(name) = LOWER($1) LIMIT 1',
        [cleanArtist]
      );
      if (existingArtist.rows[0]) {
        artistId = existingArtist.rows[0].id;
      } else {
        const created = await pool.query(
          'INSERT INTO public.artists (name) VALUES ($1) RETURNING id',
          [cleanArtist]
        );
        artistId = created.rows[0].id;
      }
    }

    const audioUrl = `/storage/audio-files/compressed/${mp3File}`;
    const insertRes = await pool.query(
      `INSERT INTO public.songs (
         title, artist_id, duration, audio_url, cover_image_url,
         bitrate_kbps, file_size_bytes, audio_format
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       RETURNING *`,
      [
        cleanTitle,
        artistId,
        duration ? Math.round(Number(duration)) : 0,
        audioUrl,
        coverUrl,
        128,
        stat.size,
        'mp3',
      ]
    );

    const song = insertRes.rows[0];
    res.status(201).json({
      song: {
        ...song,
        artist: artistId ? { id: artistId, name: cleanArtist, image_url: null, is_verified: false } : null,
      },
      cached: false,
    });
  } catch (err: any) {
    console.error('YTMusic download error:', err?.message || err);
    res.status(500).json({ error: err?.message || 'Failed to download track' });
  }
});

export default router;
