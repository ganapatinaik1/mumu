import { apiFetch } from '../services/api';
import React, { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, Music2, Users, MoreVertical, Play, Pause, ListMusic, Library, Loader2 } from 'lucide-react';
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
import { resolveCover, getTimeGreeting, enhanceCoverUrl } from '../utils/formatTime';
import { extractCardPalette, getFallbackPalette, type CardPalette } from '../utils/cardColor';
import { SongActionMenu } from '../components/common/SongActionMenu';
import type { Song, Playlist } from '../types/music';



// ─── Reference-Style Color-Matched Song Banner Card (No Numbers) ─────────────
interface ColoredSongCardProps {
  song: Song;
  queue: Song[];
  isCurrent: boolean;
  isPlaying: boolean;
  playlists: Playlist[];
  onPlay: (song: Song, queue: Song[]) => void;
  onTogglePlay: () => void;
  onPlayNext: (song: Song) => void;
  onAddToQueue: (song: Song) => void;
}

const ColoredSongCard: React.FC<ColoredSongCardProps> = React.memo(
  ({
    song,
    queue,
    isCurrent,
    isPlaying,
    playlists,
    onPlay,
    onTogglePlay,
    onPlayNext,
    onAddToQueue,
  }) => {
    const cover = resolveCover(song);
    const [palette, setPalette] = useState<CardPalette>(() => getFallbackPalette(song.id));

    useEffect(() => {
      let active = true;
      if (!cover) return;
      extractCardPalette(cover, song.id).then((res) => {
        if (active) setPalette(res);
      });
      return () => {
        active = false;
      };
    }, [cover, song.id]);

    const handleClick = useCallback(
      () => (isCurrent ? onTogglePlay() : onPlay(song, queue)),
      [isCurrent, onTogglePlay, onPlay, song, queue]
    );

    const titleColor = palette.isLight ? 'text-zinc-950' : 'text-white';
    const subColor = palette.isLight ? 'text-zinc-800/80' : 'text-white/75';
    const iconColor = palette.isLight ? 'text-zinc-900/80 hover:text-black' : 'text-white/80 hover:text-white';

    return (
      <div
        onClick={handleClick}
        style={{
          backgroundColor: palette.bg,
          contentVisibility: 'auto',
          containIntrinsicSize: '72px',
        }}
        className={`group relative w-full flex items-center gap-3.5 px-2.5 py-2 rounded-[18px] cursor-pointer select-none transition-transform duration-150 active:scale-[0.985] shadow-md shadow-black/30 ${
          isCurrent ? 'ring-2 ring-white/80' : ''
        }`}
      >
        {/* Left Artwork */}
        <div className="relative w-14 h-14 rounded-xl overflow-hidden bg-black/25 flex-shrink-0 shadow-sm">
          {cover ? (
            <img
              src={cover}
              alt={song.title}
              loading="lazy"
              decoding="async"
              className="w-full h-full object-cover"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              <Music2 className={`h-6 w-6 ${subColor}`} />
            </div>
          )}

          {isCurrent && (
            <div className="absolute inset-0 bg-black/45 flex items-center justify-center">
              {isPlaying ? (
                <Pause className="h-5 w-5 text-white fill-white" />
              ) : (
                <Play className="h-5 w-5 text-white fill-white ml-0.5" />
              )}
            </div>
          )}
        </div>

        {/* Title & Artist */}
        <div className="flex-1 min-w-0">
          <p className={`text-[15px] font-bold truncate leading-snug ${titleColor}`}>
            {song.title}
          </p>
          <p className={`text-xs font-medium truncate mt-0.5 ${subColor}`}>
            {song.artist?.name ?? 'Unknown Artist'}
          </p>
        </div>

        {/* Right Action Icon */}
        <div onClick={(e) => e.stopPropagation()} className="flex-shrink-0 pr-0.5">
          <SongActionMenu
            song={song}
            playlists={playlists}
            onPlayNext={onPlayNext}
            onAddToQueue={onAddToQueue}
          >
            <div className={`p-2 transition-colors ${iconColor}`}>
              <MoreVertical className="h-5 w-5" />
            </div>
          </SongActionMenu>
        </div>
      </div>
    );
  }
);
ColoredSongCard.displayName = 'ColoredSongCard';

