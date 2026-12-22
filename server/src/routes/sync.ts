import { Router, Response } from 'express';
import { pool } from '../db.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';

const router = Router();

const SYNC_SELECT = `
  SELECT ss.*,
    json_build_object(
      'id', h.id,
      'username', h.username,
      'display_name', h.display_name,
      'avatar_url', h.avatar_url,
      'bio', h.bio,
      'is_admin', (h.role = 'admin'),
      'created_at', h.created_at,
      'updated_at', h.updated_at
    ) AS host,
    json_build_object(
      'id', g.id,
      'username', g.username,
      'display_name', g.display_name,
      'avatar_url', g.avatar_url,
      'bio', g.bio,
      'is_admin', (g.role = 'admin'),
      'created_at', g.created_at,
      'updated_at', g.updated_at
    ) AS guest
  FROM public.sync_sessions ss
  INNER JOIN public.users h ON h.id = ss.host_id
  INNER JOIN public.users g ON g.id = ss.guest_id
`;

// GET /api/sync/sessions
router.get('/sessions', requireAuth, async (req: AuthRequest, res: Response) => {
  const me = req.user!.id;
  try {
    const [pendingRes, sentRes, activeRes] = await Promise.all([
      pool.query(
        `${SYNC_SELECT} WHERE ss.guest_id = $1 AND ss.status = 'pending' ORDER BY ss.created_at DESC`,
        [me]
      ),
      pool.query(
        `${SYNC_SELECT} WHERE ss.host_id = $1 AND ss.status = 'pending' ORDER BY ss.created_at DESC`,
        [me]
      ),
      pool.query(
        `${SYNC_SELECT} WHERE (ss.host_id = $1 OR ss.guest_id = $1) AND ss.status = 'active' ORDER BY ss.updated_at DESC LIMIT 1`,
        [me]
      ),
    ]);

    res.json({
      pending: pendingRes.rows,
      sent: sentRes.rows,
      active: activeRes.rows[0] ?? null,
    });
  } catch (err) {
    console.error('Fetch sync sessions error:', err);
    res.status(500).json({ error: 'Failed to fetch sync sessions' });
  }
});

// POST /api/sync/sessions
router.post('/sessions', requireAuth, async (req: AuthRequest, res: Response) => {
  const me = req.user!.id;
  const hostId = req.body.host_id || me;
  const guestId = req.body.guest_id;

  if (!guestId || hostId === guestId) {
    res.status(400).json({ error: 'Valid friend id is required' });
    return;
  }

  try {
    const existing = await pool.query(
      `SELECT id FROM public.sync_sessions
       WHERE ((host_id = $1 AND guest_id = $2) OR (host_id = $2 AND guest_id = $1))
         AND status IN ('pending', 'active')
       ORDER BY updated_at DESC LIMIT 1`,
      [hostId, guestId]
    );

    if (existing.rows[0]) {
      const full = await pool.query(`${SYNC_SELECT} WHERE ss.id = $1`, [existing.rows[0].id]);
      res.json({ session: full.rows[0] });
      return;
    }

    const ins = await pool.query(
      `INSERT INTO public.sync_sessions (host_id, guest_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [hostId, guestId]
    );
    const full = await pool.query(`${SYNC_SELECT} WHERE ss.id = $1`, [ins.rows[0].id]);
    res.status(201).json({ session: full.rows[0] });
  } catch (err) {
    console.error('Create sync session error:', err);
    res.status(500).json({ error: 'Failed to create sync session' });
  }
});

// PATCH /api/sync/sessions/:id
router.patch('/sessions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const { status } = req.body;
  if (!['active', 'declined', 'ended'].includes(status)) {
    res.status(400).json({ error: 'Invalid status' });
    return;
  }
  try {
    const upd = await pool.query(
      `UPDATE public.sync_sessions
       SET status = $1
       WHERE id = $2 AND (host_id = $3 OR guest_id = $3)
       RETURNING id`,
      [status, req.params.id, req.user!.id]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ error: 'Sync session not found' });
      return;
    }
    const full = await pool.query(`${SYNC_SELECT} WHERE ss.id = $1`, [upd.rows[0].id]);
    res.json({ session: full.rows[0] });
  } catch (err) {
    console.error('Update sync session error:', err);
    res.status(500).json({ error: 'Failed to update sync session' });
  }
});

// DELETE /api/sync/sessions/:id
router.delete('/sessions/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await pool.query(
      `DELETE FROM public.sync_sessions
       WHERE id = $1 AND (host_id = $2 OR guest_id = $2)`,
      [req.params.id, req.user!.id]
    );
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete sync session error:', err);
    res.status(500).json({ error: 'Failed to cancel sync session' });
  }
});

// POST /api/sync/sessions/:id/state
router.post('/sessions/:id/state', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await pool.query(
      `UPDATE public.sync_sessions
       SET sync_state = $1
       WHERE id = $2 AND (host_id = $3 OR guest_id = $3) AND status = 'active'`,
      [JSON.stringify(req.body), req.params.id, req.user!.id]
    );
    res.json({ ok: true });
  } catch (err) {
    console.error('Broadcast sync state error:', err);
    res.status(500).json({ error: 'Failed to update sync state' });
  }
});

// GET /api/sync/sessions/:id/state
router.get('/sessions/:id/state', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT status, sync_state FROM public.sync_sessions
       WHERE id = $1 AND (host_id = $2 OR guest_id = $2) LIMIT 1`,
      [req.params.id, req.user!.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    console.error('Fetch sync state error:', err);
    res.status(500).json({ error: 'Failed to fetch sync state' });
  }
});

export default router;
