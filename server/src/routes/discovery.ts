import { Router, Response } from 'express';
import { pool } from '../db.js';
import { requireAuth, type AuthRequest } from '../middleware/auth.js';

const router = Router();
interface Event { id:string; videoId:string; artist:string; at:number }
function valid(e:Event) {
  return typeof e?.id === 'string' && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(e.id)
    && typeof e.videoId==='string' && /^[A-Za-z0-9_-]{11}$/.test(e.videoId)
    && typeof e.artist==='string' && e.artist.length<=200 && !e.artist.includes('\0')
    && Number.isSafeInteger(e.at) && e.at>0 && e.at<=Date.now()+86400000;
}

router.post('/listens/batch',requireAuth,async(req:AuthRequest,res:Response)=>{
  const {account,events} = req.body ?? {};
  if (account!==req.user!.id || !Array.isArray(events) || events.length>25 || !events.every(valid)) {
    res.status(400).json({error:'Invalid listening batch'});
    return;
  }
  try {
    // Only newly inserted receipts update totals. PostgreSQL rolls both changes
    // back together if any part of this statement fails.
    await pool.query(
      `WITH incoming AS (
         SELECT DISTINCT ON (id) id, "videoId" AS video, artist,
           least(now(),to_timestamp(at/1000.0)) AS heard
         FROM jsonb_to_recordset($2::jsonb) AS e(id uuid,"videoId" text,artist text,at bigint)
         WHERE to_timestamp(at/1000.0)>now()-interval '30 days'
       ), accepted AS (
         INSERT INTO public.discovery_receipts(user_id,event_id)
         SELECT $1,id FROM incoming ORDER BY id ON CONFLICT DO NOTHING RETURNING event_id
       ), expired AS (
         DELETE FROM public.discovery_receipts WHERE user_id=$1 AND received_at<now()-interval '32 days'
       )
       INSERT INTO public.discovery_history AS h(user_id,video_id,artist,plays,last_play)
       SELECT $1,video,(array_agg(artist ORDER BY heard DESC))[1],count(*)::int,max(heard)
       FROM incoming JOIN accepted ON event_id=id GROUP BY video ORDER BY video
       ON CONFLICT(user_id,video_id) DO UPDATE SET plays=h.plays+excluded.plays,
       last_play=greatest(h.last_play,excluded.last_play),
       artist=CASE WHEN excluded.last_play>=h.last_play THEN excluded.artist ELSE h.artist END`,
      [req.user!.id,JSON.stringify(events)]);
    res.json({acknowledged:events.map(e=>e.id)});
  } catch { res.status(503).json({error:'Could not save listening activity'}); }
});

// Store qualified listens, never provider credentials or media.
router.post('/listens', requireAuth, async (req: AuthRequest, res: Response) => {
  const {videoId, artist} = req.body || {};
  if (typeof videoId !== 'string' || !/^[A-Za-z0-9_-]{11}$/.test(videoId) ||
      typeof artist !== 'string' || artist.length > 200) {
    res.status(400).json({error:'Invalid listen'});
    return;
  }
  try {
    await pool.query(
      `INSERT INTO public.discovery_history(user_id,video_id,artist) VALUES ($1,$2,$3)
       ON CONFLICT(user_id,video_id) DO UPDATE SET plays=discovery_history.plays+1,
         last_play=now(), artist=excluded.artist
       WHERE discovery_history.last_play < now()-interval '15 seconds'`, [req.user!.id,videoId,artist]);
    res.sendStatus(204);
  } catch { res.status(503).json({error:'Listening history unavailable'}); }
});

// Personal listening signals only. Clients resolve items from their own feed.
router.get('/home', requireAuth, async (req: AuthRequest, res: Response) => {
  res.set('Cache-Control','private, no-store');
  try {
    const { rows } = await pool.query(
      `WITH plays AS (
         SELECT song_id, count(*)::int AS listens, max(played_at) AS last_play
         FROM public.listening_history WHERE user_id=$1 GROUP BY song_id
       ), likes AS (
         SELECT song_id, liked_at FROM public.liked_songs WHERE user_id=$1
       )
       SELECT song_id, listens, last_play, liked_at
       FROM plays FULL JOIN likes USING (song_id)
       ORDER BY listens DESC NULLS LAST, last_play DESC LIMIT 500`, [req.user!.id]);
    const taste = await pool.query(
      'SELECT video_id,artist,plays,last_play FROM public.discovery_history WHERE user_id=$1 ORDER BY last_play DESC LIMIT 250',
      [req.user!.id]);
    res.json({activity: rows, taste:taste.rows});
  } catch {
    res.status(500).json({error: 'Could not load listening activity'});
  }
});

export default router;