// ─── Home Page ───────────────────────────────────────────────────────────────
export const Home: React.FC = () => {
  const { user, profile } = useAuth();
  const nav = useNavigate();
  const { data: serverRecent = [], isLoading: recentLoading } = useRecentlyPlayed(Boolean(user));
  const { data: myPlaylists = [] } = useMyPlaylists(user?.id);
  const {data: favorites = []} = useFavoriteSongs(user?.id);
  const { pendingRequests } = useSync();
  const { data: allFriendships = [] } = useFriendships(user?.id ?? '');
  const { playSong, currentSong, isPlaying, togglePlay, playNext, addToQueue } = usePlayer();

  const queryClient = useQueryClient();
  const { data: recommended = [], isLoading: recLoading } = useQuery({
    queryKey: ['ytmusic_recommended', user?.id],
    queryFn: fetchYTMusicRecommended,
    staleTime: 1000 * 60 * 15,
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
    staleTime: 600000,
    retry: false,
  });
  const homeShelves = feedQuery.data?.pages.flatMap(page=>page.shelves) ?? [];
  const {data: local = []} = useQuery({
    queryKey:['listens',user?.id], queryFn:()=>historyFor(user.id), staleTime:Infinity,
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
    staleTime: 60000,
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
    },staleTime:1800000, retry:false,
  });
  const {data: community} = useQuery({
    queryKey:['community',user.id,seed],enabled:!!seed && !link,
    queryFn:async()=> (await ytBrowseSearch(seed!,'community')).playlist,
    staleTime:1800000,retry:false,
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
  const section = (title: string, tracks: Song[]) => tracks.length > 0 && (
    <section className="px-4 pt-5">
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-lg font-extrabold tracking-tight text-white">{title}</h2>
        <button className="rounded-full px-3 py-1.5 text-xs font-bold border border-white/10 bg-zinc-800 text-white"
          onClick={() => playSong(tracks[0], tracks)}>Play all</button>
      </div>
      <div className="flex flex-col gap-2">
        {tracks.map(song => (
              <ColoredSongCard
                key={`all-${song.id}`}
                song={song}
                queue={tracks}
                isCurrent={currentSong?.id === song.id}
                isPlaying={isPlaying}
                playlists={myPlaylists}
                onPlay={playSong}
                onTogglePlay={togglePlay}
                onPlayNext={playNext}
                onAddToQueue={addToQueue}
              />
        ))}
      </div>
    </section>
  );
  const greeting = getTimeGreeting();
  const displayName = (profile?.display_name || profile?.username || 'there');

  const unreadFriendRequests = allFriendships.filter(
    (f) => f.status === 'pending' && f.addressee_id === user?.id
  ).length;
  const unread = pendingRequests.length + unreadFriendRequests;




  return (
    <div className="min-h-screen bg-black pb-36">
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
      {tab === 'Recent' && (section('Recently played', recentSongs) ||
        <p className="p-6 text-zinc-400">{recentLoading ? 'Loading…' : 'Songs you play will appear here.'}</p>)}
      {(tab === 'For you' || tab === 'Discover') && <>
        <div className="flex gap-2 overflow-x-auto scrollbar-none px-4 pt-3">
          {link && <button className="rounded-full bg-white text-black text-sm px-4 py-2 whitespace-nowrap" onClick={()=>setLink(undefined)}>× {link.title}</button>}
          {feedQuery.data?.pages[0]?.chips.map((chip,i)=><button key={i} onClick={()=>setLink(chip)} className="bg-zinc-800 rounded-full px-4 py-2 whitespace-nowrap text-sm text-white">{chip.title}</button>)}
          <button onClick={()=>feedQuery.refetch()} className="text-zinc-400 px-2 text-sm">Refresh</button>
        </div>
        {feedQuery.isFetching && <p className="px-4 pt-3 text-sm text-zinc-400">Updating recommendations…</p>}
        {feedQuery.isError && <button className="p-4 text-zinc-300" onClick={()=>feedQuery.refetch()}>Couldn’t load this feed · Retry</button>}
        {!link && tab==='For you' && section('Quick picks', picks)}
        {!link && tab==='For you' && radios.slice(0,2).map((radio,i)=>{
          const source = [...recentSongs,...favorites].find(song=>extractYTVideoId(song.audio_url)===seeds[i]);
          const items = radio.data?.filter(it=>!picks.some(song=>song.id===it.id)) ?? [];
          return source && items.length>0 ? <DiscoveryShelf key={seeds[i]} shelf={{title:'Because you played '+source.title,items}}/> : null;
        })}
        {!link && !!related?.length && <DiscoveryShelf shelf={{title:'Artists like '+(pool.find(s=>s.artist?.name.toLowerCase()===seed)?.artist?.name || seed), items:related}}/>}
        {!link && !!community?.length && <DiscoveryShelf shelf={{title:'From the community',items:community}}/>}
        {homeShelves.map((shelf,i)=><DiscoveryShelf key={i} shelf={shelf} browse={item=>{setLink(item);window.scrollTo(0,0);}}/>)}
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
                <img src={enhanceCoverUrl(pl.cover_image_url) ?? ''} alt="" className="w-full h-full object-cover" />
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

      {/* ── Recommended: horizontal square cards ── */}
      </>}
      {(tab === 'Discover' || tab === 'For you') && !link && recommended.length > 0 && <>
      <div className="px-4 pt-6">
        <div className="flex items-end justify-between mb-3">
          <h2 className="text-lg font-extrabold text-white tracking-tight">Recommended</h2>
        </div>
        <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
          {playFailed && <p role="alert" className="text-sm text-zinc-300">Unable to start playback. Tap a track to retry.</p>}
          {recommended.slice(0, 14).map((item, i) => {
            const pal = getFallbackPalette(item.id);
            const isBusy = loadingRecId === item.id;
            return (
              <motion.button
                key={`rec-${item.id}`}
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: i * 0.02, duration: 0.2 }}
                onClick={() => handlePlayRecommended(item)}
                className="relative w-[42%] max-w-[210px] aspect-square flex-shrink-0 rounded-2xl overflow-hidden text-left active:scale-[0.97] transition-transform cursor-pointer shadow-lg shadow-black/30 snap-start"
              >
                {item.thumbnail ? (
                  <img
                    src={enhanceCoverUrl(item.thumbnail) ?? ''}
                    alt=""
                    loading="lazy"
                    className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center" style={{ backgroundColor: pal.bg }}>
                    <Music2 className={`h-8 w-8 ${pal.isLight ? 'text-zinc-900' : 'text-white'}`} />
                  </div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2.5 bg-gradient-to-t from-black/85 to-transparent">
                  <p className="text-[13px] font-extrabold text-white leading-tight truncate">{item.title}</p>
                  <p className="text-[11px] text-white/70 truncate mt-0.5">{item.artist}</p>
                </div>
                <span className="absolute bottom-2 right-2 w-8 h-8 rounded-full bg-white/90 text-black flex items-center justify-center shadow-md">
                  {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4 fill-current" />}
                </span>
              </motion.button>
            );
          })}
        </div>
      </div>

      {/* Recently played (compact row) — keeps the feature without the old tab */}
      </>}
      {!link && tab === 'For you' && recentSongs.length > 0 && (
        <div className="px-4 pt-6">
          <div className="flex items-end justify-between mb-3">
            <h2 className="text-lg font-extrabold text-white tracking-tight">Recently played</h2>
            <button onClick={() => setTab('Recent')} className="text-xs font-bold text-zinc-400 hover:text-white">
              See all
            </button>
          </div>
          <div className="flex gap-3 overflow-x-auto pb-2 snap-x">
            {recentSongs.slice(0, 12).map((song) => (
              <button
                key={`rp-${song.id}`}
                onClick={() => playSong(song, recentSongs)}
                className="relative w-[38%] max-w-[180px] aspect-square flex-shrink-0 rounded-2xl overflow-hidden active:scale-[0.97] transition-transform group"
              >
                {resolveCover(song) ? (
                  <img src={enhanceCoverUrl(resolveCover(song)) ?? ''} alt="" loading="lazy" className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300" />
                ) : (
                  <div className="w-full h-full bg-zinc-800 flex items-center justify-center"><Music2 className="h-7 w-7 text-zinc-500" /></div>
                )}
                <div className="absolute inset-x-0 bottom-0 p-2 bg-gradient-to-t from-black/85 to-transparent">
                  <p className="text-[12px] font-bold text-white truncate">{song.title}</p>
                  <p className="text-[10px] text-white/70 truncate">{song.artist?.name ?? 'Unknown Artist'}</p>
                </div>
                <span className="absolute bottom-2 right-2 w-7 h-7 rounded-full bg-white/90 text-black flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity">
                  {currentSong?.id === song.id && isPlaying ? <Pause className="h-3.5 w-3.5 fill-current" /> : <Play className="h-3.5 w-3.5 fill-current" />}
                </span>
              </button>
            ))}
          </div>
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
    </div>
  );
};

export default Home;
