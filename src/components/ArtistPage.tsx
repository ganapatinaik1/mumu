import {NativeBrowse,button,track,type Section} from './browse/NativeBrowse';
import {shelves,collectionEntry} from './browse/shelves';
import { CoverImage } from './common/CoverImage';
import { useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowLeft, ChevronRight, Disc3, Ellipsis, Headphones, Info, Music2, Pause, Play, Shuffle } from 'lucide-react';
import { useAuth } from '../hooks/useAuth';
import { useMyPlaylists } from '../hooks/usePlaylists';
import { usePlayer } from '../hooks/usePlayer';
import type { BrowseItem, BrowsePageResult, Shelf } from '../services/ytBrowse';
import type { Song } from '../types/music';
import { DiscoveryShelf } from './DiscoveryShelf';
import { AccentRail, AccentRow } from './songs/AccentList';
import { SongActionMenu } from './common/SongActionMenu';

interface ArtistProps {
  title:string;
  cover:string|null;
  alternate?:string|null;
  data:BrowsePageResult;
  tracks:Song[];
  items:BrowseItem[];
  onStart:(index?:number,shuffle?:boolean)=>void;
  onRetry:()=>void;
}

// Only call a release new when the provider explicitly presents it that way.
function releaseSpotlight(sections:Shelf[]) {
  const isAlbum=(item:BrowseItem)=>item.type==='album' && !!item.id;
  for (const section of sections) {
    if (!/\b(new|latest) releases?\b/i.test(section.title)) continue;
    const item=section.items.find(isAlbum);
    if (item) return {item,label:'New release'};
  }
  const albums=sections.filter(s=>!/appears on|featured on|related/i.test(s.title))
    .flatMap(s=>s.items.filter(isAlbum));
  const item=albums.sort((a,b)=>(Number(b.year)||0)-(Number(a.year)||0))[0];
  return item ? {item,label:'Featured release'} : undefined;
}

const pill='inline-flex items-center justify-center gap-2 min-h-11 rounded-full px-[clamp(8px,3vw,16px)] text-[13px] font-semibold transition-transform active:scale-95';
const darkPill=pill+' bg-black/65 border border-white/10 backdrop-blur-md';

