import { Router, Response } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../db.js';
import { AuthRequest, requireAuth, signToken } from '../middleware/auth.js';

const router = Router();

export const PUBLIC_USER_COLS =
  'id, email, username, display_name, avatar_url, bio, role, auth_provider, created_at, updated_at';

export function formatUser(row: Record<string, unknown>) {
  return {
    id: row.id as string,
    email: row.email as string,
    username: row.username as string,
    display_name: (row.display_name as string | null) ?? null,
    avatar_url: (row.avatar_url as string | null) ?? null,
    bio: (row.bio as string | null) ?? null,
    role: (row.role as 'listener' | 'admin') || 'listener',
    is_admin: row.role === 'admin',
    auth_provider: (row.auth_provider as string) || 'local',
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export async function ensureUserFavoritesPlaylist(userId: string): Promise<string> {
  const existing = await pool.query(
    `SELECT id FROM public.playlists
     WHERE user_id = $1 AND is_system = true AND name = 'Favorites'
     LIMIT 1`,
    [userId]
  );
  if (existing.rows[0]) return existing.rows[0].id;

  const created = await pool.query(
    `INSERT INTO public.playlists (user_id, name, description, visibility, is_system)
     VALUES ($1, 'Favorites', 'Your liked songs', 'private', true)
     RETURNING id`,
    [userId]
  );
  return created.rows[0].id;
}

async function generateUniqueUsername(seed: string): Promise<string> {
  let base = seed
    .toLowerCase()
    .replace(/[^a-z0-9_]/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  if (base.length < 3) base = `user_${base || 'music'}`;
  if (base.length > 18) base = base.slice(0, 18);

  for (let attempt = 0; attempt < 15; attempt++) {
    const candidate =
      attempt === 0
        ? base
        : `${base.slice(0, 15)}_${Math.floor(100 + Math.random() * 9000)}`;
    const check = await pool.query('SELECT 1 FROM public.users WHERE username = $1 LIMIT 1', [
      candidate,
    ]);
    if (check.rowCount === 0) return candidate;
  }
  return `user_${Date.now().toString(36).slice(-8)}`;
}

// GET /api/auth/check-username?username=...
router.get('/check-username', async (req, res: Response) => {
  const clean = String(req.query.username || '').trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(clean)) {
    res.json({ available: false });
    return;
  }
  try {
    const { rowCount } = await pool.query(
      'SELECT 1 FROM public.users WHERE username = $1 LIMIT 1',
      [clean]
    );
    res.json({ available: rowCount === 0 });
  } catch (err) {
    console.error('Check username error:', err);
    res.status(500).json({ error: 'Failed to check username' });
  }
});

// POST /api/auth/register
router.post('/register', async (req, res: Response) => {
  const { email, password, username, display_name } = req.body;

  if (!email || !password || !username) {
    res.status(400).json({ error: 'email, password, and username are required' });
    return;
  }

  const normalizedUsername = String(username).trim().toLowerCase();
  if (!/^[a-z0-9_]{3,24}$/.test(normalizedUsername)) {
    res.status(400).json({
      error: 'Username must be 3-24 characters (lowercase letters, numbers, underscores)',
    });
    return;
  }

  if (String(password).length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }

  try {
    const passwordHash = await bcrypt.hash(String(password), 10);

    // Make the very first user an admin automatically for easy bootstrapping
    const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM public.users');
    const role = countRes.rows[0].count === 0 ? 'admin' : 'listener';

    const { rows } = await pool.query(
      `INSERT INTO public.users (email, password_hash, username, display_name, role, auth_provider)
       VALUES ($1, $2, $3, $4, $5, 'local')
       RETURNING ${PUBLIC_USER_COLS}`,
      [
        String(email).trim().toLowerCase(),
        passwordHash,
        normalizedUsername,
        display_name ? String(display_name).trim() : normalizedUsername,
        role,
      ]
    );

    const user = formatUser(rows[0]);
    await ensureUserFavoritesPlaylist(user.id).catch(() => {});

    const token = signToken({
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    });

    res.status(201).json({ user, token });
  } catch (err: unknown) {
    const pgErr = err as { code?: string; detail?: string };
    if (pgErr.code === '23505') {
      const msg = pgErr.detail?.includes('username')
        ? 'This username is already taken'
        : 'An account with this email or username already exists';
      res.status(409).json({ error: msg });
      return;
    }
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to register user' });
  }
});

// POST /api/auth/login
router.post('/login', async (req, res: Response) => {
  const { identifier, email, password } = req.body;
  const loginId = String(identifier || email || '').trim().toLowerCase();

  if (!loginId || !password) {
    res.status(400).json({ error: 'Email/username and password are required' });
    return;
  }

  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_COLS}, password_hash
       FROM public.users
       WHERE LOWER(email) = $1 OR username = $1
       LIMIT 1`,
      [loginId]
    );

    const row = rows[0];
    if (!row) {
      res.status(401).json({ error: 'Invalid login credentials' });
      return;
    }

    if (!row.password_hash) {
      res.status(401).json({
        error: 'This account uses Google Sign-In. Tap "Continue with Google" below.',
      });
      return;
    }

    const valid = await bcrypt.compare(String(password), row.password_hash);
    if (!valid) {
      res.status(401).json({ error: 'Invalid login credentials' });
      return;
    }

    const user = formatUser(row);
    await ensureUserFavoritesPlaylist(user.id).catch(() => {});

    const token = signToken({
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    });

    res.json({ user, token });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Failed to login' });
  }
});

// GET /api/auth/me
router.get('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { rows } = await pool.query(
      `SELECT ${PUBLIC_USER_COLS} FROM public.users WHERE id = $1`,
      [req.user!.id]
    );
    if (!rows[0]) {
      res.status(404).json({ error: 'User not found' });
      return;
    }
    res.json({ user: formatUser(rows[0]) });
  } catch (err) {
    console.error('Get me error:', err);
    res.status(500).json({ error: 'Failed to fetch profile' });
  }
});

// PATCH /api/auth/me
router.patch('/me', requireAuth, async (req: AuthRequest, res: Response) => {
  const { display_name, bio, avatar_url, username } = req.body;
  try {
    let cleanUsername: string | null = null;
    if (username !== undefined && username !== null) {
      cleanUsername = String(username).trim().toLowerCase();
      if (!/^[a-z0-9_]{3,24}$/.test(cleanUsername)) {
        res.status(400).json({ error: 'Invalid username format' });
        return;
      }
    }

    const { rows } = await pool.query(
      `UPDATE public.users
       SET display_name = COALESCE($1, display_name),
           bio = COALESCE($2, bio),
           avatar_url = COALESCE($3, avatar_url),
           username = COALESCE($4, username)
       WHERE id = $5
       RETURNING ${PUBLIC_USER_COLS}`,
      [display_name ?? null, bio ?? null, avatar_url ?? null, cleanUsername, req.user!.id]
    );
    res.json({ user: formatUser(rows[0]) });
  } catch (err: unknown) {
    const pgErr = err as { code?: string };
    if (pgErr.code === '23505') {
      res.status(409).json({ error: 'Username is already taken' });
      return;
    }
    console.error('Update profile error:', err);
    res.status(500).json({ error: 'Failed to update profile' });
  }
});

// POST /api/auth/password
router.post('/password', requireAuth, async (req: AuthRequest, res: Response) => {
  const { password } = req.body;
  if (!password || String(password).length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters' });
    return;
  }
  try {
    const hash = await bcrypt.hash(String(password), 10);
    await pool.query('UPDATE public.users SET password_hash = $1 WHERE id = $2', [
      hash,
      req.user!.id,
    ]);
    res.json({ ok: true });
  } catch (err) {
    console.error('Update password error:', err);
    res.status(500).json({ error: 'Failed to update password' });
  }
});

// ─── GOOGLE OAUTH 2.0 ────────────────────────────────────────────────────────

const getGoogleConfig = () => {
  const clientId = process.env.GOOGLE_CLIENT_ID || '';
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || '';
  const baseUrl = (process.env.PUBLIC_BASE_URL || 'https://mumu.undo.it').replace(/\/$/, '');
  const redirectUri = `${baseUrl}/api/auth/google/callback`;
  return { clientId, clientSecret, baseUrl, redirectUri };
};

// GET /api/auth/google?platform=android|web&redirect=...
router.get('/google', (req, res: Response) => {
  const { clientId, redirectUri } = getGoogleConfig();
  if (!clientId) {
    res.status(500).json({ error: 'Google Sign-In is not configured on the server' });
    return;
  }

  const platform = req.query.platform === 'android' ? 'android' : 'web';
  const webRedirect = String(req.query.redirect || 'http://localhost:5173');
  const jwtSecret = process.env.JWT_SECRET || 'fallback';

  const state = jwt.sign({ platform, redirect: webRedirect }, jwtSecret, { expiresIn: '15m' });

  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: 'openid email profile',
    prompt: 'select_account',
    access_type: 'online',
    state,
  });

  res.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`);
});

