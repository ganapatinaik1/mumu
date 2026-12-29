import { Router, Response } from 'express';
import { pool } from '../db.js';
import { AuthRequest, requireAdmin, requireAuth } from '../middleware/auth.js';
import { PUBLIC_USER_COLS, formatUser } from './auth.js';
import { SONG_SELECT } from './songs.js';

const router = Router();

// ─── ARTISTS ─────────────────────────────────────────────────────────────────

// GET /api/catalog/artists
router.get('/artists', async (_req, res: Response) => {
  try {
    const { rows } = await pool.query('SELECT * FROM public.artists ORDER BY name ASC');
    res.json({ artists: rows });
  } catch (err) {
    console.error('Fetch artists error:', err);
    res.status(500).json({ error: 'Failed to fetch artists' });
  }
});

// POST /api/catalog/artists (Admin)
router.post('/artists', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { name, bio, image_url, is_verified = false } = req.body;
  if (!name) {
    res.status(400).json({ error: 'Artist name is required' });
    return;
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO public.artists (name, bio, image_url, is_verified)
       VALUES ($1, $2, $3, $4)
       RETURNING *`,
      [String(name).trim(), bio ?? null, image_url ?? null, Boolean(is_verified)]
    );
    res.status(201).json({ artist: rows[0] });
  } catch (err) {
    console.error('Create artist error:', err);
    res.status(500).json({ error: 'Failed to create artist' });
  }
});

// PATCH /api/catalog/artists/:id (Admin)
router.patch('/artists/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { name, bio, image_url } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE public.artists
       SET name = COALESCE($1, name),
           bio = COALESCE($2, bio),
           image_url = COALESCE($3, image_url)
       WHERE id = $4
       RETURNING *`,
      [name ?? null, bio ?? null, image_url ?? null, req.params.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'Artist not found' });
      return;
    }
    res.json({ artist: rows[0] });
  } catch (err) {
    console.error('Update artist error:', err);
    res.status(500).json({ error: 'Failed to update artist' });
  }
});

// DELETE /api/catalog/artists/:id (Admin)
router.delete(
  '/artists/:id',
  requireAuth,
  requireAdmin,
  async (req: AuthRequest, res: Response) => {
    try {
      await pool.query('DELETE FROM public.artists WHERE id = $1', [req.params.id]);
      res.json({ deleted: true });
    } catch (err) {
      console.error('Delete artist error:', err);
      res.status(500).json({ error: 'Failed to delete artist' });
    }
  }
);

// ─── ALBUMS ──────────────────────────────────────────────────────────────────

const ALBUM_SELECT = `
  SELECT al.*,
    CASE WHEN a.id IS NOT NULL THEN json_build_object(
      'id', a.id, 'name', a.name, 'bio', a.bio, 'image_url', a.image_url
    ) ELSE NULL END AS artist
  FROM public.albums al
  LEFT JOIN public.artists a ON al.artist_id = a.id
`;

// GET /api/catalog/albums
router.get('/albums', async (_req, res: Response) => {
  try {
    const { rows } = await pool.query(`${ALBUM_SELECT} ORDER BY al.title ASC`);
    res.json({ albums: rows });
  } catch (err) {
    console.error('Fetch albums error:', err);
    res.status(500).json({ error: 'Failed to fetch albums' });
  }
});

// POST /api/catalog/albums (Admin)
router.post('/albums', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { title, artist_id, cover_image_url, release_year } = req.body;
  if (!title) {
    res.status(400).json({ error: 'Album title is required' });
    return;
  }
  try {
    const ins = await pool.query(
      `INSERT INTO public.albums (title, artist_id, cover_image_url, release_year)
       VALUES ($1, $2, $3, $4)
       RETURNING id`,
      [
        String(title).trim(),
        artist_id || null,
        cover_image_url || null,
        release_year ? Number(release_year) : null,
      ]
    );
    const full = await pool.query(`${ALBUM_SELECT} WHERE al.id = $1`, [ins.rows[0].id]);
    res.status(201).json({ album: full.rows[0] });
  } catch (err) {
    console.error('Create album error:', err);
    res.status(500).json({ error: 'Failed to create album' });
  }
});

// PATCH /api/catalog/albums/:id (Admin)
router.patch('/albums/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  const { title, artist_id, cover_image_url, release_year } = req.body;
  try {
    const upd = await pool.query(
      `UPDATE public.albums
       SET title = COALESCE($1, title),
           artist_id = COALESCE($2, artist_id),
           cover_image_url = COALESCE($3, cover_image_url),
           release_year = COALESCE($4, release_year)
       WHERE id = $5
       RETURNING id`,
      [
        title ?? null,
        artist_id ?? null,
        cover_image_url ?? null,
        release_year ? Number(release_year) : null,
        req.params.id,
      ]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ error: 'Album not found' });
      return;
    }
    const full = await pool.query(`${ALBUM_SELECT} WHERE al.id = $1`, [req.params.id]);
    res.json({ album: full.rows[0] });
  } catch (err) {
    console.error('Update album error:', err);
    res.status(500).json({ error: 'Failed to update album' });
  }
});

