import { Router, Response } from 'express';
import { execFile } from 'child_process';
import { promisify } from 'util';
import path from 'path';
import fs from 'fs';
import { pool } from '../db.js';
import { AuthRequest, optionalAuth, requireAdmin, requireAuth } from '../middleware/auth.js';

const execFileAsync = promisify(execFile);
const router = Router();

const RQBIT_URL = (process.env.RQBIT_URL || 'http://127.0.0.1:3030').replace(/\/$/, '');
const PROWLARR_URL = (process.env.PROWLARR_URL || 'http://127.0.0.1:9696').replace(/\/$/, '');
const PROWLARR_API_KEY = process.env.PROWLARR_API_KEY || '';
const MAX_SONG_BYTES = 20 * 1024 * 1024; // 20 MB limit
const STORAGE_DIR = process.env.STORAGE_DIR || path.resolve('./storage');
const TORRENTS_DIR = path.join(STORAGE_DIR, 'torrents');
const COMPRESSED_DIR = path.join(STORAGE_DIR, 'audio-files', 'compressed');

const AUDIO_EXTS = new Set(['.mp3', '.m4a', '.aac', '.flac', '.wav', '.ogg', '.opus']);
const ALREADY_COMPRESSED_EXTS = new Set(['.mp3', '.m4a', '.aac', '.ogg', '.opus']);

fs.mkdirSync(TORRENTS_DIR, { recursive: true });
fs.mkdirSync(COMPRESSED_DIR, { recursive: true });

interface ProbeInfo {
  duration: number | null;
  bitrateKbps: number | null;
}

async function probeAudio(filePath: string): Promise<ProbeInfo> {
  try {
    const { stdout } = await execFileAsync('ffprobe', [
      '-v', 'error',
      '-show_entries', 'format=duration,bit_rate',
      '-of', 'json',
      filePath,
    ]);
    const parsed = JSON.parse(stdout);
    const duration = parsed?.format?.duration ? Math.round(Number(parsed.format.duration)) : null;
    const bitrateKbps = parsed?.format?.bit_rate ? Math.round(Number(parsed.format.bit_rate) / 1000) : null;
    return { duration, bitrateKbps };
  } catch {
    return { duration: null, bitrateKbps: null };
  }
}

function cleanBaseName(filePath: string): string {
  return path
    .basename(filePath, path.extname(filePath))
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 48) || 'track';
}

function titleFromFilename(filePath: string): string {
  return path
    .basename(filePath, path.extname(filePath))
    .replace(/[_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function walkAudioFiles(dir: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...walkAudioFiles(full));
    } else if (AUDIO_EXTS.has(path.extname(entry.name).toLowerCase())) {
      results.push(full);
    }
  }
  return results;
}

