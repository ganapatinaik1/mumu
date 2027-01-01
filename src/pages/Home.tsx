import { NativeBrowse,button,iconButton,track,type Section } from '../components/browse/NativeBrowse';
import { shelves } from '../components/browse/shelves';
import { AccentRow, AccentRail } from '../components/songs/AccentList';
import { apiFetch } from '../services/api';
import React, { useState, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Users, MoreVertical, ListMusic, Library, Loader2 } from 'lucide-react';
import { motion } from 'framer-motion';
import { useAuth } from '../hooks/useAuth';
import { useRecentlyPlayed, SONGS_QUERY_KEY } from '../hooks/useSongs';
import { useFavoriteSongs, useMyPlaylists } from '../hooks/usePlaylists';
import { useFriendships } from '../hooks/useFriends';
import { usePlayer } from '../hooks/usePlayer';
import { useSync } from '../contexts/SyncContext';
import { useQueries, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { fetchYTMusicRecommended } from '../services/ytmusicClient';
import { DiscoveryShelf } from '../components/DiscoveryShelf';
import { historyFor, type Listen } from '../components/ListeningHistory';
import { extractYTVideoId } from '../services/ytmusicClient';
import { useBackDismiss } from '../hooks/useBackDismiss';
import { selectSeeds, quickPicks, rediscover } from '../services/taste';
import { songRadio, continuePage, feedSong, ytHomeFeed, ytBrowseSearch, ytArtistPage, type BrowseItem } from '../services/ytBrowse';
import { streamYTMusicTrack, type YTMusicResult } from '../services/songs';
import { CoverImage } from '../components/common/CoverImage';
import { getTimeGreeting } from '../utils/formatTime';
import { SongActionMenu } from '../components/common/SongActionMenu';
import type { Song } from '../types/music';



const VerticalList = ({children}:{children:React.ReactNode}) => <div className="flex flex-col gap-2">{children}</div>;

// ─── Home Page ───────────────────────────────────────────────────────────────
export const Home: React.FC = () => {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const scroller = React.useRef<HTMLDivElement>(null);
  const { data: serverRecent = [], isLoading: recentLoading } = useRecentlyPlayed(Boolean(user));
  const { data: myPlaylists = [], isLoading: playlistsLoading } = useMyPlaylists(user?.id);
  const {data: favorites = []} = useFavoriteSongs(user?.id);
  const { pendingRequests } = useSync();
  const { data: allFriendships = [] } = useFriendships(user?.id ?? '');
  const { playSong, currentSong, isPlaying, togglePlay, playNext, addToQueue } = usePlayer();

  const queryClient = useQueryClient();
  const { data: recommended = [], isLoading: recLoading } = useQuery({
    queryKey: ['ytmusic_recommended', user?.id],
    queryFn: fetchYTMusicRecommended,
    staleTime: 1000 * 60 * 15, gcTime: 3600000,
  });

  const [link, setLink] = useState<BrowseItem>();
  const feedQuery = useInfiniteQuery({
    queryKey: ['discovery',user?.id,link?.id,link?.params],
    initialPageParam:'',
    queryFn: async ({pageParam}) => {
      if (!pageParam) return ytHomeFeed(link);
      const more = await continuePage(pageParam);
      return {shelves:more.shelves ?? [],chips:[],cursor:more.cursor};
    },
    getNextPageParam: page=>page.cursor,
    staleTime: 600000, gcTime: 3600000,
    retry: false,
  });
  const homeShelves = feedQuery.data?.pages.flatMap(page=>page.shelves) ?? [];
  const {data: local = []} = useQuery({
    queryKey:['listens',user?.id], queryFn:()=>historyFor(user.id), staleTime:Infinity, gcTime:3600000,
  });
  const recentSongs = [...new Map([...local.flatMap(row=>row.song ? [row.song] : []), ...serverRecent]
    .map(song=>[extractYTVideoId(song.audio_url) ?? song.id,song])).values()];
  const [playFailed, setPlayFailed] = useState(false);
  const [loadingRecId, setLoadingRecId] = useState<string | null>(null);

  const handlePlayRecommended = useCallback(
    async (item: YTMusicResult) => {
      if (loadingRecId) return;
      setPlayFailed(false);
      setLoadingRecId(item.id);
      try {
        const song = await streamYTMusicTrack(item);
        queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
        playSong(song, [song]);
      } catch {
        setPlayFailed(true);
      } finally {
        setLoadingRecId(null);
      }
    },
    [loadingRecId, queryClient, playSong]
  );

  const [tab, setTab] = useState('For you');
  const {data: home} = useQuery({
    queryKey: ['home', user?.id],
    queryFn: () => apiFetch<{taste?:Listen[]; activity: {song_id:string; listens:number; last_play:string; liked_at:string}[]}>('/api/catalog/home'),
    staleTime: 60000, gcTime:3600000,
    refetchInterval: 300000,
    retry: false,
  });
  useBackDismiss(!!link || tab !== 'For you', () => link ? setLink(undefined) : setTab('For you'));
  const taste = new Map<string,Listen>();
  for (const entry of [...local,...(home?.taste ?? [])]) {
    const old = taste.get(entry.video_id);
    taste.set(entry.video_id,!old ? entry : {...entry, plays:Math.max(old.plays,entry.plays),
      last_play:Date.parse(old.last_play)>Date.parse(entry.last_play) ? old.last_play : entry.last_play});
  }
  const weights = new Map<string,number>();
  const boost = (artist:string,score:number) => {
    const name = artist.trim().toLowerCase();
    if (name && name !== 'unknown artist') weights.set(name,(weights.get(name) || 0)+score);
  };
  for (const row of taste.values()) {
    const days = Math.max(0,(Date.now()-Date.parse(row.last_play))/86400000);
    boost(row.artist,Math.log2(1+row.plays)/(1+days/21));
  }
  favorites.slice(0,30).forEach(song=>boost(song.artist?.name || '',0.4));
  serverRecent.slice(0,12).forEach((song,i)=>boost(song.artist?.name || '',1/(i+1)));
  const seed = [...weights].sort((a,b)=>b[1]-a[1])[0]?.[0];
  const {data: related} = useQuery({
    queryKey:['similar-artists',user.id,seed], enabled:!!seed && !link,
    queryFn:async()=>{
      const artists = (await ytBrowseSearch(seed!,'artists')).artist;
      const match = artists.find(it=>it.title.toLowerCase()===seed) || artists[0];
      if (!match) return [];
      const page = await ytArtistPage(match.id);
      return (page.sections ?? []).flatMap(s=>s.items.filter(i=>i.type==='artist' && i.id!==match.id));
    },staleTime:1800000, gcTime:3600000, retry:false,
  });
  const {data: community} = useQuery({
    queryKey:['community',user.id,seed],enabled:!!seed && !link,
    queryFn:async()=> (await ytBrowseSearch(seed!,'community')).playlist,
    staleTime:1800000, gcTime:3600000,retry:false,
  });
  const feed = homeShelves.flatMap(shelf => shelf.items.filter(item => item.type === 'song').map(feedSong));
  const known = new Map([...favorites, ...recentSongs, ...feed].map(song => [song.id, song]));
  const activity = home?.activity ?? [];
  const ranked = activity.flatMap(row => {
    const song = known.get(row.song_id);
    return song ? [{song, row}] : [];
  });
  const seeds = selectSeeds(local,home?.taste ?? [],[...serverRecent,...favorites]);
  const radios = useQueries({queries:seeds.map(videoId=>({
    queryKey:['radio',user.id,videoId],
    queryFn:()=>songRadio(videoId),
    enabled:!link && tab==='For you', staleTime:3600000, gcTime:7200000, retry:false,
  }))});
  const pool = [...known.values()];
  const fallback = recommended.map(item=>feedSong({
    type:'song', id:item.id, title:item.title, artists:[{name:item.artist,id:null}],
    duration:item.duration?.toString(), thumbnail:item.thumbnail,
  }));
  const picks = quickPicks(radios.map(r=>r.data || []),feed.length ? feed : fallback,recentSongs,weights);
  const repeat = [...new Map([...pool.filter(song=>(taste.get(extractYTVideoId(song.audio_url) || '')?.plays || 0)>1),
    ...ranked.filter(({row})=>row.listens>1).map(({song})=>song)].map(song=>[song.id,song])).values()];
  const forgotten = ranked.filter(({row}) => row.liked_at &&
    Date.now() - Date.parse(row.last_play || row.liked_at) > 14 * 86400000).map(({song}) => song);
  const section = (title: string, tracks: Song[], compact=false) => {
    const List = compact ? AccentRail : VerticalList;
    return tracks.length > 0 && (
    <section className="px-4 pt-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-extrabold tracking-tight text-white">{title}</h2>
        <button className="rounded-full px-3 py-1.5 text-xs font-bold border border-white/10 bg-zinc-800 text-white"
          onClick={() => playSong(tracks[0], tracks)}>Play all</button>
      </div>
      <List>
        {tracks.map(song => (
          <AccentRow key={song.id} song={song} compact={compact} current={currentSong?.id===song.id} playing={isPlaying}
            onPlay={()=>currentSong?.id===song.id ? togglePlay() : playSong(song,tracks)}>
            <SongActionMenu song={song} playlists={myPlaylists} onPlayNext={playNext} onAddToQueue={addToQueue}>
              <button aria-label="Song options" className="p-2"><MoreVertical className="size-5"/></button>
            </SongActionMenu>
          </AccentRow>
        ))}
      </List>
    </section>
    );
  };
  const greeting = getTimeGreeting();
  const displayName = (profile?.display_name || profile?.username || 'there');

  const unreadFriendRequests = allFriendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === user?.id
  ).length;
  const unread = pendingRequests.length + unreadFriendRequests;




  const [refreshing,setRefreshing]=useState(false);
  const refreshingNow=React.useRef(false);
  const pull=React.useRef<{x:number;y:number}|null>(null);
  async function refreshHome() {
    if(refreshingNow.current) return;
    refreshingNow.current=true;
    setRefreshing(true);
    const refresh=(name:string,...parts:unknown[])=>queryClient.refetchQueries({
      queryKey:[name,user.id,...parts],type:'active',exact:true,
    },{cancelRefetch:false});
    try {
      if(tab==='Library') await refresh('my_playlists');
      else if(tab==='Recent') await Promise.all([refresh('recently_played'),refresh('listens')]);
      else {
        const requests=[refresh('discovery',link?.id,link?.params)];
        if(!link) {
          requests.push(refresh('home'),refresh('ytmusic_recommended'),refresh('community',seed),refresh('similar-artists',seed));
          if(tab==='For you') requests.push(...seeds.slice(0,2).map(id=>refresh('radio',id)));
        }
        await Promise.all(requests);
      }
    } finally {refreshingNow.current=false;setRefreshing(false);}
  }
  const chips=(feedQuery.data?.pages[0]?.chips??[]).filter(chip=>!/^podcasts?$/i.test(chip.title.trim()))
    .map(chip=>button(chip.title,()=>setLink(chip)));
  if(link) chips.unshift(button('× '+link.title,()=>setLink(undefined),true));
  const sections:Section[]=[];
  const play=(song:Song,list:Song[])=>currentSong?.id===song.id ? togglePlay() : playSong(song,list);
  const open=(item:BrowseItem)=>{
    if(item.type==='link') setLink(item);
    else nav('/'+(item.type==='playlist'?'ytplaylist':item.type)+'/'+encodeURIComponent(item.id),{state:{item}});
  };
  function songsSection(title:string,list:Song[],rail=false) {
    if(list.length) sections.push({title,type:rail?'rail':'list',
      action:button('Play all',()=>playSong(list[0],list)),items:list.map(song=>track(song,()=>play(song,list)))});
  }
  if(tab==='Recent') {
    songsSection('Recently played',recentSongs);
    if(!recentSongs.length && !recentLoading) sections.push({note:'Songs you play will appear here.'});
  }
  const personal=tab==='For you' && !link;
  if(tab==='For you' || tab==='Discover') {
    if(chips.length) sections.push({buttons:chips});
    if(feedQuery.isError) sections.push({title:'Feed unavailable',action:button('Retry',()=>feedQuery.refetch())});
    if(personal) {
      songsSection('Quick picks',picks,true);
      radios.slice(0,2).forEach((radio,i)=>{
        const source=[...recentSongs,...favorites].find(song=>extractYTVideoId(song.audio_url)===seeds[i]);
        const items=radio.data?.filter(it=>!picks.some(song=>song.id===it.id))??[];
        if(source && items.length) sections.push(...shelves([{title:'Because you played '+source.title,items}],open,play));
      });
    }
    if(!link && related?.length) sections.push(...shelves([{
      title:'Artists like '+(pool.find(s=>s.artist?.name.toLowerCase()===seed)?.artist?.name || seed),items:related}],open,play));
    if(!link && community?.length) sections.push(...shelves([{title:'From the community',items:community}],open,play));
    sections.push(...shelves(homeShelves,open,play));
    if(feedQuery.hasNextPage) sections.push({action:button('More recommendations',feedQuery.isFetching?undefined:()=>feedQuery.fetchNextPage())});
    if(personal) {
      songsSection('On repeat',repeat.slice(0,4));
      songsSection('Forgotten favorites',[...rediscover(local),...forgotten].slice(0,4));
    }
  }
  if((personal || tab==='Library') && (myPlaylists.length || !playlistsLoading)) sections.push({title:'Your Library',type:'cards',action:button('Open',()=>nav('/library')),
    items:myPlaylists.slice(0,tab==='Library'?undefined:3).map(pl=>({
      id:pl.id,title:pl.name,art:pl.cover_image_url,run:()=>nav('/playlist/'+pl.id),subtitle:pl.is_public?'Public':'Private'}))});
  if((personal || tab==='Discover') && !link && recommended.length) sections.push({
    title:'Recommended',type:'rail',note:playFailed?'Unable to start playback. Tap a track to retry.':undefined,
    items:recommended.slice(0,14).map((item,i)=>({...track(fallback[i],()=>
      extractYTVideoId(currentSong?.audio_url)===item.id || currentSong?.id===item.id
        ? togglePlay():handlePlayRecommended(item)),busy:loadingRecId===item.id}))});
  if(personal && recentSongs.length) sections.push({title:'Recently played',type:'rail',action:button('See all',()=>setTab('Recent')),
    items:recentSongs.slice(0,12).map(song=>track(song,()=>play(song,recentSongs)))});
  if(personal && !feedQuery.isPending && !recentLoading && !recLoading && !picks.length && !recommended.length)
    sections.push({action:button('Find music in Search',()=>nav('/search'))});
  return (
    <NativeBrowse page={{key:'home:'+tab+':'+(link?.id??'')+':'+(link?.params??''),title:displayName,overline:greeting.toUpperCase(),
      refresh:refreshHome,refreshing,
      buttons:[iconButton('sync','Sync',()=>nav('/sync'),pendingRequests.length>0),
        iconButton('alerts','Notifications',()=>nav('/notifications'),unread>0)],
      tabs:['For you','Recent','Discover','Library'].map(t=>button(t,()=>{setLink(undefined);setTab(t);},t===tab)),
      loading:tab==='Recent'?recentLoading:tab==='Library'?playlistsLoading:feedQuery.isPending || (personal && recLoading),sections}}>{()=>(
    <div ref={scroller}
      onTouchStart={e=>{
        const t=e.touches[0];
        pull.current=e.currentTarget.scrollTop===0 && e.touches.length===1?{x:t.clientX,y:t.clientY}:null;
      }}
      onTouchCancel={()=>{pull.current=null;}}
      onTouchEnd={e=>{
        const start=pull.current,t=e.changedTouches[0];
        pull.current=null;
        if(start && e.currentTarget.scrollTop===0 && t.clientY-start.y>80 && Math.abs(t.clientX-start.x)<40) void refreshHome();
      }}
      className="h-dvh overflow-y-auto bg-black pb-[calc(180px+env(safe-area-inset-bottom,0px))]">
      {/* Lightweight Sticky Header (no heavy backdrop-blur for 60fps Android scroll) */}
      <div className="sticky top-0 z-20 bg-black/95 pt-safe border-b border-white/5">
        <div className="px-4 pt-4 pb-2.5 flex items-center justify-between">
          <div className="min-w-0">
            <p className="text-[10px] text-zinc-500 font-semibold uppercase tracking-widest">
              {greeting}
            </p>
            <h1 className="text-xl font-extrabold font-outfit text-white leading-tight truncate">
              {displayName}
            </h1>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => nav('/sync')}
              className={`px-3 py-1.5 rounded-full border text-[11px] font-bold text-white flex items-center gap-1.5 active:scale-95 transition-transform cursor-pointer ${
                pendingRequests.length > 0
                  ? 'bg-zinc-700/60 border-zinc-500/60'
                  : 'bg-zinc-900 border-white/10'
              }`}
            >
              <Users className="h-3.5 w-3.5 text-zinc-300" />
              Sync
              {pendingRequests.length > 0 && (
                <span className="bg-zinc-300 text-black text-[9px] font-black rounded-full w-4 h-4 flex items-center justify-center">
                  {pendingRequests.length}
                </span>
              )}
            </button>

            <button
              onClick={() => nav('/notifications')}
              className="relative p-2 rounded-full bg-zinc-900 border border-white/10 active:scale-95 transition-transform cursor-pointer"
            >
              <Bell className="h-4 w-4 text-zinc-300" />
              {unread > 0 && (
                <span className="absolute top-1.5 right-1.5 h-2 w-2 rounded-full bg-zinc-300 border border-black" />
              )}
            </button>
          </div>
        </div>

        <div className="flex gap-1 px-4 pb-2 overflow-x-auto scrollbar-none">
          {['For you','Recent','Discover','Library'].map(t =>
            <button key={t} aria-pressed={tab === t} onClick={() => { setLink(undefined); setTab(t); }}
              className="relative px-3.5 py-1.5 text-xs font-bold text-zinc-400 aria-pressed:text-white whitespace-nowrap">
              {tab === t && <motion.div layoutId="homeTab" className="absolute inset-0 bg-zinc-800 rounded-full border border-white/10" />}
              <span className="relative">{t}</span>
            </button>)}
        </div>
      </div>
      {refreshing && <Loader2 className="mx-auto size-5 animate-spin"/>}
      {tab === 'Recent' && (section('Recently played', recentSongs) ||
        <p className="p-6 text-zinc-400">{recentLoading ? 'Loading…' : 'Songs you play will appear here.'}</p>)}
      {(tab === 'For you' || tab === 'Discover') && <>
        {!!chips.length && <div className="flex gap-2 overflow-x-auto scrollbar-none px-4 pt-3">
          {chips.map((chip,i)=><button key={i} onClick={chip.run} className="bg-zinc-800 rounded-full px-4 py-2 whitespace-nowrap text-sm text-white">{chip.label}</button>)}
        </div>}
        {feedQuery.isPending && <p className="px-4 pt-3 text-sm text-zinc-400">Updating recommendations…</p>}
        {feedQuery.isError && <button className="p-4 text-zinc-300" onClick={()=>feedQuery.refetch()}>Couldn’t load this feed · Retry</button>}
        {!link && tab==='For you' && section('Quick picks', picks, true)}
        {!link && tab==='For you' && radios.slice(0,2).map((radio,i)=>{
          const source = [...recentSongs,...favorites].find(song=>extractYTVideoId(song.audio_url)===seeds[i]);
          const items = radio.data?.filter(it=>!picks.some(song=>song.id===it.id)) ?? [];
          return source && items.length>0 ? <DiscoveryShelf key={seeds[i]} shelf={{title:'Because you played '+source.title,items}}/> : null;
        })}
        {!link && !!related?.length && <DiscoveryShelf shelf={{title:'Artists like '+(pool.find(s=>s.artist?.name.toLowerCase()===seed)?.artist?.name || seed), items:related}}/>}
        {!link && !!community?.length && <DiscoveryShelf shelf={{title:'From the community',items:community}}/>}
        {homeShelves.map((shelf,i)=><DiscoveryShelf key={i} shelf={shelf} browse={item=>{setLink(item);scroller.current?.scrollTo(0,0);}}/>)}
        {feedQuery.hasNextPage && <button disabled={feedQuery.isFetching} className="m-4 px-5 py-2 bg-zinc-800 rounded-full text-sm" onClick={()=>feedQuery.fetchNextPage()}>More recommendations</button>}
        {!link && tab==='For you' && section('On repeat', repeat.slice(0,4))}
        {!link && tab==='For you' && section('Forgotten favorites', [...rediscover(local),...forgotten].slice(0,4))}
      </>}
      {!link && (tab === "Library" || tab === "For you") && <>
      {/* ── Your Library: square blocks ── */}
      <div className="px-4 pt-6">
        <h2 className="text-lg font-extrabold text-white tracking-tight mb-3">Your Library</h2>
        <div className="grid grid-cols-2 gap-3">
          <button
            onClick={() => nav('/library')}
            className="aspect-square rounded-2xl bg-gradient-to-br from-zinc-800 to-zinc-900 border border-white/10 p-4 flex flex-col items-start justify-between active:scale-[0.98] transition-transform text-left"
          >
            <div className="w-10 h-10 rounded-xl bg-zinc-700/70 flex items-center justify-center">
              <Library className="h-5 w-5 text-white" />
            </div>
            <div>
              <p className="text-sm font-extrabold text-white">Your Library</p>
              <p className="text-[11px] text-zinc-400 mt-0.5">Playlists, albums, favorites</p>
            </div>
          </button>

          {myPlaylists.slice(0, tab === 'Library' ? undefined : 3).map((pl: any) => (
            <button
              key={`libpl-${pl.id}`}
              onClick={() => nav(`/playlist/${pl.id}`)}
              className="aspect-square rounded-2xl overflow-hidden relative active:scale-[0.98] transition-transform text-left"
            >
              {pl.cover_image_url ? (
                <CoverImage src={pl.cover_image_url} alt="" className="w-full h-full object-cover" />
              ) : (
                <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><ListMusic className="h-8 w-8 text-zinc-500" /></div>
              )}
              <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                <p className="text-sm font-extrabold text-white truncate">{pl.name}</p>
                <p className="text-[11px] text-white/70">Playlist</p>
              </div>
            </button>
          ))}
        </div>
      </div>

      </>}
      {(tab === 'Discover' || tab === 'For you') && !link && recommended.length > 0 && <>
      <div className="px-4 pt-6">
        <div className="flex items-end justify-between mb-3">
          <h2 className="text-lg font-extrabold text-white tracking-tight">Recommended</h2>
        </div>
        {playFailed && <p role="alert" className="text-sm text-zinc-300">Unable to start playback. Tap a track to retry.</p>}
        <AccentRail>
          {recommended.slice(0,14).map(item=>{
            const current = extractYTVideoId(currentSong?.audio_url)===item.id || currentSong?.id===item.id;
            return <AccentRow compact key={item.id} song={item} current={current} playing={isPlaying}
              onPlay={()=>current ? togglePlay() : handlePlayRecommended(item)}>
              {loadingRecId===item.id && <Loader2 className="size-4 animate-spin"/>}
            </AccentRow>;
          })}
        </AccentRail>
      </div>
      </>}
      {!link && tab === 'For you' && recentSongs.length > 0 && (
        <div className="px-4 pt-6">
          <div className="flex items-end justify-between mb-3">
            <h2 className="text-lg font-extrabold text-white tracking-tight">Recently played</h2>
            <button onClick={() => setTab('Recent')} className="text-xs font-bold text-zinc-400 hover:text-white">
              See all
            </button>
          </div>
          <AccentRail>
            {recentSongs.slice(0,12).map(song=><AccentRow key={song.id} compact song={song}
              current={currentSong?.id===song.id} playing={isPlaying}
              onPlay={()=>currentSong?.id===song.id ? togglePlay() : playSong(song,recentSongs)}/>)}
          </AccentRail>
        </div>
      )}

      {/* Loading/empty for the fallback list when recommended is empty */}
      {tab === 'For you' && !recentLoading && !recLoading && !picks.length && !recommended.length &&
        <button className="m-4 text-zinc-300" onClick={() => nav('/search')}>Find music in Search →</button>}
      {recLoading && recentLoading && recommended.length === 0 && (
        <div className="px-4 pt-6 space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="h-24 rounded-2xl bg-zinc-900/90 animate-pulse" />
          ))}
        </div>
      )}
    </div>)}
    </NativeBrowse>
  );
};

export default Home;
