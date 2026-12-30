import { androidData, connect, data, profile } from '../services/nativeData';
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { audio } from '../playback/transport';
import { usePlayer } from '../hooks/usePlayer';
import { useAuth } from '../hooks/useAuth';
import { enqueue, reconcile } from '../services/listeningQueue';
import { extractYTVideoId } from '../services/ytmusicClient';
import type { Song } from '../types/music';

export type Listen = {video_id:string; artist:string; plays:number; last_play:string; song?: Song; days?: Record<string,number>};
function legacyHistory(id:string): Listen[] {
  try { return JSON.parse(localStorage.getItem('mumu:listens:'+id) || '[]'); }
  catch { return []; }
}
export async function historyFor(id:string):Promise<Listen[]> {
  if (await connect(id)) return (await profile<{items:Listen[]}>(id,'history')).items;
  return legacyHistory(id);
}
export function ListeningHistory() {
  const {user} = useAuth();
  const {currentSong} = usePlayer();
  const cache = useQueryClient();
  const owner = useRef<{song:string;account:string} | null>(null);
  useEffect(()=>{
    if (!user) return;
    const controller = new AbortController();
    const listener = androidData && data.addListener('historyChanged',({account})=>{
      if (account===user.id) void cache.invalidateQueries({queryKey:['listens',account]});
    });
    const flush = async () => {
      if (await connect(user.id) || controller.signal.aborted) return;
      if (await reconcile(user.id,controller.signal) && !controller.signal.aborted)
        void cache.invalidateQueries({queryKey:['home',user.id]});
    };
    const resume = () => {
      if (document.hidden) return;
      void flush();
      void cache.invalidateQueries({queryKey:['home',user.id]});
    };
    void flush();
    const timer = window.setInterval(flush,120000);
    window.addEventListener('online',resume);
    window.addEventListener('mumu-listened',flush);
    document.addEventListener('visibilitychange',resume);
    return () => {
      controller.abort();
      if (listener) void listener.then(h=>h.remove());
      window.clearInterval(timer);
      window.removeEventListener('online',resume);
      window.removeEventListener('mumu-listened',flush);
      document.removeEventListener('visibilitychange',resume);
    };
  },[user?.id,cache]);
  useEffect(() => {
    const videoId = extractYTVideoId(currentSong?.audio_url);
    if (!currentSong) owner.current = null;
    if (!user || !currentSong || !videoId) return;
    // Do not assign an already playing track to a newly signed-in profile.
    if (owner.current?.song === currentSong.id && owner.current.account !== user.id) return;
    owner.current = {song:currentSong.id,account:user.id};
    const song = currentSong;
    let previous = audio.currentTime, heard = 0, saved = 0;
    const day = new Date().toISOString().slice(0,10);
    let native = false;
    void connect(user.id).then(ready=>{native=ready;});
    function progress() {
      if (native && audio.native) return;
      const delta = audio.currentTime - previous;
      previous = audio.currentTime;
      if (!audio.paused && !audio.seeking && delta > 0 && delta < 2) heard += delta;
      else return;
      if (heard < Math.min(20,(audio.duration || 60)/2)) return;
      if (saved && heard - saved < 30) return;
      const first = saved === 0;
      if (native) {
        void profile(user.id,'record',{video:videoId,song,seconds:Math.round(heard-saved),first}).catch(console.warn);
        saved = heard;
        return;
      }
      const artist = song.artist?.name || '';
      const list = legacyHistory(user.id);
      const old = list.find(it=>it.video_id===videoId);
      const plays = (old?.plays || 0)+(first ? 1 : 0);
      const days = {...old?.days};
      days[day] = Math.round((days[day] || 0)+heard-saved);
      saved = heard;
      for (const date of Object.keys(days)) if (Date.now()-Date.parse(date)>90*86400000) delete days[date];
      const entry = {days,video_id:videoId,artist,plays,last_play:new Date().toISOString(),song};
      try {
        localStorage.setItem('mumu:listens:'+user.id, JSON.stringify([entry,...list.filter(it=>it.video_id!==videoId)].slice(0,150)));
      } catch { /* Server history can still work without local space. */ }
      cache.setQueryData(['listens',user.id],legacyHistory(user.id));
      if (!first) return;
      try {
        enqueue(user.id,videoId!,artist);
        window.dispatchEvent(new Event('mumu-listened'));
      } catch { console.warn('Listening queue storage unavailable'); }
    }
    audio.addEventListener('timeupdate',progress);
    return ()=>audio.removeEventListener('timeupdate',progress);
  },[currentSong?.id,user?.id,cache]);
  return null;
}