async function processAndImportAudioFile(
  srcPath: string,
  options: { artistName?: string; genre?: string; targetBitrateKbps?: number } = {}
) {
  const ext = path.extname(srcPath).toLowerCase();
  const targetBitrate = options.targetBitrateKbps ?? 128;
  const probe = await probeAudio(srcPath);

  const isAlreadyCompressed =
    ALREADY_COMPRESSED_EXTS.has(ext) &&
    probe.bitrateKbps !== null &&
    probe.bitrateKbps <= 192;

  const outExt = isAlreadyCompressed ? ext : '.mp3';
  const outName = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}-${cleanBaseName(srcPath)}${outExt}`;
  const destPath = path.join(COMPRESSED_DIR, outName);

  let mode: 'copied_compressed' | 'transcoded_mp3' = 'copied_compressed';
  if (isAlreadyCompressed) {
    fs.copyFileSync(srcPath, destPath);
  } else {
    mode = 'transcoded_mp3';
    await execFileAsync('ffmpeg', [
      '-y',
      '-i', srcPath,
      '-vn',
      '-c:a', 'libmp3lame',
      '-b:a', `${targetBitrate}k`,
      '-ac', '2',
      '-ar', '44100',
      destPath,
    ]);
  }

  const stat = fs.statSync(destPath);
  const finalProbe = mode === 'copied_compressed' ? probe : await probeAudio(destPath);

  let artistId: string | null = null;
  if (options.artistName?.trim()) {
    const cleanArtist = options.artistName.trim();
    const existing = await pool.query(
      'SELECT id FROM public.artists WHERE LOWER(name) = LOWER($1) LIMIT 1',
      [cleanArtist]
    );
    if (existing.rows[0]) {
      artistId = existing.rows[0].id;
    } else {
      const created = await pool.query(
        'INSERT INTO public.artists (name) VALUES ($1) RETURNING id',
        [cleanArtist]
      );
      artistId = created.rows[0].id;
    }
  }

  const title = titleFromFilename(srcPath);
  const audioUrl = `/storage/audio-files/compressed/${outName}`;

  const { rows } = await pool.query(
    `INSERT INTO public.songs (
      title, artist_id, duration, genre, audio_url,
      bitrate_kbps, file_size_bytes, audio_format
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
    RETURNING *`,
    [
      title,
      artistId,
      finalProbe.duration ?? 0,
      options.genre || null,
      audioUrl,
      finalProbe.bitrateKbps ?? (isAlreadyCompressed ? null : targetBitrate),
      stat.size,
      outExt.replace('.', ''),
    ]
  );

  return { song: rows[0], mode, source: path.basename(srcPath) };
}

const prowlarrCache = new Map<string, { results: any[]; expiresAt: number }>();
const PROWLARR_CACHE_TTL_MS = 10 * 60 * 1000;

// GET /api/torrents/search?q=... — search Prowlarr (Audio category, <= 20MB flagged)
router.get('/search', optionalAuth, async (req: AuthRequest, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (q.length < 2) {
    res.json({ results: [] });
    return;
  }

  const cacheKey = q.toLowerCase();
  const cached = prowlarrCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    res.json({ results: cached.results, maxBytes: MAX_SONG_BYTES, cached: true });
    return;
  }

  if (!PROWLARR_API_KEY) {
    res.status(503).json({ error: 'PROWLARR_API_KEY is not configured on the server' });
    return;
  }

  try {
    const searchUrl = `${PROWLARR_URL}/api/v1/search?query=${encodeURIComponent(q)}&type=search&categories=3000`;
    const resp = await fetch(searchUrl, {
      headers: { 'X-Api-Key': PROWLARR_API_KEY },
      signal: AbortSignal.timeout(15000),
    });

    if (!resp.ok) {
      res.status(502).json({ error: `Prowlarr returned ${resp.status}` });
      return;
    }

    const data = (await resp.json()) as any[];
    const results = (Array.isArray(data) ? data : [])
      .map((item) => {
        const sizeBytes = Number(item.size || 0);
        const magnet = item.magnetUrl || (String(item.downloadUrl || '').startsWith('magnet:') ? item.downloadUrl : null);
        return {
          id: String(item.guid || item.infoHash || item.title),
          title: String(item.title || 'Untitled'),
          indexer: String(item.indexer || 'Prowlarr'),
          sizeBytes,
          sizeMb: Number((sizeBytes / (1024 * 1024)).toFixed(2)),
          seeders: Number(item.seeders || 0),
          leechers: Number(item.leechers || 0),
          magnet,
          downloadUrl: item.downloadUrl || null,
          tooLarge: sizeBytes > MAX_SONG_BYTES,
        };
      })
      .filter((r) => Boolean(r.magnet || r.downloadUrl))
      .sort((a, b) => Number(a.tooLarge) - Number(b.tooLarge) || b.seeders - a.seeders)
      .slice(0, 15);

    if (prowlarrCache.size >= 100) {
      const oldest = prowlarrCache.keys().next().value;
      if (oldest) prowlarrCache.delete(oldest);
    }
    prowlarrCache.set(cacheKey, { results, expiresAt: Date.now() + PROWLARR_CACHE_TTL_MS });

    res.json({ results, maxBytes: MAX_SONG_BYTES });
  } catch (err: any) {
    console.error('Prowlarr search error:', err?.message || err);
    res.status(502).json({ error: err?.message || 'Prowlarr search failed' });
  }
});

// Resolve Prowlarr HTTP download URLs (which 301/302 redirect to magnet:? or return .torrent bytes)
async function resolveTorrentTarget(rawTarget: string): Promise<{ body: BodyInit; contentType: string }> {
  let current = rawTarget;
  for (let hop = 0; hop < 5; hop++) {
    if (current.startsWith('magnet:')) {
      return { body: current, contentType: 'text/plain' };
    }
    const resp = await fetch(current, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    if (resp.status >= 300 && resp.status < 400) {
      const loc = resp.headers.get('location');
      if (!loc) break;
      current = loc.startsWith('http') || loc.startsWith('magnet:') ? loc : new URL(loc, current).toString();
      continue;
    }
    if (!resp.ok) {
      throw new Error(`Torrent URL returned HTTP ${resp.status}`);
    }
    const buf = Buffer.from(await resp.arrayBuffer());
    return { body: buf, contentType: 'application/x-bittorrent' };
  }
  return { body: current, contentType: 'text/plain' };
}

// Track active torrent -> imported song jobs
const torrentJobs = new Map<
  number,
  { status: 'downloading' | 'importing' | 'done' | 'error'; song?: any; error?: string }
>();

async function watchAndImportTorrent(torrentId: number, fallbackTitle?: string) {
  torrentJobs.set(torrentId, { status: 'downloading' });
  const maxPolls = 180; // up to 6 minutes (2s interval)
  for (let i = 0; i < maxPolls; i++) {
    await new Promise((r) => setTimeout(r, 2000));
    try {
      const resp = await fetch(`${RQBIT_URL}/torrents/${torrentId}`);
      if (!resp.ok) continue;
      const info = (await resp.json()) as any;
      const stats = info?.stats;
      const isFinished = Boolean(info?.finished || stats?.finished || (stats?.total_bytes > 0 && stats?.progress_bytes >= stats?.total_bytes));
      if (!isFinished) continue;

      torrentJobs.set(torrentId, { status: 'importing' });
      const files: any[] = Array.isArray(info?.details?.files) ? info.details.files : [];
      const audioRelPaths = files
        .map((f) => String(f.name || ''))
        .filter((name) => AUDIO_EXTS.has(path.extname(name).toLowerCase()));

      let firstSong: any = null;
      for (const rel of audioRelPaths) {
        const fullPath = path.join(TORRENTS_DIR, rel);
        if (fs.existsSync(fullPath)) {
          const res = await processAndImportAudioFile(fullPath, {});
          if (!firstSong) firstSong = res.song;
        }
      }
      if (!firstSong && fallbackTitle) {
        const candidates = walkAudioFiles(TORRENTS_DIR).filter((p) =>
          path.basename(p).toLowerCase().includes(fallbackTitle.toLowerCase().slice(0, 12))
        );
        if (candidates[0]) {
          firstSong = (await processAndImportAudioFile(candidates[0], {})).song;
        }
      }
      torrentJobs.set(torrentId, { status: 'done', song: firstSong });
      return;
    } catch {
      // keep polling
    }
  }
  torrentJobs.set(torrentId, { status: 'error', error: 'Torrent download timed out' });
}

// GET /api/torrents/job/:id — poll download/import progress
router.get('/job/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  const id = Number(req.params.id);
  const job = torrentJobs.get(id);
  try {
    const resp = await fetch(`${RQBIT_URL}/torrents/${id}/stats`);
    const stats = resp.ok ? ((await resp.json()) as any) : null;
    const total = Number(stats?.total_bytes || 0);
    const done = Number(stats?.progress_bytes || stats?.snapshot?.downloaded_and_checked_bytes || 0);
    const progressPct = total > 0 ? Math.min(100, Math.round((done / total) * 100)) : 0;
    res.json({
      id,
      status: job?.status || (stats?.finished ? 'done' : 'downloading'),
      progressPct,
      song: job?.song || null,
      error: job?.error || null,
    });
  } catch {
    res.json({
      id,
      status: job?.status || 'downloading',
      progressPct: 0,
      song: job?.song || null,
      error: job?.error || null,
    });
  }
});

// POST /api/torrents/download — send magnet/URL to rqbit (enforces 20MB limit)
router.post('/download', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { magnet, downloadUrl, sizeBytes, title } = req.body || {};
  const numericSize = Number(sizeBytes || 0);

  if (numericSize > MAX_SONG_BYTES) {
    res.status(400).json({
      error: `Skipped: "${title || 'track'}" is ${(numericSize / (1024 * 1024)).toFixed(1)} MB (over 20 MB limit).`,
    });
    return;
  }

  const target = String(magnet || downloadUrl || '').trim();
  if (!target) {
    res.status(400).json({ error: 'No magnet link or download URL provided' });
    return;
  }

  try {
    const resolved = await resolveTorrentTarget(target);
    const rqbitPromise = fetch(`${RQBIT_URL}/torrents?overwrite=true`, {
      method: 'POST',
      headers: { 'Content-Type': resolved.contentType },
      body: resolved.body,
    }).then(async (resp) => {
      const text = await resp.text();
      let parsed: any = text;
      try {
        parsed = JSON.parse(text);
      } catch {
        // keep raw text
      }
      return { ok: resp.ok, status: resp.status, parsed };
    });

    const outcome = await Promise.race([
      rqbitPromise,
      new Promise<{ timedOut: true }>((resolve) =>
        setTimeout(() => resolve({ timedOut: true }), 4000)
      ),
    ]);

    if ('timedOut' in outcome) {
      rqbitPromise
        .then((r) => {
          if (r.ok && typeof r.parsed?.id === 'number') {
            watchAndImportTorrent(r.parsed.id, title);
          }
        })
        .catch((err) => console.error('Background rqbit add error:', err));
      res.status(202).json({ ok: true, queued: true, torrentId: null });
      return;
    }

    if (!outcome.ok) {
      res.status(outcome.status).json({ error: 'rqbit failed to add torrent', details: outcome.parsed });
      return;
    }
    const torrentId = typeof outcome.parsed?.id === 'number' ? outcome.parsed.id : null;
    if (torrentId !== null) {
      watchAndImportTorrent(torrentId, title);
    }
    res.status(201).json({ ok: true, torrentId, torrent: outcome.parsed });
  } catch (err: any) {
    res.status(503).json({ error: err?.message || 'rqbit daemon is unreachable' });
  }
});

// GET /api/torrents/status — check rqbit health & list torrents
router.get('/status', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  try {
    const resp = await fetch(`${RQBIT_URL}/torrents`);
    if (!resp.ok) {
      res.status(502).json({ error: `rqbit returned ${resp.status}`, rqbit_online: false });
      return;
    }
    const data = await resp.json();
    res.json({ rqbit_online: true, rqbit_url: RQBIT_URL, torrents: data });
  } catch (err: any) {
    res.status(503).json({
      rqbit_online: false,
      error: err?.message || 'rqbit daemon is unreachable',
    });
  }
});

// POST /api/torrents/add — add magnet link or .torrent URL to rqbit
router.post('/add', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { magnet, url } = req.body || {};
  const target = String(magnet || url || '').trim();
  if (!target) {
    res.status(400).json({ error: 'Provide a magnet link or torrent URL' });
    return;
  }

  try {
    const resp = await fetch(`${RQBIT_URL}/torrents?overwrite=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain' },
      body: target,
    });
    const text = await resp.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // keep raw text
    }
    if (!resp.ok) {
      res.status(resp.status).json({ error: 'Failed to add torrent', details: parsed });
      return;
    }
    res.status(201).json({ ok: true, torrent: parsed });
  } catch (err: any) {
    res.status(503).json({ error: err?.message || 'rqbit daemon is unreachable' });
  }
});

