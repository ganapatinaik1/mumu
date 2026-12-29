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
  const db = await pool.connect().catch(() => null);
  if (!db) {
    res.status(503).json({error:'Account temporarily unavailable'});
    return;
  }
  try {
    await db.query('BEGIN');
    // Serialize admin removals. Public registration bootstraps an empty database.
    const admins = await db.query("SELECT id FROM public.users WHERE role='admin' ORDER BY id FOR UPDATE");
    if (admins.rows.length === 1 && admins.rows[0].id === req.user!.id) {
      await db.query('ROLLBACK');
      res.status(409).json({error:'Assign another admin before deleting the last admin account.'});
      return;
    }
    await db.query('DELETE FROM public.users WHERE id=$1', [req.user!.id]);
    await db.query('COMMIT');
    res.sendStatus(204);
  } catch {
    await db.query('ROLLBACK').catch(()=>{});
    res.status(500).json({error: 'Could not delete account'});
  } finally {
    db.release();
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
