import {useEffect, useRef, useState} from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { ChevronDown } from 'lucide-react';
import { useAuth } from '../../hooks/useAuth';
import { usePlayer } from '../../hooks/usePlayer';
import { extractYTVideoId } from '../../services/ytmusicClient';

type Line = {at:number|null;text:string};
function parseLyrics(raw:string):Line[] {
  const rows = raw.replace(/^\uFEFF/,'').split(/\r?\n/);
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
  currentTime?:number;streamingUrl?:string|null;trackId:string};

export function LyricsSheet(props:Props) {
  const {user} = useAuth();
  const id = extractYTVideoId(props.streamingUrl) || props.trackId;
  if (!user) return null;
  const storageKey = 'mumu:lyrics:'+user.id+':'+id;
  return <LocalLyrics key={storageKey} {...props} storageKey={storageKey}/>;
}

function LocalLyrics({open,onClose,title,artistName,accentRgb,currentTime=0,storageKey}:Props & {storageKey:string}) {
  const {seek} = usePlayer();
  const [lines,setLines] = useState<Line[]>(()=>{
    try { return parseLyrics(localStorage.getItem(storageKey) || ''); } catch { return []; }
  });
  const [error,setError] = useState('');
  const [follow,setFollow] = useState(true);
  const activeLine = useRef<HTMLButtonElement>(null);
  const pending = useRef(0);
  useEffect(()=>()=>{pending.current++;},[]);
  const timed = lines[0]?.at != null;
  const active = timed ? lines.reduce((index,line,i)=>line.at!<=currentTime?i:index,-1) : -1;
  useEffect(()=>{
    if (open && follow) activeLine.current?.scrollIntoView({block:'center',behavior:'smooth'});
  },[open,follow,active,lines]);

  async function load(file:File) {
    const request = ++pending.current;
    try {
      if (file.size>200000) return setError('Choose a text file under 200 KB.');
      const raw = await file.text();
      if (request!==pending.current) return;
      const parsed = parseLyrics(raw);
      if (!parsed.length || parsed.length>3000 || raw.includes('\0')) return setError('Choose a valid LRC or plain text file.');
      localStorage.setItem(storageKey,raw);
      setLines(parsed);
      setFollow(true);
      setError('');
    } catch { setError('Could not save lyrics. Check available storage.'); }
  }
  function remove() {
    pending.current++;
    try {
      localStorage.removeItem(storageKey);
      setLines([]);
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
              <button onClick={onClose} className="p-2 -ml-2 active:scale-90 transition-transform">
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
              <div className="flex gap-4 py-4 text-sm">
                <label className="rounded-full bg-white text-black font-semibold px-4 py-2">
                  {lines.length ? 'Replace file' : 'Import lyrics'}
                  <input className="sr-only" type="file" accept=".lrc,.txt,text/plain" onChange={e=>{
                    const file=e.target.files?.[0];
                    e.target.value='';
                    if(file) void load(file);
                  }}/>
                </label>
                {lines.length>0 && <button onClick={remove}>Remove</button>}
                {timed && !follow && <button onClick={()=>setFollow(true)}>Follow song</button>}
              </div>
              {error && <p role="alert" className="text-red-300">{error}</p>}
            </div>
            <div className="flex-1 overflow-y-auto px-6 pb-32" onTouchMove={()=>setFollow(false)} onWheel={()=>setFollow(false)}>
              {!lines.length && <p className="text-white/60 text-sm">Choose your own timed .lrc or plain .txt file. Lyrics stay on this device for your MuMu profile.</p>}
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