// DELETE /api/torrents/:id — remove torrent from rqbit
router.delete('/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const deleteFiles = req.query.delete_files === 'true';
  try {
    const endpoint = `${RQBIT_URL}/torrents/${encodeURIComponent(String(req.params.id))}${deleteFiles ? '/delete' : '/forget'}`;
    const resp = await fetch(endpoint, { method: 'POST' });
    res.status(resp.ok ? 200 : resp.status).json({ ok: resp.ok });
  } catch (err: any) {
    res.status(503).json({ error: err?.message || 'rqbit daemon is unreachable' });
  }
});

// GET /api/torrents/files — list downloaded audio files ready to import
router.get('/files', requireAuth, requireAdmin, async (_req: AuthRequest, res: Response) => {
  const files = walkAudioFiles(TORRENTS_DIR).map((full) => {
    const stat = fs.statSync(full);
    return {
      relativePath: path.relative(TORRENTS_DIR, full),
      sizeBytes: stat.size,
      ext: path.extname(full).toLowerCase(),
    };
  });
  res.json({ files });
});

// POST /api/torrents/import — import & auto-compress (or copy if already compressed)
router.post('/import', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { relativePath, artistName, genre, targetBitrateKbps } = req.body || {};
  try {
    const targets = relativePath
      ? [path.resolve(TORRENTS_DIR, String(relativePath))]
      : walkAudioFiles(TORRENTS_DIR);

    const safeTargets = targets.filter((p) => p.startsWith(TORRENTS_DIR) && fs.existsSync(p));
    if (safeTargets.length === 0) {
      res.status(404).json({ error: 'No matching audio files found in torrents folder' });
      return;
    }

    const imported = [];
    for (const filePath of safeTargets) {
      const result = await processAndImportAudioFile(filePath, {
        artistName,
        genre,
        targetBitrateKbps: targetBitrateKbps ? Number(targetBitrateKbps) : 128,
      });
      imported.push(result);
    }

    res.status(201).json({ count: imported.length, imported });
  } catch (err: any) {
    console.error('Torrent import error:', err);
    res.status(500).json({ error: err?.message || 'Import failed' });
  }
});

export default router;
