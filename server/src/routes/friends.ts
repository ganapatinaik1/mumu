import { Router, Response } from 'express';
import { pool } from '../db.js';
import { AuthRequest, requireAuth } from '../middleware/auth.js';

const router = Router();

const FRIENDSHIP_SELECT = `
  SELECT f.*,
    json_build_object(
      'id', req.id,
      'username', req.username,
      'display_name', req.display_name,
      'avatar_url', req.avatar_url,
      'bio', req.bio,
      'is_admin', (req.role = 'admin'),
      'created_at', req.created_at,
      'updated_at', req.updated_at
    ) AS requester,
    json_build_object(
      'id', addr.id,
      'username', addr.username,
      'display_name', addr.display_name,
      'avatar_url', addr.avatar_url,
      'bio', addr.bio,
      'is_admin', (addr.role = 'admin'),
      'created_at', addr.created_at,
      'updated_at', addr.updated_at
    ) AS addressee
  FROM public.friendships f
  INNER JOIN public.users req ON req.id = f.requester_id
  INNER JOIN public.users addr ON addr.id = f.addressee_id
`;

// GET /api/friends?userId=...
router.get('/', requireAuth, async (req: AuthRequest, res: Response) => {
  const me = req.user!.id;
  if (req.query.userId !== undefined && req.query.userId !== me) {
    return void res.status(403).json({ error: 'Friend lists are private' });
  }
  try {
    const { rows } = await pool.query(
      `${FRIENDSHIP_SELECT}
       WHERE (f.requester_id = $1 OR f.addressee_id = $1)
       ORDER BY f.created_at DESC`,
      [me]
    );
    res.json({ friendships: rows });
  } catch (err) {
    console.error('Fetch friendships error:', err);
    res.status(500).json({ error: 'Failed to fetch friendships' });
  }
});

// GET /api/friends/between/:otherUserId
router.get('/between/:otherUserId', requireAuth, async (req: AuthRequest, res: Response) => {
  const me = req.user!.id;
  const other = req.params.otherUserId;
  try {
    const { rows } = await pool.query(
      `${FRIENDSHIP_SELECT}
       WHERE (f.requester_id = $1 AND f.addressee_id = $2)
          OR (f.requester_id = $2 AND f.addressee_id = $1)
       LIMIT 1`,
      [me, other]
    );
    res.json({ friendship: rows[0] ?? null });
  } catch (err) {
    console.error('Fetch friendship between error:', err);
    res.status(500).json({ error: 'Failed to check friendship' });
  }
});

// POST /api/friends/request
router.post('/request', requireAuth, async (req: AuthRequest, res: Response) => {
  const requesterId = req.user!.id;
  const { addressee_id } = req.body;

  if (!addressee_id || addressee_id === requesterId) {
    res.status(400).json({ error: 'Valid addressee_id is required' });
    return;
  }

  try {
    const existing = await pool.query(
      `SELECT id FROM public.friendships
       WHERE (requester_id = $1 AND addressee_id = $2)
          OR (requester_id = $2 AND addressee_id = $1)
       LIMIT 1`,
      [requesterId, addressee_id]
    );
    if (existing.rows[0]) {
      const full = await pool.query(`${FRIENDSHIP_SELECT} WHERE f.id = $1`, [existing.rows[0].id]);
      res.json({ friendship: full.rows[0] });
      return;
    }

    const ins = await pool.query(
      `INSERT INTO public.friendships (requester_id, addressee_id, status)
       VALUES ($1, $2, 'pending')
       RETURNING id`,
      [requesterId, addressee_id]
    );
    const full = await pool.query(`${FRIENDSHIP_SELECT} WHERE f.id = $1`, [ins.rows[0].id]);
    res.status(201).json({ friendship: full.rows[0] });
  } catch (err) {
    console.error('Send friend request error:', err);
    res.status(500).json({ error: 'Failed to send friend request' });
  }
});

// PATCH /api/friends/:id
router.patch('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  const { status } = req.body;
  if (status !== 'accepted' && status !== 'rejected') {
    res.status(400).json({ error: 'status must be accepted or rejected' });
    return;
  }

  try {
    const upd = await pool.query(
      `UPDATE public.friendships
       SET status = $1
       WHERE id = $2 AND addressee_id = $3 AND (status = 'pending' OR status = $1)
       RETURNING id`,
      [status, req.params.id, req.user!.id]
    );
    if (!upd.rows[0]) {
      res.status(404).json({ error: 'Friendship not found' });
      return;
    }
    const full = await pool.query(`${FRIENDSHIP_SELECT} WHERE f.id = $1`, [upd.rows[0].id]);
    res.json({ friendship: full.rows[0] });
  } catch (err) {
    console.error('Respond friend request error:', err);
    res.status(500).json({ error: 'Failed to update friend request' });
  }
});

// DELETE /api/friends/:id
router.delete('/:id', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    await pool.query(
      `WITH removed AS (
         DELETE FROM public.friendships
         WHERE id = $1 AND (requester_id = $2 OR addressee_id = $2)
         RETURNING requester_id, addressee_id
       )
       UPDATE public.sync_sessions s SET status='ended', sync_state=NULL
       FROM removed r WHERE s.status IN ('pending','active')
         AND ((s.host_id=r.requester_id AND s.guest_id=r.addressee_id)
           OR (s.host_id=r.addressee_id AND s.guest_id=r.requester_id))`,
      [req.params.id, req.user!.id]
    );
    res.json({ deleted: true });
  } catch (err) {
    console.error('Delete friendship error:', err);
    res.status(500).json({ error: 'Failed to remove friendship' });
  }
});

export default router;
