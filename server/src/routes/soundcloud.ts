import { Router, Response } from 'express';
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { pool } from '../db.js';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.js';

const execFileAsync = promisify(execFile);
const router = Router();

const YTDLP_BIN = process.env.YTDLP_BIN || '/usr/local/bin/yt-dlp';
const STORAGE_DIR = process.env.STORAGE_DIR || path.resolve('./storage');
const COMPRESSED_DIR = path.join(STORAGE_DIR, 'audio-files', 'compressed');
const COVER_DIR = path.join(STORAGE_DIR, 'cover-art');

fs.mkdirSync(COMPRESSED_DIR, { recursive: true });
fs.mkdirSync(COVER_DIR, { recursive: true });

export interface SoundCloudResult {
  id: string;
  title: string;
  artist: string;
  duration: number | null;
  thumbnail: string | null;
  url: string;
}

function safeSlug(input: string): string {
  return (
    input
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 48) || 'track'
  );
}

const searchCache = new Map<string, { results: SoundCloudResult[]; expiresAt: number }>();
const SEARCH_CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes

// GET /api/soundcloud/search?q=...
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
    const { stdout } = await execFileAsync(
      YTDLP_BIN,
      [
        '--no-config',
        '--ignore-errors',
        '--dump-json',
        '--flat-playlist',
        '--no-warnings',
        '--skip-download',
        '--socket-timeout', '8',
        `scsearch6:${q}`,
      ],
      { timeout: 15000, maxBuffer: 5 * 1024 * 1024 }
    );

    const results: SoundCloudResult[] = stdout
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => {
        try {
          const item = JSON.parse(line);
          const url = item.webpage_url || item.url || '';
          if (!url) return null;
          return {
            id: String(item.id || url),
            title: String(item.title || 'Untitled'),
            artist: String(item.uploader || item.artist || 'SoundCloud'),
            duration: item.duration ? Math.round(Number(item.duration)) : null,
            thumbnail:
              item.thumbnail ||
              (Array.isArray(item.thumbnails) && item.thumbnails.length > 0
                ? item.thumbnails[item.thumbnails.length - 1]?.url || null
                : null),
            url: String(url),
          };
        } catch {
          return null;
        }
      })
      .filter((x): x is SoundCloudResult => x !== null);

    // Keep cache bounded to 100 entries on micro VM
    if (searchCache.size >= 100) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, { results, expiresAt: Date.now() + SEARCH_CACHE_TTL_MS });

    res.json({ results });
  } catch (err: any) {
    console.error('SoundCloud search error:', err?.message || err);
    res.status(500).json({ error: 'SoundCloud search failed' });
  }
});

// POST /api/soundcloud/download
// Downloads a SoundCloud track via yt-dlp, compresses to mp3, saves to DB, and returns the song
router.post('/download', requireAuth, async (req: AuthRequest, res: Response) => {
  const { url, title, artist, duration, thumbnail } = req.body || {};
  const trackUrl = String(url || '').trim();

  if (!trackUrl || !trackUrl.startsWith('http')) {
    res.status(400).json({ error: 'Valid SoundCloud track URL is required' });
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

    // Optional cover download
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

    // Resolve or create artist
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
    console.error('SoundCloud download error:', err?.message || err);
    res.status(500).json({ error: err?.message || 'Failed to download SoundCloud track' });
  }
});

export default router;