// GET /api/auth/google/callback
router.get('/google/callback', async (req, res: Response) => {
  const { clientId, clientSecret, redirectUri } = getGoogleConfig();
  const code = String(req.query.code || '');
  const stateToken = String(req.query.state || '');
  const oauthError = String(req.query.error || '');

  let platform: 'android' | 'web' = 'android';
  let webRedirect = 'http://localhost:5173';

  try {
    const decoded = jwt.verify(stateToken, process.env.JWT_SECRET || 'fallback') as {
      platform?: 'android' | 'web';
      redirect?: string;
    };
    if (decoded.platform) platform = decoded.platform;
    if (decoded.redirect) webRedirect = decoded.redirect;
  } catch {
    // Default to android deep-link fallback if state expired
  }

  const sendErrorRedirect = (msg: string) => {
    if (platform === 'android') {
      const deepLink = `mumu://auth?error=${encodeURIComponent(msg)}`;
      res.status(400).send(renderMobileBridgeHtml(deepLink, null, msg));
    } else {
      const cleanBase = webRedirect.replace(/\/$/, '');
      res.redirect(`${cleanBase}/login?error=${encodeURIComponent(msg)}`);
    }
  };

  if (oauthError || !code) {
    sendErrorRedirect(oauthError || 'Google sign-in was cancelled');
    return;
  }

  try {
    // 1. Exchange authorization code for tokens
    const tokenResp = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: 'authorization_code',
      }).toString(),
    });

    if (!tokenResp.ok) {
      const errText = await tokenResp.text();
      console.error('Google token exchange failed:', errText);
      sendErrorRedirect('Failed to verify Google login');
      return;
    }

    const tokenData = (await tokenResp.json()) as { access_token?: string };
    if (!tokenData.access_token) {
      sendErrorRedirect('No access token returned by Google');
      return;
    }

    // 2. Fetch verified user profile from Google
    const profileResp = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${tokenData.access_token}` },
    });

    if (!profileResp.ok) {
      sendErrorRedirect('Failed to fetch Google profile');
      return;
    }

    const gUser = (await profileResp.json()) as {
      sub: string;
      email?: string;
      name?: string;
      picture?: string;
    };

    if (!gUser.sub || !gUser.email) {
      sendErrorRedirect('Google account did not provide an email address');
      return;
    }

    const cleanEmail = gUser.email.trim().toLowerCase();

    // 3. Find or create user in PostgreSQL
    const existingRes = await pool.query(
      `SELECT ${PUBLIC_USER_COLS}
       FROM public.users
       WHERE google_id = $1 OR LOWER(email) = $2
       LIMIT 1`,
      [gUser.sub, cleanEmail]
    );

    let userRow = existingRes.rows[0];

    if (userRow) {
      const updated = await pool.query(
        `UPDATE public.users
         SET google_id = COALESCE(google_id, $1),
             avatar_url = COALESCE(avatar_url, $2)
         WHERE id = $3
         RETURNING ${PUBLIC_USER_COLS}`,
        [gUser.sub, gUser.picture ?? null, userRow.id]
      );
      userRow = updated.rows[0];
    } else {
      const countRes = await pool.query('SELECT COUNT(*)::int AS count FROM public.users');
      const role = countRes.rows[0].count === 0 ? 'admin' : 'listener';
      const emailPrefix = cleanEmail.split('@')[0] || 'listener';
      const uniqueUsername = await generateUniqueUsername(emailPrefix);
      const displayName = (gUser.name || uniqueUsername).trim();

      const inserted = await pool.query(
        `INSERT INTO public.users (
           email, google_id, auth_provider, username, display_name, avatar_url, role
         ) VALUES ($1, $2, 'google', $3, $4, $5, $6)
         RETURNING ${PUBLIC_USER_COLS}`,
        [cleanEmail, gUser.sub, uniqueUsername, displayName, gUser.picture ?? null, role]
      );
      userRow = inserted.rows[0];
    }

    const user = formatUser(userRow);
    await ensureUserFavoritesPlaylist(user.id).catch(() => {});

    const jwtToken = signToken({
      id: user.id,
      email: user.email,
      username: user.username,
      role: user.role,
    });

    if (platform === 'android') {
      const schemeUrl = `mumu://auth?token=${encodeURIComponent(jwtToken)}`;
      const intentUrl = `intent://auth?token=${encodeURIComponent(jwtToken)}#Intent;scheme=mumu;package=com.example.app;end`;
      res.setHeader('Content-Type', 'text/html; charset=utf-8');
      res.send(renderMobileBridgeHtml(schemeUrl, intentUrl, null));
    } else {
      const cleanBase = webRedirect.replace(/\/$/, '');
      res.redirect(`${cleanBase}/login?token=${encodeURIComponent(jwtToken)}`);
    }
  } catch (err) {
    console.error('Google OAuth callback error:', err);
    sendErrorRedirect('Unexpected error completing Google Sign-In');
  }
});

