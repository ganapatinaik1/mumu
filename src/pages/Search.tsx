import { NativeBrowse,button,iconButton,track,type Section } from '../components/browse/NativeBrowse';
import { collectionEntry } from '../components/browse/shelves';
import { useSearchHistory } from '../hooks/useSearchHistory';
import { AccentRow } from '../components/songs/AccentList';
import React, { useState, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { Search as SearchIcon, User, X, Loader2, History, ArrowUpLeft } from 'lucide-react';
import { useSearch } from '../hooks/useSearch';
import { usePlayer } from '../hooks/usePlayer';
import { SONGS_QUERY_KEY } from '../hooks/useSongs';
import {
  searchYTMusic,
  streamYTMusicTrack,
  type YTMusicResult,
} from '../services/songs';
import { extractYTVideoId, searchYTMusicClient } from '../services/ytmusicClient';
import { formatDuration } from '../utils/formatTime';
import { GridCard } from '../components/common/cards';
import { continuePage, songCredits, ytBrowseSearch, type BrowseItem } from '../services/ytBrowse';
import { FavoriteButton } from '../components/common/FavoriteButton';
import type { SearchCategory } from '../types/search';
import type { Song } from '../types/music';
import type { Profile } from '../types';

// Simple debounce via useState + setTimeout
function useDebounce(value: string, delay = 400) {
  const [debounced, setDebounced] = React.useState(value);
  React.useEffect(() => {
    const id = setTimeout(() => setDebounced(value), delay);
    return () => clearTimeout(id);
  }, [value, delay]);
  return debounced;
}

const CATEGORIES: { id: SearchCategory; label: string }[] = [
  { id: 'all',     label: 'All'     },
  { id: 'songs',   label: 'Songs'   },
  { id: 'artists', label: 'Artists' },
  { id: 'albums',  label: 'Albums'  },
  { id: 'playlists', label: 'Playlists' },
  { id: 'users',   label: 'People'  },
];

// ─── Result row components ────────────────────────────────────
const UserRow: React.FC<{ profile: Profile; onOpen:()=>void }> = ({ profile, onOpen }) => {
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={onOpen}
    >
      <div className="w-12 h-12 rounded-full overflow-hidden bg-neutral-800 flex-shrink-0 flex items-center justify-center border border-white/5">
        {profile.avatar_url
          ? <img src={profile.avatar_url} alt="" className="w-full h-full object-cover" />
          : <User className="h-5 w-5 text-zinc-300/60" />
        }
      </div>
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{profile.display_name || profile.username}</p>
        <p className="text-xs text-zinc-500">@{profile.username}</p>
      </div>
    </button>
  );
};

const SectionHeader: React.FC<{ label: string }> = ({ label }) => (
  <p className="px-4 py-1.5 text-[11px] font-bold uppercase tracking-widest text-zinc-500">{label}</p>
);

function missingCredit(name?:string) {
  return !name?.trim() || /^(unknown( artist)?|\[object Object\])$/i.test(name.trim());
}

function withCredit(song:Song, name?:string):Song {
  if (!name || missingCredit(name) || !missingCredit(song.artist?.name)) return song;
  return {...song,artist:{id:'',name,bio:null,image_url:null,created_at:'',updated_at:''},artist_id:null};
}

// ─── Main Search Page ─────────────────────────────────────────
export const Search: React.FC = () => {
  const {user} = useAuth();
  return user ? <AccountSearch key={user.id} userId={user.id}/> : null;
};

