import { Router, Response } from 'express';
import { pool } from '../db.js';
import { AuthRequest, optionalAuth, requireAuth } from '../middleware/auth.js';
import { ensureUserFavoritesPlaylist } from './auth.js';
import { SONG_SELECT } from './songs.js';

const router = Router();

function formatPlaylist(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    user_id: row.user_id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? null,
    cover_image_url: (row.cover_image_url as string | null) ?? null,
    visibility: row.visibility as string,
    is_public: row.visibility === 'public',
    is_system: Boolean(row.is_system),
    is_collaborative: Boolean(row.is_collaborative),
    created_at: row.created_at,
    updated_at: row.updated_at,
    song_count: Number(row.track_count ?? row.song_count ?? 0),
  };
}

// GET /api/playlists/public
router.get('/public', async (_req, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT p.*, COUNT(pt.id)::int AS track_count
       FROM public.playlists p
       LEFT JOIN public.playlist_tracks pt ON pt.playlist_id = p.id
       WHERE p.visibility = 'public' AND p.is_system = false
       GROUP BY p.id
       ORDER BY p.created_at DESC`
    );
    res.json({ playlists: rows.map(formatPlaylist) });
  } catch (err) {
    console.error('Fetch public playlists error:', err);
    res.status(500).json({ error: 'Failed to fetch public playlists' });
  }
});

// GET /api/playlists/me
router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await ensureUserFavoritesPlaylist(req.user!.id);
    const { rows } = await pool.query(
      `SELECT p.*, COUNT(pt.id)::int AS track_count
       FROM public.playlists p
       LEFT JOIN public.playlist_tracks pt ON pt.playlist_id = p.id
       WHERE p.user_id = $1
       GROUP BY p.id
       ORDER BY p.is_system DESC, p.created_at DESC`,
      [req.user!.id]
    );
    res.json({ playlists: rows.map(formatPlaylist) });
  } catch (err) {
    console.error('Fetch my playlists error:', err);
    res.status(500).json({ error: 'Failed to fetch playlists' });
  }
});

// ─── FAVORITES ENDPOINTS ─────────────────────────────────────────────────────

// GET /api/playlists/favorites/ids
router.get('/favorites/ids', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      'SELECT song_id FROM public.liked_songs WHERE user_id = $1',
      [req.user!.id]
    );
    res.json({ songIds: rows.map((r) => r.song_id) });
  } catch (err) {
    console.error('Fetch favorite ids error:', err);
    res.status(500).json({ error: 'Failed to fetch favorite songs' });
  }
});

// GET /api/playlists/favorites/songs
router.get('/favorites/songs', requireAuth, async (req: AuthRequest, res: Response) => {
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
    console.error('Fetch favorite songs error:', err);
    res.status(500).json({ error: 'Failed to fetch favorite songs' });
  }
});

// GET /api/playlists/favorites/playlist
router.get('/favorites/playlist', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const favId = await ensureUserFavoritesPlaylist(req.user!.id);
    const { rows } = await pool.query(
      `SELECT p.*, COUNT(pt.id)::int AS track_count
       FROM public.playlists p
       LEFT JOIN public.playlist_tracks pt ON pt.playlist_id = p.id
       WHERE p.id = $1
       GROUP BY p.id`,
      [favId]
    );
    res.json({ playlist: rows[0] ? formatPlaylist(rows[0]) : null });
  } catch (err) {
    console.error('Fetch favorites playlist error:', err);
    res.status(500).json({ error: 'Failed to fetch favorites playlist' });
  }
});

// POST /api/playlists/favorites/ensure
router.post('/favorites/ensure', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const favId = await ensureUserFavoritesPlaylist(req.user!.id);
    res.json({ playlistId: favId });
  } catch (err) {
    console.error('Ensure favorites playlist error:', err);
    res.status(500).json({ error: 'Failed to ensure favorites playlist' });
  }
});

// POST /api/playlists/favorites/toggle
router.post('/favorites/toggle', requireAuth, async (req: AuthRequest, res: Response) => {
  const { song_id } = req.body;
  const userId = req.user!.id;
  if (!song_id) {
    res.status(400).json({ error: 'song_id is required' });
    return;
  }

  try {
    const favPlaylistId = await ensureUserFavoritesPlaylist(userId);
    const check = await pool.query(
      'SELECT 1 FROM public.liked_songs WHERE user_id = $1 AND song_id = $2 LIMIT 1',
      [userId, song_id]
    );

    if ((check.rowCount ?? 0) > 0) {
      await pool.query('DELETE FROM public.liked_songs WHERE user_id = $1 AND song_id = $2', [
        userId,
        song_id,
      ]);
      await pool.query(
        'DELETE FROM public.playlist_tracks WHERE playlist_id = $1 AND song_id = $2',
        [favPlaylistId, song_id]
      );
      res.json({ favorited: false });
    } else {
      await pool.query(
        'INSERT INTO public.liked_songs (user_id, song_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [userId, song_id]
      );
      const posRes = await pool.query(
        'SELECT COALESCE(MAX(position), 0) + 1000.0 AS next_pos FROM public.playlist_tracks WHERE playlist_id = $1',
        [favPlaylistId]
      );
      await pool.query(
        `INSERT INTO public.playlist_tracks (playlist_id, song_id, added_by, position)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (playlist_id, song_id) DO NOTHING`,
        [favPlaylistId, song_id, userId, posRes.rows[0].next_pos]
      );
      res.json({ favorited: true });
    }
  } catch (err) {
    console.error('Toggle favorite error:', err);
    res.status(500).json({ error: 'Failed to toggle favorite' });
  }
});

// ─── STANDARD PLAYLIST ROUTES ────────────────────────────────────────────────

// GET /api/playlists/:id
router.get('/:id', optionalAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query('SELECT * FROM public.playlists WHERE id = $1', [
      req.params.id,
    ]);
    const playlist = rows[0];
    if (!playlist) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }

    if (playlist.visibility === 'private' && playlist.user_id !== req.user?.id) {
      res.status(403).json({ error: 'This playlist is private' });
      return;
    }

    const tracksRes = await pool.query(
      `${SONG_SELECT}
       INNER JOIN public.playlist_tracks pt ON pt.song_id = s.id
       WHERE pt.playlist_id = $1
       ORDER BY pt.position ASC`,
      [playlist.id]
    );

    const formatted = formatPlaylist({ ...playlist, track_count: tracksRes.rows.length });
    res.json({
      playlist: {
        ...formatted,
        songs: tracksRes.rows,
        tracks: tracksRes.rows,
      },
    });
  } catch (err) {
    console.error('Fetch playlist error:', err);
    res.status(500).json({ error: 'Failed to fetch playlist' });
  }
});

// POST /api/playlists
router.post('/', requireAuth, async (req: AuthRequest, res: Response) => {
  const { name, description, visibility, is_public, is_collaborative = false } = req.body;
  if (!name || !String(name).trim()) {
    res.status(400).json({ error: 'Playlist name is required' });
    return;
  }
  const resolvedVis =
    visibility || (typeof is_public === 'boolean' ? (is_public ? 'public' : 'private') : 'private');

  try {
    const { rows } = await pool.query(
      `INSERT INTO public.playlists (user_id, name, description, visibility, is_collaborative)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING *`,
      [
        req.user!.id,
        String(name).trim(),
        description ?? null,
        resolvedVis,
        Boolean(is_collaborative),
      ]
    );
    res.status(201).json({ playlist: formatPlaylist(rows[0]) });
  } catch (err) {
    console.error('Create playlist error:', err);
    res.status(500).json({ error: 'Failed to create playlist' });
  }
});

// PATCH /api/playlists/:id
router.patch('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const { name, description, visibility, is_public, is_collaborative, cover_image_url } = req.body;
  const resolvedVis =
    visibility ?? (typeof is_public === 'boolean' ? (is_public ? 'public' : 'private') : null);

  try {
    const existing = await pool.query(
      'SELECT is_system, name FROM public.playlists WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user!.id]
    );
    if (!existing.rows[0]) {
      res.status(404).json({ error: 'Playlist not found or unauthorized' });
      return;
    }
    if (existing.rows[0].is_system && name && name !== existing.rows[0].name) {
      res.status(400).json({ error: 'Cannot rename a system playlist' });
      return;
    }

    const { rows } = await pool.query(
      `UPDATE public.playlists
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           visibility = COALESCE($3, visibility),
           is_collaborative = COALESCE($4, is_collaborative),
           cover_image_url = COALESCE($5, cover_image_url)
       WHERE id = $6 AND user_id = $7
       RETURNING *`,
      [
        name ?? null,
        description ?? null,
        resolvedVis,
        typeof is_collaborative === 'boolean' ? is_collaborative : null,
        cover_image_url ?? null,
        req.params.id,
        req.user!.id,
      ]
    );
    res.json({ playlist: formatPlaylist(rows[0]) });
  } catch (err) {
    console.error('Update playlist error:', err);
    res.status(500).json({ error: 'Failed to update playlist' });
  }
});

// DELETE /api/playlists/:id
router.delete('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const check = await pool.query(
      'SELECT is_system FROM public.playlists WHERE id = $1 AND user_id = $2',
      [req.params.id, req.user!.id]
    );
    if (!check.rows[0]) {
      res.status(404).json({ error: 'Playlist not found or unauthorized' });
      return;
    }
    if (check.rows[0].is_system) {
      res.status(400).json({ error: 'Cannot delete a system playlist' });
      return;
    }

    await pool.query('DELETE FROM public.playlists WHERE id = $1 AND user_id = $2', [
      req.params.id,
      req.user!.id,
    ]);
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete playlist error:', err);
    res.status(500).json({ error: 'Failed to delete playlist' });
  }
});

// POST /api/playlists/:id/tracks
router.post('/:id/tracks', requireAuth, async (req: AuthRequest, res: Response) => {
  const { song_id } = req.body;
  if (!song_id) {
    res.status(400).json({ error: 'song_id is required' });
    return;
  }

  try {
    const plRes = await pool.query(
      'SELECT user_id, is_collaborative, is_system FROM public.playlists WHERE id = $1',
      [req.params.id]
    );
    const pl = plRes.rows[0];
    if (!pl) {
      res.status(404).json({ error: 'Playlist not found' });
      return;
    }
    if (pl.user_id !== req.user!.id && !pl.is_collaborative) {
      res.status(403).json({ error: 'Not allowed to modify this playlist' });
      return;
    }

    const posRes = await pool.query(
      'SELECT COALESCE(MAX(position), 0) + 1000.0 AS next_pos FROM public.playlist_tracks WHERE playlist_id = $1',
      [req.params.id]
    );

    const { rows } = await pool.query(
      `INSERT INTO public.playlist_tracks (playlist_id, song_id, added_by, position)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (playlist_id, song_id) DO NOTHING
       RETURNING *`,
      [req.params.id, song_id, req.user!.id, posRes.rows[0].next_pos]
    );

    if (pl.is_system) {
      await pool.query(
        'INSERT INTO public.liked_songs (user_id, song_id) VALUES ($1, $2) ON CONFLICT DO NOTHING',
        [req.user!.id, song_id]
      );
    }

    res.status(201).json({ track: rows[0] ?? null });
  } catch (err) {
    console.error('Add playlist track error:', err);
    res.status(500).json({ error: 'Failed to add track to playlist' });
  }
});

// DELETE /api/playlists/:id/tracks/:songId
router.delete('/:id/tracks/:songId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const plRes = await pool.query(
      'SELECT user_id, is_collaborative, is_system FROM public.playlists WHERE id = $1',
      [req.params.id]
    );
    const pl = plRes.rows[0];
    if (!pl || (pl.user_id !== req.user!.id && !pl.is_collaborative)) {
      res.status(403).json({ error: 'Not allowed to modify this playlist' });
      return;
    }

    await pool.query(
      'DELETE FROM public.playlist_tracks WHERE playlist_id = $1 AND song_id = $2',
      [req.params.id, req.params.songId]
    );

    if (pl.is_system) {
      await pool.query('DELETE FROM public.liked_songs WHERE user_id = $1 AND song_id = $2', [
        req.user!.id,
        req.params.songId,
      ]);
    }

    res.json({ deleted: true });
  } catch (err) {
    console.error('Remove playlist track error:', err);
    res.status(500).json({ error: 'Failed to remove track' });
  }
});

export default router;