function renderMobileBridgeHtml(
  schemeUrl: string,
  intentUrl: string | null,
  errorMsg: string | null
): string {
  const safeScheme = JSON.stringify(schemeUrl);
  const buttonHref = intentUrl || schemeUrl;
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>MuMu Sign In</title>
  <style>
    body {
      margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
      background: radial-gradient(circle at top, #2e1065 0%, #09090b 65%);
      color: #fff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      padding: 24px; box-sizing: border-box; text-align: center;
    }
    .card {
      max-width: 360px; width: 100%; background: rgba(24, 24, 27, 0.85);
      border: 1px solid rgba(255, 255, 255, 0.08); border-radius: 24px; padding: 32px 24px;
      box-shadow: 0 20px 50px rgba(0, 0, 0, 0.6);
    }
    h2 { margin: 0 0 8px; font-size: 22px; }
    p { margin: 0 0 24px; font-size: 14px; color: #a1a1aa; line-height: 1.5; }
    a.btn {
      display: block; width: 100%; padding: 14px 16px; box-sizing: border-box;
      background: #9333ea; color: #fff; text-decoration: none; font-weight: 600;
      border-radius: 14px; font-size: 15px;
    }
  </style>
</head>
<body>
  <div class="card">
    <h2>${errorMsg ? 'Sign-In Issue' : 'Signed In to MuMu!'}</h2>
    <p>${errorMsg ? errorMsg : 'Returning you to the MuMu app automatically...'}</p>
    <a class="btn" id="openBtn" href="${buttonHref}">Return to MuMu App</a>
  </div>
  <script>
    window.location.replace(${safeScheme});
    setTimeout(function() {
      var btn = document.getElementById('openBtn');
      if (btn) window.location.href = btn.href;
    }, 500);
  </script>
</body>
</html>`;
}

export default router;