// DELETE /api/catalog/albums/:id (Admin)
router.delete('/albums/:id', requireAuth, requireAdmin, async (req: AuthRequest, res: Response) => {
  try {
    await pool.query('DELETE FROM public.albums WHERE id = $1', [req.params.id]);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete album error:', err);
    res.status(500).json({ error: 'Failed to delete album' });
  }
});

// GET /api/catalog/history/me
router.get('/home', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `WITH plays AS (
         SELECT song_id, count(*) AS listens, max(played_at) AS last_play
         FROM public.listening_history WHERE user_id=$1 GROUP BY song_id
       ), ranked AS (
         SELECT s.*, json_build_object('id',a.id,'name',a.name) AS artist,
           row_number() OVER (ORDER BY
             (l.song_id IS NOT NULL)::int * 3 + ln(1 + coalesce(p.listens,0))
             + random() * 2 DESC) AS pick,
           row_number() OVER (ORDER BY s.created_at DESC) AS fresh,
           row_number() OVER (ORDER BY p.listens DESC NULLS LAST, p.last_play DESC) AS repeats,
           p.listens, p.last_play, l.liked_at
         FROM public.songs s LEFT JOIN plays p ON p.song_id=s.id
         LEFT JOIN public.liked_songs l ON l.song_id=s.id AND l.user_id=$1
         LEFT JOIN public.artists a ON a.id=s.artist_id
       )
       SELECT * FROM ranked WHERE pick<=6 OR fresh<=12 OR repeats<=12
         OR (liked_at IS NOT NULL AND coalesce(last_play,liked_at)<now()-interval '14 days')`,
      [req.user!.id]);
    const top = (field: string, n: number) =>
      rows.filter(r => r[field] <= n).sort((a,b) => a[field]-b[field]);
    res.json({
      picks: top('pick',6), fresh: top('fresh',12),
      repeat: top('repeats',12).filter(r => r.listens > 1),
      forgotten: rows.filter(r => r.liked_at &&
        Date.now()-new Date(r.last_play || r.liked_at).getTime() > 14*86400000).slice(0,12)
    });
  } catch {
    res.status(500).json({error: 'Could not load home'});
  }
});

router.get('/history/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM (SELECT DISTINCT ON (s.id) s.*, lh.played_at,
         CASE WHEN a.id IS NOT NULL THEN json_build_object('id', a.id, 'name', a.name) ELSE NULL END AS artist
       FROM public.listening_history lh
       INNER JOIN public.songs s ON s.id = lh.song_id
       LEFT JOIN public.artists a ON a.id = s.artist_id
       WHERE lh.user_id = $1
       ORDER BY s.id, lh.played_at DESC) recent ORDER BY played_at DESC
       LIMIT 30`,
      [req.user!.id]
    );
    res.json({ history: rows });
  } catch (err) {
    console.error('Fetch history error:', err);
    res.status(500).json({ error: 'Failed to fetch listening history' });
  }
});

// GET /api/catalog/search?q=...
router.get('/search', async (req, res: Response) => {
  const q = String(req.query.q || '').trim();
  if (!q) {
    res.json({ songs: [], artists: [], albums: [], playlists: [], users: [] });
    return;
  }

  const pattern = `%${q}%`;
  try {
    const [songsRes, artistsRes, albumsRes, playlistsRes, usersRes] = await Promise.all([
      pool.query(
        `${SONG_SELECT}
         WHERE s.title ILIKE $1 OR a.name ILIKE $1
         ORDER BY s.play_count DESC LIMIT 20`,
        [pattern]
      ),
      pool.query('SELECT * FROM public.artists WHERE name ILIKE $1 LIMIT 15', [pattern]),
      pool.query(`${ALBUM_SELECT} WHERE al.title ILIKE $1 LIMIT 15`, [pattern]),
      pool.query(
        `SELECT id, user_id, name, description, cover_image_url, visibility
         FROM public.playlists
         WHERE visibility = 'public' AND is_system = false AND name ILIKE $1 LIMIT 15`,
        [pattern]
      ),
      pool.query(
        `SELECT ${PUBLIC_USER_COLS}
         FROM public.users
         WHERE username ILIKE $1 OR display_name ILIKE $1 LIMIT 15`,
        [pattern]
      ),
    ]);

    res.json({
      songs: songsRes.rows,
      artists: artistsRes.rows,
      albums: albumsRes.rows,
      playlists: playlistsRes.rows,
      users: usersRes.rows.map(formatUser),
    });
  } catch (err) {
    console.error('Search error:', err);
    res.status(500).json({ error: 'Search failed' });
  }
});

export default router;
