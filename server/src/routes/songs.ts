import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { pool } from '../db.js';
import { AuthRequest, optionalAuth, requireAdmin, requireAuth } from '../middleware/auth.js';

const router = Router();
const getStorageDir = () => process.env.STORAGE_DIR || path.resolve('./storage');
const getPublicBaseUrl = () =>
  (process.env.PUBLIC_BASE_URL || 'https://mumu.undo.it').replace(/\/$/, '');

const storage = multer.diskStorage({
  destination: (_req, file, cb) => {
    const folder = file.fieldname === 'cover' ? 'cover-art' : 'audio-files';
    const dest = path.join(getStorageDir(), folder);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || (file.fieldname === 'cover' ? '.jpg' : '.mp3');
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 },
});

export const SONG_SELECT = `
  SELECT s.*,
    s.play_count::int AS play_count,
    CASE WHEN a.id IS NOT NULL THEN json_build_object(
      'id', a.id, 'name', a.name, 'bio', a.bio, 'image_url', a.image_url,
      'is_verified', a.is_verified, 'created_at', a.created_at, 'updated_at', a.updated_at
    ) ELSE NULL END AS artist,
    CASE WHEN al.id IS NOT NULL THEN json_build_object(
      'id', al.id, 'title', al.title, 'artist_id', al.artist_id,
      'cover_image_url', al.cover_image_url, 'release_year', al.release_year,
      'created_at', al.created_at, 'updated_at', al.updated_at,
      'artist', CASE WHEN ala.id IS NOT NULL THEN json_build_object(
        'id', ala.id, 'name', ala.name, 'bio', ala.bio, 'image_url', ala.image_url
      ) ELSE NULL END
    ) ELSE NULL END AS album
  FROM public.songs s
  LEFT JOIN public.artists a ON s.artist_id = a.id
  LEFT JOIN public.albums al ON s.album_id = al.id
  LEFT JOIN public.artists ala ON al.artist_id = ala.id
`;

