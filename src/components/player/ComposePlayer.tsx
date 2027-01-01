import { PlayerGlass } from './PlayerGlass';
import {Capacitor, registerPlugin, type PluginListenerHandle} from '@capacitor/core';
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {audio, subscribeEngine} from '../../playback/transport';
import {usePlayer} from '../../hooks/usePlayer';
import {usePlayerTime} from '../../contexts/PlayerContext';
import {useAuth} from '../../hooks/useAuth';
import {useSync} from '../../contexts/SyncContext';
import {useAccentTheme} from '../../contexts/AccentThemeContext';
import {useMyPlaylists, useAddSongToPlaylist, useCreatePlaylist, useFavoriteSongIds, useToggleFavorite} from '../../hooks/usePlaylists';
import {useTrackLyrics} from '../../hooks/useTrackLyrics';
import {extractYTVideoId} from '../../services/ytmusicClient';
import {resolveCover} from '../../utils/formatTime';
import type {Song} from '../../types/music';

type Action = {owner:string;track:string;revision:string;action:string;value:string};
type Update = (op:string,fields?:Record<string,unknown>)=>void;
const ui = registerPlugin<{
  update(fields:Record<string,unknown>):Promise<void>;
  addListener(event:'action',callback:(event:Action)=>void):Promise<PluginListenerHandle>;
}>('PlayerUi');
export const hasCompose = Capacitor.getPlatform()==='android' && Capacitor.isPluginAvailable('PlayerUi');

// Media3 ticks stay native. Only browser fallback sends individual progress updates.
function Clock({id,update}:{id:string;update:Update}) {
  const load = useSyncExternalStore(subscribeEngine,()=>audio.loadToken);
  useEffect(()=>{ if (load) update('clock',{id,load}); },[id,load,update]);
  return load ? null : <WebClock id={id} update={update}/>;
}

function WebClock({id,update}:{id:string;update:Update}) {
  const {currentTime,duration} = usePlayerTime();
  useEffect(()=>update('clock',{id,time:currentTime,duration}),[id,currentTime,duration,update]);
  return null;
}

function Lines({song,userId,update,command}:{
  song:Song;userId:string;update:Update;command:React.MutableRefObject<(event:Action)=>void>;
}) {
  const {duration} = usePlayerTime();
  const storageKey='mumu:lyrics:'+userId+':'+(extractYTVideoId(song.audio_url)||song.id);
  const {lines,status,retry} = useTrackLyrics(
    storageKey,true,song.title,song.artist?.name || 'Unknown Artist',duration || song.duration || 0);
  command.current=({action})=>{
    if (action==='retry') retry(n=>n+1);
  };
  useEffect(()=>update('lyrics',{id:song.id,lines,status}),
    [song.id,lines,status,update]);
  return null;
}