export function ArtistPage({title,cover,alternate,data,tracks,items,onStart,onRetry}:ArtistProps) {
  const navigate=useNavigate();
  const {user}=useAuth();
  const {data:playlists=[]}=useMyPlaylists(user?.id);
  const {currentSong,isPlaying,togglePlay,playNext,addToQueue}=usePlayer();
  const about=useRef<HTMLDetailsElement>(null);
  const releases=useRef<HTMLElement>(null);
  const sections=data.sections ?? [];
  const spotlight=releaseSpotlight(sections);
  const release=spotlight?.item;
  const count=data.subtitle?.trim();
  const firstSelected=tracks.length>0 && currentSong?.id===tracks[0].id;
  const playingFirst=firstSelected && isPlaying;
  const rows=tracks.length===3 ? 2 : tracks.length===2 ? 1 : 3;
  const userPlaylists=playlists.filter(p=>!p.is_system);
  function showAbout() {
    if (!about.current) return;
    about.current.open=true;
    about.current.scrollIntoView({behavior:'smooth',block:'start'});
  }

  const open=(item:BrowseItem)=>navigate('/'+(item.type==='playlist'?'ytplaylist':item.type)+'/'+encodeURIComponent(item.id),{state:{item}});
  const nativeSections:Section[]=[];
  if(release) nativeSections.push({title:spotlight.label,type:'release',items:[collectionEntry(release,open)]});
  nativeSections.push({title:'Popular tracks',type:tracks.length>1?'rail':'list',rows,
    action:tracks.length?undefined:button('Retry',onRetry),
    items:tracks.map((song,i)=>{
      const albumId=items[i].album?.id;
      return {...track(song,()=>currentSong?.id===song.id ? togglePlay() : onStart(i),
        albumId?[button('Go to album',()=>navigate('/album/'+encodeURIComponent(albumId)))]:[]),
        subtitle:(items[i].explicit?'E · ':'')+(items[i].artists?.map(a=>a.name).join(', ') || title)};
    })});
  nativeSections.push(...shelves(sections.map(s=>({...s,items:s.items.filter(it=>it.id!==release?.id)})),open));
  return <NativeBrowse page={{key:'artist:'+data.artist?.id,hero:{artist:true,back:()=>navigate(-1),
    title,art:cover || alternate,alternate,subtitle:count || (tracks.length?tracks.length+' tracks':'Artist'),
    description:data.description,buttons:tracks.length?[
      button(playingFirst?'Pause':'Listen',()=>firstSelected ? togglePlay() : onStart(),true),
      button('Shuffle',()=>onStart(0,true))]:[]},sections:nativeSections}}>{()=>(
  <div className="min-h-screen [--gutter:1.25rem] bg-[#0b0b0c] text-white pb-28">
    <header className="relative isolate flex min-h-[clamp(300px,42svh,470px)] flex-col justify-end overflow-hidden bg-zinc-800">
      <CoverImage src={cover} alternate={alternate} alt="" fetchPriority="high"
        className="absolute inset-0 -z-20 size-full object-cover object-[center_30%] grayscale"
        fallback={<div className="absolute inset-0 -z-20 grid place-items-center bg-gradient-to-br from-zinc-600 to-zinc-950">
          <Music2 className="size-28 -translate-y-10 text-white/20"/>
        </div>}/>
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(0,0,0,.09),rgba(0,0,0,.1)_30%,rgba(0,0,0,.64)_67%,#0b0b0c_100%)]"/>
      <div className="pt-safe mb-auto">
        <button aria-label="Back" onClick={()=>navigate(-1)}
          className="ml-5 mt-3 grid size-10 place-items-center rounded-full bg-black/35 backdrop-blur-md active:scale-95">
          <ArrowLeft className="size-5"/>
        </button>
      </div>
      <div className="px-5 pb-2 pt-10">
        <h1 className="break-words text-[32px] leading-[1.1] tracking-tight font-bold drop-shadow-lg">{title}</h1>
        <p className="mt-2 flex items-center gap-2 text-sm font-medium text-white/70">
          {count || (tracks.length ? tracks.length+' tracks' : 'Artist')}
          {count && <Headphones className="size-4" aria-hidden="true"/>}
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          {tracks.length>0 && <>
            <button className={pill+' bg-white text-black'} onClick={()=>firstSelected ? togglePlay() : onStart()}>
              {playingFirst ? <Pause className="size-4 fill-current"/> : <Play className="size-4 fill-current"/>}
              {playingFirst?'Pause':'Listen'}
            </button>
            <button className={darkPill} onClick={()=>onStart(0,true)}><Shuffle className="size-4"/>Shuffle</button>
          </>}
          {data.description ? <button className={darkPill} onClick={showAbout}><Info className="size-4"/>About</button>
            : release && <button className={darkPill} onClick={()=>releases.current?.scrollIntoView({behavior:'smooth'})}>
              <Disc3 className="size-4"/>Releases</button>}
        </div>
      </div>
    </header>

    {release && <section ref={releases} className="mt-6 px-5 scroll-mt-4">
      <h2 className="mb-3 text-xl font-bold tracking-tight">{spotlight.label}</h2>
      <button className="flex items-center gap-3 rounded-2xl bg-white/[.055] p-3 w-full text-left active:bg-white/10"
        onClick={()=>navigate('/album/'+encodeURIComponent(release.id),{state:{item:release}})}>
        <span className="grid size-14 shrink-0 place-items-center rounded-lg overflow-hidden bg-zinc-800">
          {release.thumbnail ? <CoverImage className="size-full object-cover" src={release.thumbnail} alt=""/> : <Disc3/>}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block truncate text-[15px] font-semibold">{release.title}</span>
          <span className="block truncate text-[13px] text-white/55 mt-0.5">
            {[release.artists?.map(a=>a.name).join(', ')||title,release.year].filter(Boolean).join(' · ')}
          </span>
        </span>
        <ChevronRight className="mr-1 size-5 text-white/60"/>
      </button>
    </section>}

    <section className="px-5 mt-6">
      <h2 className="mb-3 text-xl font-bold tracking-tight">Popular tracks</h2>
      {tracks.length ? <AccentRail rows={rows}>
        {tracks.map((song,i)=>{
          const item=items[i];
          const current=currentSong?.id===song.id;
          const albumId=item.album?.id;
          return <AccentRow key={song.id} song={song} compact current={current} playing={isPlaying}
            subtitle={(item.explicit?'E · ':'')+(item.artists?.map(a=>a.name).join(', ') || title)}
            onPlay={()=>current ? togglePlay() : onStart(i)}>
            <SongActionMenu song={song} playlists={userPlaylists} onPlayNext={playNext} onAddToQueue={addToQueue}
              onOpenAlbum={albumId ? ()=>navigate('/album/'+encodeURIComponent(albumId)) : undefined}>
              <button aria-label={'Options for '+song.title} className="grid size-10 place-items-center rounded-full active:bg-black/10">
                <Ellipsis className="size-5"/>
              </button>
            </SongActionMenu>
          </AccentRow>;
        })}
      </AccentRail> : <button onClick={onRetry} className="text-sm text-zinc-400 py-3">No tracks loaded · Retry</button>}
    </section>

    {sections.map((s,i)=><DiscoveryShelf key={i} shelf={{...s,items:s.items.filter(item=>
      item.type!=='song' && !(item.type==='album' && item.id===release?.id && /\b(new|latest) releases?\b/i.test(s.title)))}}/>)}
    {data.description && <details ref={about} className="mx-5 mt-6 scroll-mt-5 text-white/65 text-sm leading-relaxed whitespace-pre-line">
      <summary className="text-white font-semibold text-base cursor-pointer mb-2">About {title}</summary>
      {data.description}
    </details>}
  </div>)}
    </NativeBrowse>;
}
