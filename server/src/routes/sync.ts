import { publishFriendState } from "../friendLive.js";
import { Router, Response } from 'express';
import { transition } from '../room.js';
import { pool } from '../db.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';

const router = Router();

// Lock both accounts in stable order so reciprocal invitations and concurrent
// accepts cannot create two active rooms for the same listener.
async function withMembers<T>(ids: string[], run: (db: import('pg').PoolClient) => Promise<T>) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT id FROM public.users WHERE id IN ($1,$2) ORDER BY id FOR UPDATE', ids);
    const value = await run(db);
    await db.query('COMMIT');
    return value;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally { db.release(); }
}

const SYNC_SELECT = `
  SELECT ss.id, ss.host_id, ss.guest_id, ss.status, ss.created_at, ss.updated_at,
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
  const hostId = me;
  const guestId = req.body.guest_id;

  if (!guestId || hostId === guestId) {
    res.status(400).json({ error: 'Valid friend id is required' });
    return;
  }

  try {
    const result = await withMembers([hostId, guestId], async db => {
      const pair = [hostId, guestId];
      const friendship = await db.query(
        `SELECT id FROM public.friendships WHERE status='accepted' AND
         ((requester_id=$1 AND addressee_id=$2) OR (requester_id=$2 AND addressee_id=$1)) FOR SHARE`, pair);
      if (!friendship.rowCount) return null;
      const existing = await db.query(
        `SELECT id FROM public.sync_sessions
         WHERE ((host_id=$1 AND guest_id=$2) OR (host_id=$2 AND guest_id=$1))
         AND status IN ('pending','active') ORDER BY updated_at DESC LIMIT 1`, pair);
      const row = existing.rows[0] ?? (await db.query(
        `INSERT INTO public.sync_sessions (host_id,guest_id,status)
         VALUES ($1,$2,'pending') RETURNING id`, pair)).rows[0];
      return (await db.query(`${SYNC_SELECT} WHERE ss.id=$1`, [row.id])).rows[0];
    });
    if (!result) return void res.status(403).json({ error: 'An accepted friend is required' });
    res.json({ session: result });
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
    const pair = (await pool.query(
      'SELECT host_id,guest_id FROM public.sync_sessions WHERE id=$1 AND $2 IN (host_id,guest_id)',
      [req.params.id, req.user!.id])).rows[0];
    if (!pair) return void res.status(404).json({ error: 'Session missing' });
    const upd = await withMembers([pair.host_id, pair.guest_id], db => db.query(
      `UPDATE public.sync_sessions SET status=$1
       WHERE id=$2 AND (
         ($1 IN ('active','declined') AND guest_id=$3 AND status='pending'
          AND ($1='declined' OR EXISTS (SELECT 1 FROM public.friendships f
            WHERE f.status='accepted' AND ((f.requester_id=$4 AND f.addressee_id=$5)
             OR (f.requester_id=$5 AND f.addressee_id=$4))))
          AND ($1='declined' OR NOT EXISTS (
            SELECT 1 FROM public.sync_sessions other WHERE other.status='active'
            AND (other.host_id IN ($4,$5) OR other.guest_id IN ($4,$5)))))
         OR ($1='ended' AND $3 IN (host_id,guest_id) AND status='active'))
       RETURNING id`,
      [status, req.params.id, req.user!.id, pair.host_id, pair.guest_id]));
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
       WHERE id = $1 AND host_id = $2 AND status = 'pending'`,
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
    const member = req.user!.id;
    const id = req.params.id;
    const { rows } = await pool.query(
      `SELECT host_id, guest_id, sync_state FROM public.sync_sessions
       WHERE id=$1 AND $2 IN (host_id,guest_id) AND status='active'`, [id, member]);
    if (!rows.length) return void res.status(404).json({ error: 'Inactive session' });
    const result = transition(rows[0], member, req.body, Date.now());
    if (result.status !== 200) return void res.status(result.status).json({ error: 'Refresh session state' });
    if (result.write) {
      // Compare the full prior JSON so even a concurrent legacy update cannot race a handoff.
      const saved = await pool.query(
        `UPDATE public.sync_sessions SET sync_state=$1,
           host_id=CASE WHEN $2 THEN guest_id ELSE host_id END,
           guest_id=CASE WHEN $2 THEN host_id ELSE guest_id END
         WHERE id=$3 AND status='active' AND sync_state IS NOT DISTINCT FROM $4::jsonb
         AND host_id=$5 AND guest_id=$6 RETURNING id`,
        [result.state, !!result.swap, id, rows[0].sync_state, rows[0].host_id, rows[0].guest_id]);
      if (!saved.rowCount) return void res.status(409).json({ error: 'Refresh session state' });
      publishFriendState(String(id),result.state);
    }
    res.json({ ok: true, revision: result.state.revision, serverTime: Date.now() });
  } catch (err) {
    console.error('Broadcast sync state error:', err);
    res.status(500).json({ error: 'Failed to update sync state' });
  }
});

// GET /api/sync/sessions/:id/state
router.get('/sessions/:id/state', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT status, host_id, guest_id, sync_state FROM public.sync_sessions
       WHERE id = $1 AND (host_id = $2 OR guest_id = $2) LIMIT 1`,
      [req.params.id, req.user!.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'Session not found' });
      return;
    }
    const row = rows[0];
    if (String(row.sync_state?.revision) === req.query.since) delete row.sync_state;
    res.json({ ...row, serverTime: Date.now() });
  } catch (err) {
    console.error('Fetch sync state error:', err);
    res.status(500).json({ error: 'Failed to fetch sync state' });
  }
});

export default router;
