import { requireAuth, type AuthRequest } from '../middleware/auth.js';
import { Router, Response } from 'express';
import { pool } from '../db.js';
import { PUBLIC_USER_COLS, formatUser } from './auth.js';

const router = Router();

router.delete('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  if (req.body?.confirmation !== 'DELETE') {
    res.status(400).json({error: 'Confirmation required'});
    return;
  }
  try {
    // Foreign keys cascade personal data and preserve shared catalog entries.
    await pool.query('DELETE FROM public.users WHERE id=$1', [req.user!.id]);
    res.sendStatus(204);
  } catch {
    res.status(500).json({error: 'Could not delete account'});
  }
});

// GET /api/users/by-username/:username
router.get('/by-username/:username', async (req, res: Response) => {
  try {
    const clean = String(req.params.username || '').trim().toLowerCase();
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_COLS} FROM public.users WHERE username = $1 LIMIT 1`,
      [clean]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: formatUser(rows[0]) });
  } catch (err) {
    console.error('Fetch user by username error:', err);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

// POST /api/users/batch
router.post('/batch', async (req, res: Response) => {
  const ids = Array.isArray(req.body?.ids) ? req.body.ids.filter(Boolean) : [];
  if (ids.length === 0) {
    res.json({ users: [] });
    return;
  }
  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_COLS} FROM public.users WHERE id = ANY($1::uuid[])`,
      [ids]
    );
    res.json({ users: rows.map(formatUser) });
  } catch (err) {
    console.error('Batch fetch users error:', err);
    res.status(500).json({ error: 'Failed to fetch users' });
  }
});

// GET /api/users/:id
router.get('/:id', async (req, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_COLS} FROM public.users WHERE id = $1 LIMIT 1`,
      [req.params.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: formatUser(rows[0]) });
  } catch (err) {
    console.error('Fetch user by id error:', err);
    res.status(500).json({ error: 'Failed to fetch user' });
  }
});

export default router;
