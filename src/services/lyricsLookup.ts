// Point this at an authorized LRCLIB-compatible search endpoint. No secrets in Vite.
export const lyricsEndpoint = import.meta.env.VITE_LYRICS_SEARCH_URL?.trim();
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
export async function lookupLyrics(key:string,title:string,artist:string,seconds:number,signal:AbortSignal) {
  const id = JSON.stringify([key,title,artist,seconds]);
  const cached = cache.get(id);
  if (cached && cached.until>Date.now()) return cached.raw;
  const url = new URL(lyricsEndpoint);
  if (url.protocol!=='https:' || url.username || url.password) throw Error('Invalid lyrics endpoint');
  url.searchParams.set('track_name',title);
  url.searchParams.set('artist_name',artist);
  const response = await fetch(url.href,{signal,credentials:'omit',cache:'no-store'});
  if (response.status===404) return null;
  if (!response.ok) throw Error('Lyrics lookup failed');
  const rows = await response.json();
  if (!Array.isArray(rows)) throw Error('Invalid lyrics response');
  const raw = matchLyrics(rows,title,artist,seconds);
  if (raw && !signal.aborted) {
    if (cache.size>=32) cache.delete(cache.keys().next().value!);
    cache.set(id,{raw,until:Date.now()+15*60*1000});
  }
  return raw;
}
