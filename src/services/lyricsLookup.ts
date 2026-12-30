// Point this at an authorized LRCLIB-compatible search endpoint. No secrets in Vite.
export const lrclib = "https://lrclib.net/api/search";
export const customEndpoint = import.meta.env.VITE_LYRICS_SEARCH_URL?.trim();
type Candidate = {trackName?:string; name?:string; artistName?:string; duration?:number;
  syncedLyrics?:string; plainLyrics?:string; instrumental?:boolean};
const normalize = (text:string) => text.normalize('NFKC').toLowerCase()
  .replace(/\s*[([]official (music video|audio|video)[)\]]/g,'')
  .replace(/[^\p{L}\p{M}\p{N}]+/gu,' ').trim();

export function matchLyrics(rows:Candidate[], title:string, artist:string, seconds:number) {
  const matches = [];
  const song = normalize(title), by = normalize(artist);
  if (!song || !by) return null;
  for (const row of rows.slice(0,100)) {
    const name = row?.trackName || row?.name;
    if (row?.instrumental || typeof name!=='string' || typeof row.artistName!=='string'
        || normalize(name)!==song || normalize(row.artistName)!==by) continue;
    const delta = seconds>0 ? Math.abs(Number(row.duration)-seconds) : 0;
    if (!Number.isFinite(delta) || delta>3) continue;
    const sync = typeof row.syncedLyrics==='string' && /\[\d{1,3}:[0-5]\d[.:\]]/.test(row.syncedLyrics);
    const raw = sync ? row.syncedLyrics : row.plainLyrics;
    if (typeof raw==='string' && raw.trim() && raw.length<=200000 && !raw.includes('\0'))
      matches.push({raw,score:delta+(sync?0:4)});
  }
  return matches.sort((a,b)=>a.score-b.score)[0]?.raw ?? null;
}

const cache = new Map<string,{until:number;raw:string}>();
let queue = Promise.resolve();
let nextRequest = 0;
const cooldowns = new Map<string,number>();
export class LyricsRateLimit extends Error {}

function checkLimit(origin:string) {
  const remaining = Math.ceil(((cooldowns.get(origin) || 0)-Date.now())/1000);
  if (remaining>0) throw new LyricsRateLimit('Too many requests. Retry in '+remaining+' seconds.');
}

export function lookupLyrics(endpoint:string,key:string,title:string,artist:string,seconds:number,signal:AbortSignal) {
  const task = queue.then(()=>search(endpoint,key,title,artist,seconds,signal));
  queue = task.then(()=>{},()=>{});
  return task;
}

async function search(endpoint:string,key:string,title:string,artist:string,seconds:number,signal:AbortSignal) {
  const id = JSON.stringify([endpoint,key,title,artist,seconds]);
  const cached = cache.get(id);
  if (cached && cached.until>Date.now()) return cached.raw;
  const url = new URL(endpoint);
  if (url.protocol!=='https:' || url.username || url.password) throw Error('Invalid lyrics endpoint');
  url.searchParams.set('track_name',title);
  url.searchParams.set('artist_name',artist);
  checkLimit(url.origin);
  if (nextRequest>Date.now()) await new Promise(resolve=>setTimeout(resolve,nextRequest-Date.now()));
  if (signal.aborted) return null;
  let rows:unknown;
  try {
    const response = await fetch(url.href,{signal,credentials:'omit',cache:'no-store',referrerPolicy:'no-referrer',
      headers:endpoint===lrclib ? {'Lrclib-Client':'MuMu v3.2.0 (https://github.com/ganapatinaik1/mumu)'} : {}});
    if (response.status===429) {
      const delay = Number(response.headers.get('Retry-After'));
      const seconds = Number.isFinite(delay) && delay>0 ? delay : 60;
      cooldowns.set(url.origin,Date.now()+Math.ceil(seconds*1100));
      checkLimit(url.origin);
    }
    if (response.status===404) return null;
    if (!response.ok) throw Error('Lyrics lookup failed');
    rows = await response.json();
  } finally {
    nextRequest = Date.now()+350;
  }
  if (!Array.isArray(rows)) throw Error('Invalid lyrics response');
  const raw = matchLyrics(rows,title,artist,seconds);
  if (raw && !signal.aborted) {
    if (cache.size>=32) cache.delete(cache.keys().next().value!);
    cache.set(id,{raw,until:Date.now()+15*60*1000});
  }
  return raw;
}
