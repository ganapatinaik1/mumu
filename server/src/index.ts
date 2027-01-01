import { attachFriendLive } from "./friendLive.js";
import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { testDbConnection } from './db.js';
import authRoutes from './routes/auth.js';
import userRoutes from './routes/users.js';
import friendRoutes from './routes/friends.js';
import uploadRoutes from './routes/upload.js';
import songRoutes from './routes/songs.js';
import playlistRoutes from './routes/playlists.js';
import catalogRoutes from './routes/catalog.js';
import syncRoutes from './routes/sync.js';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 4000;
const STORAGE_DIR = process.env.STORAGE_DIR || path.resolve('./storage');

// Ensure local storage directories exist
for (const sub of ['audio-files', 'audio-files/compressed', 'cover-art', 'cover-art/playlists', 'artist-images']) {
  fs.mkdirSync(path.join(STORAGE_DIR, sub), { recursive: true });
}

app.use(cors({ origin: process.env.CORS_ORIGIN || '*' }));
app.use(express.json({ limit: '5mb' }));

// Static media serving with native HTTP 206 byte-range support for audio seeking
app.use(
  '/storage',
  express.static(STORAGE_DIR, {
    acceptRanges: true,
    maxAge: '7d',
  })
);

app.get('/api/health', async (_req, res) => {
  const dbOk = await testDbConnection();
  res.status(dbOk ? 200 : 500).json({
    status: dbOk ? 'ok' : 'degraded',
    database: dbOk ? 'connected' : 'disconnected',
    googleAuth: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET),
    timestamp: new Date().toISOString(),
  });
});

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/friends', friendRoutes);
app.use('/api/upload', uploadRoutes);
app.use('/api/songs', songRoutes);
app.use('/api/playlists', playlistRoutes);
app.use('/api/catalog', catalogRoutes);
app.use('/api/sync', syncRoutes);

const server = app.listen(PORT, '0.0.0.0', () => {
  console.log(`MuMu API server listening on http://0.0.0.0:${PORT}`);
  console.log(`Media storage directory: ${STORAGE_DIR}`);
});
attachFriendLive(server);
