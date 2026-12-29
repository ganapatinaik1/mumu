import { pool } from '../db.js';
import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';

export interface AuthUser {
  id: string;
  email: string;
  username: string;
  role: 'listener' | 'admin';
}

export interface AuthRequest extends Request {
  user?: AuthUser;
}

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET is not configured');
  return secret;
};

export function signToken(user: AuthUser): string {
  return jwt.sign(user, getJwtSecret(), { expiresIn: '30d' });
}

export async function requireAuth(req: AuthRequest, res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing or invalid Authorization header' });
    return;
  }

  try {
    const token = header.slice(7);
    req.user = jwt.verify(token, getJwtSecret()) as AuthUser;
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
    return;
  }
  try {
    const account = await pool.query('SELECT role FROM public.users WHERE id=$1', [req.user.id]);
    if (!account.rowCount) {
      res.status(401).json({error: 'Account no longer exists'});
      return;
    }
    req.user.role = account.rows[0].role;
    next();
  } catch {
    res.status(503).json({error: 'Account temporarily unavailable'});
  }
}

export async function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction): Promise<void> {
  const header = req.headers.authorization;
  if (header?.startsWith('Bearer ')) {
    try {
      const claims = jwt.verify(header.slice(7), getJwtSecret()) as AuthUser;
      const account = await pool.query('SELECT role FROM public.users WHERE id=$1', [claims.id]);
      if (account.rowCount) req.user = {...claims, role: account.rows[0].role};
    } catch {
      // Optional endpoints continue anonymously without verified membership.
    }
  }
  next();
}

export function requireAdmin(req: AuthRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }
  if (req.user.role !== 'admin') {
    res.status(403).json({ error: 'Admin access required' });
    return;
  }
  next();
}
