import { apiFetch } from './api';

type Play = {id:string;videoId:string;artist:string;at:number};
const key = (account:string) => 'mumu:pending-listens:'+account;
const inflight = new Set<string>();
function pending(account:string):Play[] {
  try {
    const list:Play[] = JSON.parse(localStorage.getItem(key(account)) || '[]');
    return list.filter(e=>e.at>Date.now()-30*86400000).slice(-300);
  } catch { return []; }
}
export function enqueue(account:string, videoId:string, artist:string) {
  const play = {id:crypto.randomUUID(),videoId,artist:artist.replaceAll('\0','').slice(0,200),at:Date.now()};
  localStorage.setItem(key(account),JSON.stringify([...pending(account).slice(-299),play]));
}
export async function reconcile(account:string, signal:AbortSignal) {
  if (inflight.has(account) || !navigator.onLine) return false;
  inflight.add(account);
  let changed = false;
  try {
    for (let i=0;i<3 && !signal.aborted;i++) {
      const events = pending(account).slice(0,25);
      if (!events.length) break;
      const {acknowledged} = await apiFetch<{acknowledged:string[]}>('/api/catalog/listens/batch',{
        method:'POST',body:JSON.stringify({account,events}),
        signal:AbortSignal.any([signal,AbortSignal.timeout(10000)]),
      });
      if (signal.aborted || !Array.isArray(acknowledged)) break;
      const ids = new Set(acknowledged);
      localStorage.setItem(key(account),JSON.stringify(pending(account).filter(e=>!ids.has(e.id))));
      changed = true;
    }
  } catch { /* Keep unsent events until reconnect, resume or the next scheduled drain. */ }
  finally { inflight.delete(account); }
  return changed;
}