export function ComposePlayer({onFailure}:{onFailure:()=>void}) {
  const player=usePlayer();
  const {user}=useAuth();
  const {connectedFriend,leaveSession,syncStatus}=useSync();
  const {accentHex}=useAccentTheme();
  const {data:favoriteIds}=useFavoriteSongIds(user?.id);
  const toggleFavorite=useToggleFavorite(user?.id);
  const {data:playlists}=useMyPlaylists(user?.id);
  const add=useAddSongToPlaylist(user?.id);
  const create=useCreatePlaylist(user?.id);
  const song=player.currentSong!;
  const [owner]=useState(()=>crypto.randomUUID());
  const [ready,setReady]=useState(false);
  const [showLyrics,setShowLyrics]=useState(false);
  const slot=useRef<HTMLDivElement>(null);
  const action=useRef<(e:Action)=>void>(()=>{});
  const lyrics=useRef<(e:Action)=>void>(()=>{});
  const failure=useRef(onFailure);
  failure.current=onFailure;
  const update=useCallback<Update>((op,fields={})=>{
    void ui.update({...fields,op,owner}).catch(()=>failure.current());
  },[owner]);
  const friend=connectedFriend?.display_name || connectedFriend?.username || '';
  const revision=useMemo(()=>crypto.randomUUID(),[player.queue,player.currentIndex]);
  const favorite=!!favoriteIds?.has(song.id);

  action.current=event=>{
    const {track,action,value}=event;
    if (track!==song.id || event.owner!==owner) return;
    const index=Number(value);
    switch(action) {
      case 'toggle': return player.togglePlay();
      case 'next': return player.next();
      case 'prev': return player.prev();
      case 'seek': if (Number.isFinite(index) && index>=0) player.seek(index); return;
      case 'repeat': return player.toggleRepeat();
      case 'shuffle': return player.toggleShuffle();
      case 'leave': void leaveSession().catch(()=>update('message',{text:'Could not leave session'})); return;
      case 'favorite':
        if (!toggleFavorite.isPending) toggleFavorite.mutate({song},{
          onError:()=>update('message',{text:'Could not update favorites'})
        });
        return;
      case 'lyrics': setShowLyrics(value==='true'); return;
      case 'retry': return lyrics.current(event);
      case 'create': case 'add': {
        if (!value || add.isPending || create.isPending) return;
        void (async()=>{
          const playlistId=action==='create' ? (await create.mutateAsync({name:value,isPublic:false})).id : value;
          await add.mutateAsync({playlistId,song});
          update('message',{text:'Added to playlist'});
        })().catch(()=>update('message',{text:'Could not add this track to the playlist'}));
        return;
      }
    }
    if (revision!==event.revision) return;
    if (action==='clear') player.clearQueue();
    if (action==='jump' && player.queue[index]) player.playQueue(player.queue,index);
    if (action==='remove' && player.queue[index]) player.removeFromQueue(index);
    if (action==='move') {
      const [from,to]=value.split(',').map(Number);
      const reordered=[...player.queue];
      if (!reordered[from] || !reordered[to]) return;
      reordered.splice(to,0,...reordered.splice(from,1));
      player.reorderQueue(reordered);
    }
  };

  useEffect(()=>{
    let alive=true;
    const listener=ui.addListener('action',event=>{ if (alive) action.current(event); });
    void listener.then(async()=>{
      if (!alive) return;
      await ui.update({op:'attach',owner});
      if (alive) setReady(true);
    }).catch(()=>{ if (alive) failure.current(); });
    return ()=>{
      alive=false;
      void listener.then(handle=>handle.remove()).catch(()=>{});
      void ui.update({op:'detach',owner}).catch(()=>{});
    };
  },[owner]);

  useLayoutEffect(()=>{
    if (!ready) return;
    update('state',{revision,index:player.currentIndex,playing:player.isPlaying,loading:player.isLoadingTrack,
      shuffle:player.isShuffle,repeat:player.repeatMode,error:player.playbackError||'',accent:accentHex,
      favorite,friend,syncStatus,queue:player.queue.map(t=>({id:t.id,title:t.title,artist:t.artist?.name||'Unknown Artist',art:resolveCover(t)||''})),
      playlists:playlists?.filter(t=>!t.is_system).map(({id,name})=>({id,name}))||[]});
  },[ready,update,revision,player.queue,player.currentIndex,player.isPlaying,player.isLoadingTrack,player.isShuffle,player.repeatMode,
    player.playbackError,accentHex,favorite,friend,syncStatus,playlists]);

  useEffect(()=>{
    const host=slot.current;
    if (!host || !ready) return;
    let frame=0,previous='';
    function measure() {
      frame=0;
      if (!host?.isConnected) return;
      const {left,top,width,height}=host.getBoundingClientRect();
      const visible=document.elementFromPoint(left+width/2,top+height/2)===host;
      const bounds={left,top,width,height,viewport:window.innerWidth,visible};
      const key=JSON.stringify(bounds);
      if (key!==previous) { previous=key; update('layout',bounds); }
    }
    const schedule=()=>{if (!frame) frame=requestAnimationFrame(measure);};
    const size=new ResizeObserver(schedule);
    size.observe(host);
    if (host.parentElement) size.observe(host.parentElement);
    const overlay=new MutationObserver(schedule);
    overlay.observe(document.body,{childList:true,subtree:true});
    window.addEventListener('resize',schedule);
    window.visualViewport?.addEventListener('resize',schedule);
    schedule();
    return ()=>{
      size.disconnect();
      overlay.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener('resize',schedule);
      window.visualViewport?.removeEventListener('resize',schedule);
    };
  },[ready,update]);

  return <>
    <div ref={slot} data-native-player="" className="relative w-[92%]" style={{height:friend?112:66}} aria-hidden="true">
      <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[66px]">
        <PlayerGlass cover={resolveCover(song)}/>
      </div>
    </div>
    {ready && <Clock id={song.id} update={update}/>}
    {ready && showLyrics && user && <Lines key={user.id+':'+song.id} song={song} userId={user.id} update={update} command={lyrics}/>}
  </>;
}