// GET /api/songs
router.get('/', async (req, res: Response) => {
  const { genre, limit = '200', offset = '0' } = req.query;
  try {
    const params: unknown[] = [];
    let where = '';
    if (genre && typeof genre === 'string') {
      params.push(genre);
      where = `WHERE s.genre = $${params.length}`;
    }
    params.push(Math.min(Number(limit) || 200, 500));
    params.push(Math.max(Number(offset) || 0, 0));

    const { rows } = await pool.query(
      `${SONG_SELECT} ${where} ORDER BY s.created_at DESC LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params
    );
    res.json({ songs: rows });
  } catch (err) {
    console.error('Fetch songs error:', err);
    res.status(500).json({ error: 'Failed to fetch songs' });
  }
});

// GET /api/songs/liked/me
router.get('/liked/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `${SONG_SELECT}
       INNER JOIN public.liked_songs ls ON ls.song_id = s.id
       WHERE ls.user_id = $1
       ORDER BY ls.liked_at DESC`,
      [req.user!.id]
    );
    res.json({ songs: rows });
  } catch (err) {
    console.error('Fetch liked songs error:', err);
    res.status(500).json({ error: 'Failed to fetch liked songs' });
  }
});

// POST /api/songs/json (Admin create song after uploading compressed audio / cover)
router.post('/json', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const {
    title,
    audio_url,
    compressed_audio_url,
    artist_id,
    album_id,
    duration,
    genre,
    release_year,
    cover_image_url,
    lyrics,
    synced_lyrics,
  } = req.body;

  if (!title || !audio_url) {
    res.status(400).json({ error: 'title and audio_url are required' });
    return;
  }

  try {
    const ins = await pool.query(
      `INSERT INTO public.songs (
         title, artist_id, album_id, duration, genre, release_year,
         audio_url, compressed_audio_url, cover_image_url, lyrics, synced_lyrics
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
       RETURNING id`,
      [
        String(title).trim(),
        artist_id || null,
        album_id || null,
        duration !== undefined && duration !== null ? Number(duration) : null,
        genre || null,
        release_year ? Number(release_year) : null,
        String(audio_url),
        compressed_audio_url || null,
        cover_image_url || null,
        lyrics || null,
        synced_lyrics || null,
      ]
    );
    const full = await pool.query(`${SONG_SELECT} WHERE s.id = $1`, [ins.rows[0].id]);
    res.status(201).json({ song: full.rows[0] });
  } catch (err) {
    console.error('Create song json error:', err);
    res.status(500).json({ error: 'Failed to create song' });
  }
});

// GET /api/songs/:id
router.get('/:id', async (req, res: Response) => {
  try {
    const { rows } = await pool.query(`${SONG_SELECT} WHERE s.id = $1`, [req.params.id]);
    if (!rows[0]) {
      res.status(404).json({ error: 'Song not found' });
      return;
    }
    res.json({ song: rows[0] });
  } catch (err) {
    console.error('Fetch song error:', err);
    res.status(500).json({ error: 'Failed to fetch song' });
  }
});

// POST /api/songs (Admin multipart upload)
router.post(
  '/',
  requireAuth,
  requireAdmin,
  upload.fields([
    { name: 'audio', maxCount: 1 },
    { name: 'cover', maxCount: 1 },
  ]),
  async (req: AuthRequest, res: Response) => {
    const files = req.files as Record<string, Express.Multer.File[]> | undefined;
    const audioFile = files?.audio?.[0];
    const coverFile = files?.cover?.[0];

    if (!audioFile) {
      res.status(400).json({ error: 'Audio file is required' });
      return;
    }

    const { title, artist_id, artist_name, album_id, duration, genre, release_year, lyrics } = req.body;
    if (!title) {
      res.status(400).json({ error: 'Song title is required' });
      return;
    }

    try {
      let resolvedArtistId = artist_id || null;
      if (!resolvedArtistId && artist_name) {
        const cleanName = String(artist_name).trim();
        const existing = await pool.query(
          'SELECT id FROM public.artists WHERE LOWER(name) = LOWER($1) LIMIT 1',
          [cleanName]
        );
        if (existing.rows[0]) {
          resolvedArtistId = existing.rows[0].id;
        } else {
          const created = await pool.query(
            'INSERT INTO public.artists (name) VALUES ($1) RETURNING id',
            [cleanName]
          );
          resolvedArtistId = created.rows[0].id;
        }
      }

      const base = getPublicBaseUrl();
      const audioUrl = `${base}/storage/audio-files/${audioFile.filename}`;
      const coverUrl = coverFile ? `${base}/storage/cover-art/${coverFile.filename}` : null;

      const ins = await pool.query(
        `INSERT INTO public.songs (
          title, artist_id, album_id, duration, genre, release_year,
          audio_url, cover_image_url, file_size_bytes, audio_format, lyrics
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
        RETURNING id`,
        [
          String(title).trim(),
          resolvedArtistId,
          album_id || null,
          duration !== undefined && duration !== '' ? Number(duration) : null,
          genre || null,
          release_year ? Number(release_year) : null,
          audioUrl,
          coverUrl,
          audioFile.size,
          path.extname(audioFile.filename).replace('.', '') || 'mp3',
          lyrics || null,
        ]
      );

      const full = await pool.query(`${SONG_SELECT} WHERE s.id = $1`, [ins.rows[0].id]);
      res.status(201).json({ song: full.rows[0] });
    } catch (err) {
      console.error('Upload song error:', err);
      res.status(500).json({ error: 'Failed to save song' });
    }
  }
);

// PATCH /api/songs/:id (Admin edit)
router.patch('/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const allowedFields = [
    'title',
    'artist_id',
    'album_id',
    'duration',
    'genre',
    'release_year',
    'cover_image_url',
    'audio_url',
    'compressed_audio_url',
    'lyrics',
    'synced_lyrics',
  ] as const;

  const sets: string[] = [];
  const values: unknown[] = [];

  for (const key of allowedFields) {
    if (Object.prototype.hasOwnProperty.call(req.body, key)) {
      let val = req.body[key];
      if (val === '') val = null;
      if ((key === 'duration' || key === 'release_year') && val !== null && val !== undefined) {
        val = Number(val);
      }
      values.push(val);
      sets.push(`${key} = $${values.length}`);
    }
  }

  if (sets.length === 0) {
    const full = await pool.query(`${SONG_SELECT} WHERE s.id = $1`, [req.params.id]);
    res.json({ song: full.rows[0] });
    return;
  }

  try {
    values.push(req.params.id);
    const upd = await pool.query(
      `UPDATE public.songs SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING id`,
      values
    );
    if (!upd.rows[0]) {
      res.status(404).json({ error: 'Song not found' });
      return;
    }
    const full = await pool.query(`${SONG_SELECT} WHERE s.id = $1`, [req.params.id]);
    res.json({ song: full.rows[0] });
  } catch (err) {
    console.error('Update song error:', err);
    res.status(500).json({ error: 'Failed to update song' });
  }
});

// DELETE /api/songs/:id (Admin delete)
router.delete('/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      'DELETE FROM public.songs WHERE id = $1 RETURNING audio_url, compressed_audio_url, cover_image_url',
      [req.params.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'Song not found' });
      return;
    }

    for (const url of [rows[0].audio_url, rows[0].compressed_audio_url, rows[0].cover_image_url]) {
      if (url && typeof url === 'string' && url.includes('/storage/')) {
        const rel = url.split('/storage/')[1];
        if (rel && !rel.includes('..')) {
          const filePath = path.join(getStorageDir(), rel);
          fs.unlink(filePath, () => {});
        }
      }
    }

    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete song error:', err);
    res.status(500).json({ error: 'Failed to delete song' });
  }
});

// POST /api/songs/:id/play
router.post('/:id/play', optionalAuth, async (req: AuthRequest, res: Response) => {
  const { listened_seconds = 0, completed = false } = req.body || {};
  try {
    await pool.query('UPDATE public.songs SET play_count = play_count + 1 WHERE id = $1', [
      req.params.id,
    ]);
    if (req.user) {
      await pool.query(
        `INSERT INTO public.listening_history (user_id, song_id, listened_seconds, completed)
         VALUES ($1, $2, $3, $4)`,
        [req.user.id, req.params.id, Number(listened_seconds) || 0, Boolean(completed)]
      );
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Play log error:', err);
    res.status(500).json({ error: 'Failed to log play' });
  }
});

export default router;
