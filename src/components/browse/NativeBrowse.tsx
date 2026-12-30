import {useLocation,useNavigate} from 'react-router-dom';
import {extractYTVideoId} from '../../services/ytmusicClient';
import {Capacitor,registerPlugin,type PluginListenerHandle} from '@capacitor/core';
import {useLayoutEffect,useMemo,useRef,useState,type ReactNode} from 'react';
import {useAccentTheme} from '../../contexts/AccentThemeContext';
import {usePlayer} from '../../hooks/usePlayer';
import {useAuth} from '../../hooks/useAuth';
import {useMyPlaylists,useAddSongToPlaylist,useFavoriteSongIds,useToggleFavorite} from '../../hooks/usePlaylists';
import {resolveCover} from '../../utils/formatTime';
import type {Song} from '../../types/music';

type IconName='sync'|'alerts'|'edit'|'remove'|'settings'|'new'|'refresh'|'fill';
type Command = {label:string;icon?:IconName;badge?:boolean;run?:()=>void;selected?:boolean};
export const button=(label:string,run?:()=>void,selected=false):Command=>({label,run,selected});
export const iconButton=(icon:IconName,label:string,run:()=>void,badge=false):Command=>({icon,label,run,badge});
export type Entry = {
  id:string; title:string; subtitle?:string; art?:string|null; artist?:boolean; videoId?:string|null;
  run:()=>void; commands?:Command[]; track?:Song; busy?:boolean; duration?:string;
};
export const track=(song:Song,run:()=>void,commands?:Command[]):Entry=>({
  id:song.id,title:song.title,subtitle:song.artist?.name,art:resolveCover(song),videoId:extractYTVideoId(song.audio_url),run,track:song,commands,
});
export type Preference = {
  icon:'quality'|'cache'|'clear'|'music'|'advanced'|'update'|'delete'|'favorites'|'playlists'|'listen'|'logout';
  title:string; subtitle?:string; value?:string; checked?:boolean; fraction?:number;
  choices?:Command[]; run?:()=>void;
};
export type Section = {
  preferences?:Preference[];
  title?:string; note?:string; action?:Command; buttons?:Command[];
  type?:'people'|'rail'|'cards'|'release'|'history'|'list'; rows?:number; items?:Entry[];
};
export type Page = {
  key:string; back?:()=>void; title?:string; overline?:string; buttons?:Command[]; tabs?:Command[];
  query?:{value:string;hint:string;change:(s:string)=>void;submit?:(s:string)=>void};
  identity?:{name:string;handle:string;photo:string;bio?:string|null;edit:()=>void; draftName:string; busy:boolean; error?:string|null; save:(value:string)=>void; upload:(value:string)=>void; dismiss:()=>void; editing:boolean};
  hero?:{alternate?:string|null;back?:()=>void;artist?:boolean;art?:string|null;title:string;subtitle:string;description?:string;buttons:Command[]};
  sections:Section[]; loading?:boolean; refresh?:()=>void; refreshing?:boolean;
};
type Event = {owner:string;revision:string;index:number;value:string;input?:boolean};
const native=registerPlugin<{
  update(fields:Record<string,unknown>):Promise<void>;
  addListener(name:'action',listener:(e:Event)=>void):Promise<PluginListenerHandle>;
}>('BrowseUi');
export const supportsNativeBrowse=Capacitor.getPlatform()==='android' && Capacitor.isPluginAvailable('BrowseUi');

export function NativeBrowse({page,children,blocked=false}:{page:Page;children:()=>ReactNode;blocked?:boolean}) {
  const [failed,setFailed]=useState(false);
  return !supportsNativeBrowse || failed ? <>{children()}</> :
    <Surface page={page} blocked={blocked} fail={()=>setFailed(true)}/>;
}

