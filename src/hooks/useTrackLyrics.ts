import {useEffect, useState} from 'react';
import {useLyricsProvider} from './useLyricsProvider';
import {lookupLyrics, lrclib, customEndpoint, LyricsRateLimit} from '../services/lyricsLookup';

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

export function useTrackLyrics(userId:string,storageKey:string,open:boolean,title:string,artistName:string,duration:number) {
  const {provider,selectProvider} = useLyricsProvider(userId);
  const lyricsEndpoint = provider==='lrclib' ? lrclib : provider==='custom' ? customEndpoint : undefined;
  const [lines,setLines] = useState<Line[]>([]);
  const [status,setStatus] = useState('');
  const [attempt,retry] = useState(0);

  useEffect(()=>{
    if (!open) return;
    setLines([]);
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
        setLines(parsed);
        setStatus('');
      } else setStatus('No matching lyrics for this recording.');
    }).catch(reason=>{
      if (!controller.signal.aborted) setStatus(reason instanceof LyricsRateLimit ? reason.message : 'Could not reach the lyrics service.');
    }).finally(()=>window.clearTimeout(timer));
    return ()=>{controller.abort();window.clearTimeout(timer);};
  },[open,storageKey,title,artistName,duration,attempt,lyricsEndpoint]);
  return {provider,selectProvider,lyricsEndpoint,lines,status,retry};
}