function AccountSearch({userId}:{userId:string}) {
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const history = useSearchHistory(userId);
  const field = useRef<HTMLInputElement>(null);
  const returnKey = ['search-return',userId,location.key];
  const previous = queryClient.getQueryData<{input:string; category:SearchCategory}>(returnKey);
  const [input,setInput] = useState(previous?.input || '');
  const [category,setCategory] = useState<SearchCategory>(previous?.category || 'all');
  const [downloadingId,setDownloadingId] = useState<string|null>(null);
  const [failedId,setFailedId] = useState<string|null>(null);
  const { playSong, currentSong, togglePlay, isPlaying } = usePlayer();
  const trimmed = input.trim();
  const debounced = useDebounce(trimmed,300);
  const term = trimmed===debounced ? trimmed : '';
  const show = (cat:SearchCategory)=>category==='all'||category===cat;
  const catalog = useSearch(show('songs') || show('users') ? term : '',userId);
  const {data,isLoading} = catalog;
  const musicTerm = show('songs') && term.length>=2 ? term : '';
  const music = useQuery({
    queryKey:['search-tracks',userId,musicTerm],
    enabled:!!musicTerm, staleTime:300000, retry:false,
    queryFn:async ({signal})=>{
      const tracks = await searchYTMusicClient(musicTerm).catch(()=>[]);
      if (signal.aborted || tracks.length) return tracks;
      return searchYTMusic(musicTerm,signal);
    },
  });
  const rawResults = music.data ?? [];
  const ytLoading = music.isLoading;

  function change(value:string) {
    setInput(value);
    setFailedId(null);
    queryClient.removeQueries({queryKey:returnKey,exact:true});
    window.scrollTo(0,0);
  }
  function commit(value:string) {
    history.remember(value);
    field.current?.blur();
  }
  function nav(path:string,options?:{state:{item:BrowseItem}}) {
    commit(term);
    queryClient.setQueryData(returnKey,{input,category});
    navigate(path,options);
  }
  const browse = useInfiniteQuery({
    queryKey:['native-search',userId,category,term],
    enabled:term.length >= 2 && ['all','artists','albums','playlists'].includes(category),
    staleTime:300000, retry:false, initialPageParam:[] as string[],
    queryFn:async ({pageParam})=>{
      if (pageParam.length) {
        const next = await Promise.all(pageParam.map(continuePage));
        return {items:next.flatMap(n=>n.results ?? []), cursors:next.flatMap(n=>n.cursor?[n.cursor]:[])};
      }
      const filters = category === 'playlists' ? ['playlists','community'] as const :
        [category === 'artists' || category === 'albums' ? category : 'all'] as const;
      const answers = await Promise.allSettled(filters.map(filter=>ytBrowseSearch(term,filter)));
      const pages = answers.flatMap(answer=>answer.status === 'fulfilled' ? [answer.value] : []);
      if (!pages.length) throw new Error('Search unavailable');
      return {items:pages.flatMap(page=>[...page.artist,...page.album,...page.playlist]),
        cursors:pages.flatMap(page=>page.cursor?[page.cursor]:[])};
    },
    getNextPageParam:(last,_pages,_lastParam,params)=>{
      const used = new Set(params.flat());
      const next = last.cursors.filter(cursor=>!used.has(cursor));
      return next.length ? next : undefined;
    },
  });
  const nativeLoading = browse.isLoading;
  const items = browse.data?.pages.flatMap(page=>page.items) ?? [];
  const byType = (type:BrowseItem['type'])=>[...new Map(items.filter(i=>i.type===type).map(i=>[i.id,i])).values()];
  const nativeRes = {artist:byType('artist'),album:byType('album'),playlist:byType('playlist')};

  // Credits are keyed by recording, never by title or search ranking.
  const seen = new Set<string>();
  const songs = (data?.songs ?? []).filter(song=>{
    const id = extractYTVideoId(song.audio_url) || song.id;
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
  const known = new Map<string,string>();
  const missing = new Set<string>();
  function collect(id:string|null, name?:string) {
    if (!id || !/^[a-zA-Z0-9_-]{11}$/.test(id)) return;
    if (name && !missingCredit(name)) known.set(id,name);
    else missing.add(id);
  }
  songs.forEach(song=>collect(extractYTVideoId(song.audio_url),song.artist?.name));
  rawResults.forEach(item=>collect(item.id,item.artist));
  const ids = [...missing].filter(id=>!known.has(id)).sort();
  const credits = useQuery({
    queryKey:['song-credits',userId,ids],
    enabled:ids.length>0 && !ytLoading && !isLoading && !!term && (category==='songs'||category==='all'),
    staleTime:30*60*1000, retry:false,
    queryFn:()=>songCredits(ids),
  });
  const credit = (id:string)=>known.get(id) || credits.data?.[id];
  const searchSongs = songs.map(song=>withCredit(song,credit(extractYTVideoId(song.audio_url) || '')));
  const ytResults = [...new Map(rawResults.filter(item=>!seen.has(item.id)).map(item=>[item.id,item])).values()]
    .map(item=>({...item,artist:credit(item.id) || item.artist}));

  const handleSelectYTMusic = async (item: YTMusicResult) => {
    if (downloadingId) return;
    setFailedId(null);
    setDownloadingId(item.id);
    try {
      const song = await streamYTMusicTrack(item);
      queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
      const credited = withCredit(song,item.artist);
      playSong(credited, [credited]);
    } catch {
      setFailedId(item.id);
    } finally {
      setDownloadingId(null);
    }
  };

  const hasResults = (show('songs') && (searchSongs.length || ytResults.length)) ||
    (show('users') && data?.users.length) || (show('artists') && nativeRes.artist.length) ||
    (show('albums') && nativeRes.album.length) || (show('playlists') && nativeRes.playlist.length);
  const loading = trimmed!==term || isLoading || nativeLoading || ytLoading;
  const failed = [catalog,music,browse].filter(result=>result.isError && result.isEnabled);
  const offline = [catalog,music,browse].some(result=>result.isPaused && result.isEnabled);

  const sections:Section[]=[];
  if(history.storageError) sections.push({note:'Couldn’t save recent searches on this device.'});
  if(!trimmed) {
    if(history.recent.length) sections.push({title:'Recent searches',type:'history',action:button('Clear all',history.clear),
      items:history.recent.map(value=>({id:value,title:value,run:()=>{change(value);setCategory('all');commit(value);},
        commands:[iconButton('fill','Edit '+value,()=>change(value)),iconButton('remove','Remove '+value,()=>history.remove(value))]}))});
    else sections.push({note:'Search for songs, artists, albums, playlists or people.'});
  }
  if(term && offline) sections.push({note:'Waiting for a connection…'});
  if(term && failed.length) sections.push({title:'Some results unavailable',action:button('Retry',()=>failed.forEach(q=>void q.refetch()))});
  if(term && !loading && !hasResults && !offline && !failed.length)
    sections.push({note:term.length<2 && !show('users')?'Type at least two characters.':'No results for “'+term+'”'});
  function open(item:BrowseItem) {
    nav('/'+(item.type==='playlist'?'ytplaylist':item.type)+'/'+encodeURIComponent(item.id),{state:{item}});
  }
  if(term) {
    if(show('artists') && nativeRes.artist.length) sections.push({title:'Artists',type:'cards',
      items:nativeRes.artist.map(item=>collectionEntry(item,open))});
    if(show('songs') && searchSongs.length) sections.push({title:'Songs',items:searchSongs.map(song=>({
      ...track(song,()=>{commit(term);currentSong?.id===song.id?togglePlay():playSong(song,searchSongs);}),
      duration:formatDuration(song.duration)}))});
    if(show('songs') && ytResults.length) sections.push({type:'list',title:searchSongs.length?'More results':'Songs',
      note:ytResults.some(i=>i.id===failedId)?'Couldn’t start playback. Tap the song to retry.':undefined,
      items:ytResults.map(item=>({
        id:item.id,videoId:item.id,title:item.title,art:item.thumbnail,subtitle:item.artist,busy:downloadingId===item.id,
        duration:formatDuration(item.duration),run:()=>{
          commit(term);
          if(extractYTVideoId(currentSong?.audio_url)===item.id || currentSong?.id===item.id) togglePlay();
          else void handleSelectYTMusic(item);
        }}))});
    if(show('albums') && nativeRes.album.length) sections.push({title:'Albums',type:'cards',
      items:nativeRes.album.map(item=>collectionEntry(item,open))});
    if(show('playlists') && nativeRes.playlist.length) sections.push({title:'Playlists',type:'cards',
      items:nativeRes.playlist.map(item=>collectionEntry(item,open))});
    if(browse.hasNextPage) sections.push({action:button(browse.isFetchingNextPage?'Loading…':'More results',
      browse.isFetching?undefined:()=>browse.fetchNextPage())});
    if(show('users') && data?.users.length) sections.push({title:'People',items:data.users.map(u=>({
      id:u.id,title:u.display_name||u.username,subtitle:'@'+u.username,art:u.avatar_url,
      run:()=>nav('/user/'+encodeURIComponent(u.username))}))});
  }
  return (
    <NativeBrowse page={{title:'Search',key:'search:'+category+':'+trimmed,
      query:{value:input,hint:'Songs, artists, albums and more',change,submit:value=>commit(value.trim())},
      tabs:CATEGORIES.map(c=>button(c.label,()=>setCategory(c.id),category===c.id)),loading,sections}}>{()=>(
    <div className="flex flex-col min-h-screen bg-black/90 pb-32">
      {/* ── Header ── */}
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-xl pt-safe">
        <div className="px-4 pt-4 pb-2">
          <h1 className="text-2xl font-extrabold text-white font-outfit mb-3">Search</h1>
          {/* Search bar */}
          <form className="relative flex items-center" onSubmit={event=>{event.preventDefault();commit(trimmed);}}>
            <SearchIcon className="absolute left-3.5 h-4 w-4 text-zinc-400 pointer-events-none" />
            <input
              ref={field}
              aria-label="Search"
              enterKeyHint="search"
              maxLength={150}
              type="text"
              inputMode="search"
              value={input}
              onChange={(e) => change(e.target.value)}
              placeholder="Songs, artists, albums, people…"
              className="w-full pl-10 pr-10 py-3 bg-neutral-900 border border-white/5 rounded-2xl text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-zinc-500/50 transition-colors"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
            {input && (
              <button
                className="absolute right-3.5 text-zinc-500 active:text-white"
                type="button" aria-label="Clear search"
                onClick={()=>{change('');field.current?.focus();}}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </form>
        </div>

        {/* Category tabs */}
        <div className="flex gap-2 px-4 pb-3 overflow-x-auto scrollbar-none">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              aria-pressed={category===c.id}
              onClick={()=>{setCategory(c.id);field.current?.blur();window.scrollTo(0,0);}}
              className={`flex-shrink-0 px-4 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                category === c.id
                  ? 'bg-zinc-700 text-white'
                  : 'bg-neutral-900 text-zinc-400 border border-white/5'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex-1">
        {history.storageError && <p role="alert" className="p-4 text-sm text-amber-200">Couldn’t save history changes on this device.</p>}
        {!trimmed && (history.recent.length ? (
          <section className="px-4 pt-3">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-bold text-white">Recent searches</h2>
              <button className="text-sm text-zinc-300 py-3" onClick={history.clear}>Clear all</button>
            </div>
            {history.recent.map(value=>(
              <div key={value} className="flex items-center gap-2">
                <button className="flex items-center gap-3 flex-1 min-w-0 text-left py-3 text-white"
                  onClick={()=>{change(value);setCategory('all');commit(value);}}>
                  <History className="size-4 shrink-0 text-zinc-400"/><span className="truncate">{value}</span>
                </button>
                <button aria-label={'Edit '+value} className="p-3 text-zinc-400" onClick={()=>{change(value);field.current?.focus();}}><ArrowUpLeft className="size-4"/></button>
                <button aria-label={'Remove '+value} className="p-3 text-zinc-400" onClick={()=>history.remove(value)}><X className="size-4"/></button>
              </div>
            ))}
          </section>
        ) : <p className="px-6 pt-20 text-center text-sm text-zinc-400">Search for songs, artists, albums, or people</p>)}

        {loading && !hasResults && <div className="flex justify-center p-8"><Loader2 aria-label="Searching" className="size-5 animate-spin text-zinc-400"/></div>}
        {term && offline && <p className="p-4 text-sm text-zinc-400">Waiting for a connection…</p>}
        {term && failed.length>0 && <button className="p-4 text-sm text-zinc-300" onClick={()=>failed.forEach(source=>void source.refetch())}>
          {hasResults?'Some results couldn’t load':'Search couldn’t load'} · Retry
        </button>}
        {term && !loading && !hasResults && !offline && !failed.length && (
          <p className="text-center px-4 pt-16 text-sm text-zinc-400">{term.length<2 && !show('users') ? 'Type at least two characters.' : 'No results for “'+term+'”'}</p>
        )}
        {term && !!(hasResults || browse.hasNextPage) && (
          <div className="py-2">
            {category === 'all' && nativeLoading && hasResults && <div className="mx-4 mb-4 h-28 rounded-2xl bg-zinc-900 animate-pulse"/>}
            {category === 'all' && nativeRes?.artist[0] && (
              <button className="mx-4 mb-4 flex items-center gap-4 rounded-2xl bg-zinc-900 p-4 text-left w-[calc(100%-2rem)]" onClick={()=>nav('/artist/'+encodeURIComponent(nativeRes.artist[0].id),{state:{item:nativeRes.artist[0]}})}>
                <img className="size-20 rounded-full object-cover" src={nativeRes.artist[0].thumbnail || undefined} alt=""/>
                <div className="min-w-0"><p className="text-xs text-zinc-400">Artist</p><p className="text-xl text-white font-bold truncate">{nativeRes.artist[0].title}</p>
                <p className="text-sm text-zinc-400">{nativeRes.artist[0].subtitle}</p></div>
              </button>
            )}
            {show('songs') && searchSongs.length > 0 && (
              <section>
                <SectionHeader label="Songs" />
                <div className="px-4 space-y-2 mt-2">
                  {searchSongs.map(song=><AccentRow key={song.id} song={song} compact
                    current={currentSong?.id===song.id} playing={isPlaying}
                    onPlay={()=>{commit(term);currentSong?.id===song.id ? togglePlay() : playSong(song,searchSongs);}}>
                    <span className="text-xs opacity-75">{formatDuration(song.duration)}</span>
                    <FavoriteButton songId={song.id} className="size-9"/>
                  </AccentRow>)}
                </div>
              </section>
            )}
            {show('songs') && (ytResults.length > 0 || ytLoading) && (
              <section className="mt-2">
                <div className="flex items-center justify-between pr-4">
                  <SectionHeader label={searchSongs.length ? "More Results" : "Songs"} />
                  {ytLoading && (
                    <Loader2 className="h-3.5 w-3.5 text-zinc-400 animate-spin" />
                  )}
                </div>
                {ytResults.some(item=>item.id===failedId) && <p role="alert" className="px-4 text-sm text-red-300">Couldn’t start playback. Tap the song to retry.</p>}
                <div className="px-4 space-y-2 mt-2">
                  {ytResults.map(item=>{
                    const current = extractYTVideoId(currentSong?.audio_url)===item.id || currentSong?.id===item.id;
                    return <AccentRow key={item.id} compact song={item} current={current} playing={isPlaying}
                      disabled={Boolean(downloadingId)} onPlay={()=>{commit(term);current ? togglePlay() : void handleSelectYTMusic(item);}}>
                      {downloadingId===item.id ? <Loader2 className="size-4 animate-spin"/> :
                        <span className="text-xs opacity-75 px-2">{formatDuration(item.duration)}</span>}
                    </AccentRow>;
                  })}
                </div>
              </section>
            )}
        {show('artists') && nativeRes && nativeRes.artist.length > (category === 'all' ? 1 : 0) && (
          <div className="pb-5">
            <SectionHeader label="Artists" />
            <div className="grid grid-cols-2 sm:grid-cols-3 px-4 justify-items-center gap-x-3 gap-y-4 [&>button]:min-w-0 [&>button]:max-w-full [&_p]:max-w-full [&_div]:max-w-full">
              {nativeRes.artist.slice(category === "all" ? 1 : 0).map((item) => (
                <GridCard
                  key={item.id}
                  title={item.title}
                  artworkUrl={item.thumbnail}
                  circular
                  size={Math.min(144,Math.floor((window.innerWidth-44)/2))}
                  subtitle={item.subtitle || "Artist"}
                  onClick={() => nav('/artist/'+encodeURIComponent(item.id),{state:{item}})}

                />
              ))}
            </div>
          </div>
        )}
        {show('albums') && nativeRes && nativeRes.album.length > 0 && (
          <div className="pb-5">
            <SectionHeader label="Albums" />
            <div className="grid grid-cols-2 sm:grid-cols-3 px-4 justify-items-center gap-x-3 gap-y-4 [&>button]:min-w-0 [&>button]:max-w-full [&_p]:max-w-full [&_div]:max-w-full">
              {nativeRes.album.map((item) => (
                <GridCard
                  key={item.id}
                  title={item.title}
                  subtitle={[item.artists?.[0]?.name || 'Album', item.year].filter(Boolean).join(' · ')}
                  artworkUrl={item.thumbnail}
                  size={Math.min(144,Math.floor((window.innerWidth-44)/2))}
                  onClick={() => nav('/album/'+encodeURIComponent(item.id),{state:{item}})}
                />
              ))}
            </div>
          </div>
        )}
            {show('playlists') && nativeRes && nativeRes.playlist.length > 0 && (
              <div className="pb-5">
                <SectionHeader label="Playlists" />
                <div className="grid grid-cols-2 sm:grid-cols-3 px-4 justify-items-center gap-x-3 gap-y-4 [&>button]:min-w-0 [&>button]:max-w-full [&_p]:max-w-full [&_div]:max-w-full">
                  {nativeRes.playlist.map((item) => (
                    <GridCard
                      key={item.id}
                      title={item.title}
                      subtitle={item.author || item.subtitle || "Playlist"}
                      artworkUrl={item.thumbnail}
                      size={Math.min(144,Math.floor((window.innerWidth-44)/2))}
                      onClick={() => nav('/ytplaylist/'+encodeURIComponent(item.id),{state:{item}})}
                    />
                  ))}
                </div>
              </div>
            )}
            {browse.hasNextPage && <button className="px-4 py-3 text-zinc-300" disabled={browse.isFetching} onClick={()=>browse.fetchNextPage()}>
              {browse.isFetchingNextPage ? 'Loading…' : 'More results'}
            </button>}
            {show('users') && data && data.users.length > 0 && (
              <section>
                <SectionHeader label="People" />
                {data.users.map((u) => <UserRow key={u.id} profile={u} onOpen={()=>nav('/user/'+encodeURIComponent(u.username))} />)}
              </section>
            )}
          </div>
        )}
      </div>
    </div>)}
    </NativeBrowse>
  );
};

export default Search;