// Give adjacent native routes one frame to transfer the same Compose host.
// A web-only route still gets its footer back without waiting for a new owner.
let pendingDetach: {owner:string;timer:number}|undefined;
function Surface({page,blocked,fail}:{page:Page;blocked:boolean;fail:()=>void}) {
  const {user}=useAuth();
  const navigate=useNavigate();
  const {pathname}=useLocation();
  const {currentSong,isPlaying,playNext,addToQueue}=usePlayer();
  const {accentHex}=useAccentTheme();
  const {data:lists=[]}=useMyPlaylists(user?.id);
  const {data:stars}=useFavoriteSongIds(user?.id);
  const add=useAddSongToPlaylist(user?.id);
  const star=useToggleFavorite(user?.id);
  const ownsFooter=useRef(false);
  const slot=useRef<HTMLDivElement>(null);
  const [owner]=useState(()=>crypto.randomUUID());
  const [ready,setReady]=useState(0);
  const actions:Array<(value:string)=>void>=[];
  // Never send Song objects, playback URLs, account tokens or executable code.
  const payload=JSON.stringify({...page,accent:accentHex,route:pathname,
    playlists:lists.filter(p=>!p.is_system).map(p=>({id:p.id,title:p.name}))},(key,value)=>{
    if(key==='track'){
      const song:Song=value;
      return {starred:stars?.has(song.id)??false,
        favorite:()=>star.mutate({song},{onError:()=>alert('Could not update favorites')}),
        next:()=>playNext(song),queue:()=>addToQueue(song),
        add:(playlistId:string)=>add.mutate({song,playlistId},{onError:()=>alert('Could not add song')})};
    }
    if(typeof value==='function') return actions.push(value)-1;
    return value??undefined;
  });
  const revision=useMemo(()=>crypto.randomUUID(),[payload]);
  const state=useRef({actions,revision,blocked,fail,page,payload,navigate});
  useLayoutEffect(()=>{state.current={actions,revision,blocked,fail,page,payload,navigate};});
  useLayoutEffect(()=>{
    const host=slot.current!;
    const footer=document.querySelector<HTMLElement>('[data-player-footer]');
    const nav=footer?.querySelector('nav');
    let alive=true,frame=0,previous='';
    function error(){if(alive) state.current.fail();}
    const listener=native.addListener('action',event=>{
      const latest=state.current;
      if(!alive || event.owner!==owner || latest.blocked) return;
      if(event.index===-1 && !event.input && ['/','/search','/library','/profile'].includes(event.value)){
        latest.navigate(event.value);
        return;
      }
      // Fast typing may outrun the previous result set. Only result actions need a matching revision.
      if(event.input) return latest.page.query?.change(event.value);
      if(event.revision===latest.revision) latest.actions[event.index]?.(event.value);
    });
    function layout(attach=false){
      frame=0;
      if(!alive || !host.isConnected) return;
      const {top,left,width,height}=host.getBoundingClientRect();
      const h=Math.max(0,Math.min(height,(footer?.getBoundingClientRect().top??innerHeight)-top));
      const visible=h>0 && document.elementFromPoint(left+width/2,top+h/2)===host;
      const bar=nav?.getBoundingClientRect();
      const player=footer?.querySelector('[data-native-player]')?.getBoundingClientRect();
      // Use the measured slots, including gesture insets. A fallback web player
      // still needs the original unobstructed WebView footer.
      const floating=!!bar && bar.height>0 && (!!player || footer?.firstElementChild===nav);
      ownsFooter.current=floating && visible;
      if(nav) nav.inert=ownsFooter.current && !state.current.blocked;
      const bounds={top,left,width,height:floating?height:h,viewport:innerWidth,visible,
        inset:floating?height-h:0,navBottom:floating?top+height-bar.bottom:0,
        playerBottom:floating && player?top+height-player.bottom:0};
      const key=JSON.stringify(bounds);
      if(attach){
        if(pendingDetach) window.clearTimeout(pendingDetach.timer);
        pendingDetach=undefined;
        previous=key;
        const {payload,revision,blocked}=state.current;
        return native.update({op:'attach',owner,...bounds,payload,revision,blocked});
      }
      if(key!==previous){previous=key;void native.update({op:'layout',owner,...bounds}).catch(error);}
    }
    const schedule=()=>{if(!frame) frame=requestAnimationFrame(()=>layout());};
    const resize=new ResizeObserver(schedule);
    const overlays=new MutationObserver(schedule);
    void listener.then(async()=>{
      if(!alive) return;
      await layout(true);
      if(!alive) return;
      setReady(n=>n+1);
      resize.observe(host);
      if(footer) resize.observe(footer);
      if(nav) resize.observe(nav);
      overlays.observe(document.body,{subtree:true,childList:true});
      window.addEventListener('resize',schedule);
      window.visualViewport?.addEventListener('resize',schedule);
      layout();
    }).catch(error);
    return ()=>{
      alive=false;
      if(nav) nav.inert=false;
      resize.disconnect();overlays.disconnect();cancelAnimationFrame(frame);
      window.removeEventListener('resize',schedule);
      window.visualViewport?.removeEventListener('resize',schedule);
      void listener.then(handle=>handle.remove()).catch(()=>{});
      if(pendingDetach) {
        window.clearTimeout(pendingDetach.timer);
        void native.update({op:'detach',owner:pendingDetach.owner}).catch(()=>{});
      }
      pendingDetach={owner,timer:window.setTimeout(()=>{
        pendingDetach=undefined;
        void native.update({op:'detach',owner}).catch(()=>{});
      },32)};
    };
  },[owner]);
  useLayoutEffect(()=>{
    const nav=document.querySelector<HTMLElement>('[data-player-footer] nav');
    if(ownsFooter.current && nav) nav.inert=!blocked;
    if(ready) void native.update({op:'state',owner,revision,payload,blocked}).catch(()=>state.current.fail());
  },[owner,ready,revision,payload,blocked]);
  useLayoutEffect(()=>{
    if(ready) void native.update({op:'playback',owner,current:currentSong?.id??'',playing:isPlaying}).catch(()=>state.current.fail());
  },[owner,ready,currentSong?.id,isPlaying]);
  return <div ref={slot} className="fixed left-[env(safe-area-inset-left,0px)] right-[env(safe-area-inset-right,0px)] bottom-0 top-[env(safe-area-inset-top,0px)] bg-black"/>;
}
