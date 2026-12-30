import {lookupLyrics, lrclib, customEndpoint, LyricsRateLimit} from '../../services/lyricsLookup';
import {useEffect, useRef, useState} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useBackDismiss } from '../../hooks/useBackDismiss';
import { useAuth } from '../../hooks/useAuth';
import { usePlayer } from '../../hooks/usePlayer';
import { extractYTVideoId } from '../../services/ytmusicClient';

type Line = {at:number|null;text:string};
function parseLyrics(raw:string):Line[] {
  const rows = raw.replace(/^\uFEFF/,'').split(/\r\n?|\n/);
  const offset = Number(raw.match(/\[offset:([+-]?\d+)\]/i)?.[1] || 0)/1000;
  const timed:Line[] = [];
  const plain:Line[] = [];
  for (const row of rows) {
    const stamps = /\[(\d{1,3}):([0-5]\d)(?:[.:](\d{1,3}))?\]/g;
    const text = row.replace(stamps,'').trim();
    if (!text || /^\[(ar|ti|al|by|offset|length|re|ve):/i.test(text)) continue;
    plain.push({at:null,text});
    for (const stamp of row.matchAll(stamps)) {
      const seconds = Number(stamp[1])*60 + Number(stamp[2]) + Number('0.'+(stamp[3] || '0'));
      timed.push({text,at:Math.max(0,seconds-offset)});
    }
  }
  return timed.length ? timed.sort((a,b)=>a.at!-b.at!) : plain;
}

type Props = {open:boolean;onClose:()=>void;title:string;artistName:string;accentRgb:string;
  duration:number;currentTime?:number;streamingUrl?:string|null;trackId:string};

export function LyricsSheet(props:Props) {
  const {user} = useAuth();
  const id = extractYTVideoId(props.streamingUrl) || props.trackId;
  if (!user) return null;
  const storageKey = 'mumu:lyrics:'+user.id+':'+id;
  return <LocalLyrics providerKey={'mumu:lyrics-provider:'+user.id} key={storageKey} {...props} storageKey={storageKey}/>;
}

function LocalLyrics({providerKey,duration,open,onClose,title,artistName,accentRgb,currentTime=0,storageKey}:Props & {storageKey:string;providerKey:string}) {
  const {seek} = usePlayer();
  const [local,setLocal] = useState<Line[]>(()=>{
    try { return parseLyrics(localStorage.getItem(storageKey) || ''); } catch { return []; }
  });
  const [provider,setProvider] = useState(()=>{
    try { return localStorage.getItem(providerKey) || 'off'; } catch { return 'off'; }
  });
  const lyricsEndpoint = provider==='lrclib' ? lrclib : provider==='custom' ? customEndpoint : undefined;
  function selectProvider(value:string) {
    try {
      localStorage.setItem(providerKey,value);
      setProvider(value);
      setError('');
    } catch { setError('Could not save lyrics settings.'); }
  }
  const [remote,setRemote] = useState<Line[]>([]);
  const [status,setStatus] = useState('');
  const [attempt,retry] = useState(0);
  const lines = local.length ? local : remote;
  useEffect(()=>{
    if (!open || local.length) return;
    setRemote([]);
    if (!lyricsEndpoint) return setStatus('');
    const controller = new AbortController();
    const timer = window.setTimeout(()=>{
      controller.abort();
      setStatus('Lyrics request timed out.');
    },10000);
    setStatus('Looking for lyrics…');
    lookupLyrics(lyricsEndpoint,storageKey,title,artistName,duration,controller.signal).then(raw=>{
      if (controller.signal.aborted) return;
      const parsed = raw ? parseLyrics(raw) : [];
      if (parsed.length && parsed.length<=3000) {
        setRemote(parsed);
        setStatus('');
        setFollow(true);
      } else setStatus('No matching lyrics for this recording.');
    }).catch(reason=>{
      if (!controller.signal.aborted) setStatus(reason instanceof LyricsRateLimit ? reason.message : 'Could not reach the lyrics service.');
    }).finally(()=>window.clearTimeout(timer));
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[open,local,storageKey,title,artistName,duration,attempt,lyricsEndpoint]);
  const [error,setError] = useState('');
  const [draft,setDraft] = useState<string|null>(null);
  useBackDismiss(open && draft !== null,()=>setDraft(null));
  const [follow,setFollow] = useState(true);
  const viewport = useRef<HTMLDivElement>(null);
  const activeLine = useRef<HTMLButtonElement>(null);
  const pending = useRef(0);
  useEffect(()=>()=>{pending.current++;},[]);
  const timed = lines[0]?.at != null;
  const active = timed ? lines.reduce((index,line,i)=>line.at!<=currentTime?i:index,-1) : -1;
  useEffect(()=>{
    const pane = viewport.current;
    const line = activeLine.current;
    if (!open || !follow || !pane || !line) return;
    pane.scrollTo({top:line.offsetTop - (pane.clientHeight-line.clientHeight)/2,behavior:'smooth'});
  },[open,follow,active,lines]);

  function save(raw:string) {
    const parsed = parseLyrics(raw);
    if (new Blob([raw]).size > 200000 || parsed.length > 3000 || !parsed.length || raw.includes('\0')) {
      setError('Choose LRC or plain text under 200 KB and 3,000 lines.');
      return;
    }
    try {
      localStorage.setItem(storageKey,raw);
      setLocal(parsed);
      setRemote([]);
      setDraft(null);
      setFollow(true);
      setError('');
      viewport.current?.scrollTo(0,0);
    } catch { setError('Could not save lyrics. Check available storage.'); }
  }
  async function load(file:File) {
    const request = ++pending.current;
    // Android document providers often label LRC as application/octet-stream.
    if (!/\.(lrc|txt)$/i.test(file.name) && file.type !== 'text/plain')
      return setError('Select a .lrc or .txt file.');
    if (file.size>200000) return setError('Choose a text file under 200 KB.');
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      if (request!==pending.current) return;
      const encoding = bytes[0]===255 && bytes[1]===254 ? 'utf-16le'
        : bytes[0]===254 && bytes[1]===255 ? 'utf-16be' : 'utf-8';
      save(new TextDecoder(encoding,{fatal:true}).decode(bytes));
    } catch {
      if (request===pending.current) setError('Cannot read that file. Try UTF-8 text or paste the lyrics.');
    }
  }
  function remove() {
    pending.current++;
    try {
      localStorage.removeItem(storageKey);
      setLocal([]);
      setError('');
    } catch {setError('Could not remove lyrics.');}
  }
  return <AnimatePresence>
    {open && (
        <motion.div
          className="fixed inset-0 z-[121] flex flex-col"
          initial={{ y: '100%' }}
          animate={{ y: 0 }}
          exit={{ y: '100%' }}
          transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          style={{
            background: `linear-gradient(180deg, rgba(${accentRgb}, 0.35) 0%, rgba(10,10,12,0.97) 40%, #0a0a0c 100%)`,
          }}
        >
          <div className="absolute inset-0 backdrop-blur-2xl bg-black/30" />

          <div className="relative flex flex-col h-full pt-safe">
            <div className="flex items-center justify-between px-5 py-3 flex-shrink-0">
              <button aria-label="Close lyrics" onClick={onClose} className="p-2 -ml-2 active:scale-90 transition-transform">
                <ChevronDown className="h-6 w-6 text-white" />
              </button>
              <div className="text-center">
                <p className="text-[11px] font-semibold text-white/60 uppercase tracking-widest">Lyrics</p>
              </div>
              <div className="w-10" />
            </div>

            <div className="px-6">
              <h2 className="text-xl font-bold truncate text-white">{title}</h2>
              <p className="text-sm text-zinc-400 truncate">{artistName}</p>
              <details key={provider} open={!lyricsEndpoint && !local.length} className="mt-3 text-sm text-white/80">
                <summary className="font-medium">Lyrics settings · {lyricsEndpoint ? provider==='lrclib' ? 'LRCLIB' : 'Custom' : 'Off'}</summary>
                <p className="mt-2">When you open Lyrics, MuMu sends the song title and artist to the selected service. Imported lyrics take priority.</p>
                <p className="mt-1">Lyrics may be copyrighted. <a className="underline" href="https://lrclib.net/terms" target="_blank" rel="noreferrer">LRCLIB terms</a></p>
                <div className="flex flex-wrap gap-4 py-2 text-white">
                  {provider!=='lrclib' && <button className="rounded-full bg-white text-black px-4 py-2" onClick={()=>selectProvider('lrclib')}>Enable LRCLIB</button>}
                  {customEndpoint && provider!=='custom' && <button onClick={()=>selectProvider('custom')}>Use custom service</button>}
                  {lyricsEndpoint && <button onClick={()=>selectProvider('off')}>Turn off automatic lyrics</button>}
                </div>
              </details>
              {!lines.length && status && <p role="status" className="text-sm text-white/75 mt-4">{status}
                {lyricsEndpoint && status!=='Looking for lyrics…' && <button className="ml-3 text-white underline" onClick={()=>retry(n=>n+1)}>Retry</button>}
              </p>}
              <div className="flex flex-wrap items-center gap-3 py-4 text-sm text-white">
                <label className="rounded-full bg-white/10 text-white px-4 py-2">
                  {local.length ? 'Replace file' : 'Import file'}
                  <input className="sr-only" type="file" aria-label="Import LRC or TXT" onChange={e=>{
                    const file=e.target.files?.[0];
                    e.target.value='';
                    if(file) void load(file);
                  }}/>
                </label>
                <button onClick={()=>{pending.current++;setError('');setDraft(draft===null?'':null);}}>{draft===null?'Paste lyrics':'Cancel'}</button>
                {draft===null && local.length>0 && <button onClick={remove}>Remove</button>}
                {timed && !follow && <button onClick={()=>setFollow(true)}>Follow song</button>}
              </div>
              {draft!==null && <div>
                <textarea value={draft} onChange={e=>setDraft(e.target.value)} placeholder="Paste plain text or timestamped LRC" className="w-full rounded-xl p-3 h-32 bg-zinc-800 text-white" />
                <button disabled={!draft.trim()} className="rounded-full px-4 py-2 text-white bg-zinc-700 disabled:opacity-50" onClick={()=>save(draft)}>Save lyrics</button>
              </div>}
              {error && <p role="alert" className="text-red-300">{error}</p>}
            </div>
            <div ref={viewport} className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-32" onTouchMove={()=>setFollow(false)} onWheel={()=>setFollow(false)}>
              {!lines.length && draft===null && <p className="text-white/60 text-sm">Optional LRC or TXT imports stay on this device for your MuMu profile.</p>}
              {lines.map((line,i)=>line.at===null
                ? <p key={i} className="text-lg text-white/80 my-3">{line.text}</p>
                : <button key={i} ref={i===active?activeLine:null} aria-current={i===active}
                    className={'block w-full py-3 text-left text-xl font-bold '+(i===active?'text-white':'text-white/45')}
                    onClick={()=>{seek(line.at!);setFollow(true);}}>{line.text}</button>)}
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>;
}
