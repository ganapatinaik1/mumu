import { Router, Response } from 'express';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { AuthRequest, requireAuth } from '../middleware/auth.js';

const router = Router();

const ALLOWED_BUCKETS = new Set(['audio-files', 'cover-art', 'artist-images']);

const getStorageDir = () => process.env.STORAGE_DIR || path.resolve('./storage');
const getPublicBaseUrl = () =>
  (process.env.PUBLIC_BASE_URL || 'https://mumu.undo.it').replace(/\/$/, '');

const storage = multer.diskStorage({
  destination: (req, _file, cb) => {
    const paramBucket = String(req.params.bucket || '');
    const bucket = ALLOWED_BUCKETS.has(paramBucket) ? paramBucket : 'cover-art';
    const rawSub = String(req.query.folder || '').replace(/[^a-z0-9_-]/gi, '');
    const dest = rawSub
      ? path.join(getStorageDir(), bucket, rawSub)
      : path.join(getStorageDir(), bucket);
    fs.mkdirSync(dest, { recursive: true });
    cb(null, dest);
  },
  filename: (_req, file, cb) => {
    const ext = path.extname(file.originalname) || '.bin';
    const cleanBase = path
      .basename(file.originalname, ext)
      .replace(/[^a-z0-9_-]/gi, '_')
      .toLowerCase()
      .slice(0, 32);
    const safeName = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}${cleanBase ? '-' + cleanBase : ''}${ext}`;
    cb(null, safeName);
  },
});

const upload = multer({
  storage,
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB max
});

// POST /api/upload/:bucket?folder=...
router.post('/:bucket', requireAuth, upload.single('file'), (req: AuthRequest, res: Response) => {
  const bucket = String(req.params.bucket || '');
  if (!ALLOWED_BUCKETS.has(bucket)) {
    res.status(400).json({ error: 'Invalid storage bucket' });
    return;
  }
  if (!req.file) {
    res.status(400).json({ error: 'No file uploaded' });
    return;
  }

  const rawSub = String(req.query.folder || '').replace(/[^a-z0-9_-]/gi, '');
  const relPath = rawSub
    ? `/storage/${bucket}/${rawSub}/${req.file.filename}`
    : `/storage/${bucket}/${req.file.filename}`;
  const fullUrl = `${getPublicBaseUrl()}${relPath}`;

  res.status(201).json({
    url: fullUrl,
    path: relPath,
    size: req.file.size,
  });
});

export default router;
