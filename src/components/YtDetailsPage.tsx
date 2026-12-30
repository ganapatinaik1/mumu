import { NativeBrowse,button,track,type Section } from './browse/NativeBrowse';
import { shelves } from './browse/shelves';
import { CoverImage } from './common/CoverImage';
import { ArtistPage } from './ArtistPage';
import { collection } from '../services/nativeData';
import { AccentRow } from './songs/AccentList';
import React from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Play, Shuffle, Loader2, Music } from 'lucide-react';
import { extractCardPalette, getFallbackPalette } from '../utils/cardColor';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth';
import { continuePage, ytArtistPage, ytAlbumPage, ytPlaylistPage, type BrowsePageResult } from '../services/ytBrowse';
import { DiscoveryShelf } from './DiscoveryShelf';
import { feedSong, type BrowseItem } from '../services/ytBrowse';
import { usePlayer } from '../hooks/usePlayer';
import { enhanceCoverUrl, formatDuration } from '../utils/formatTime';
import { CollectionHeader } from './common/cards';

interface YtDetailsPageProps {
  kind: 'artist' | 'album' | 'playlist';
}

export const YtDetailsPage: React.FC<YtDetailsPageProps> = ({ kind }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { playQueue, currentSong, isPlaying, togglePlay } = usePlayer();
  const origin = useLocation().state?.item as BrowseItem | undefined;
  const {user} = useAuth();
  const pages = useInfiniteQuery({
    queryKey:['collection', user?.id, kind, id],
    initialPageParam:'',
    queryFn: async ({pageParam}):Promise<BrowsePageResult> => {
      if (pageParam) return continuePage(pageParam);
      const result = await collection(user?.id,kind+':'+id,()=>kind === 'artist' ? ytArtistPage(id!) : kind === 'album' ? ytAlbumPage(id!) : ytPlaylistPage(id!));
      if (!result.found) throw new Error('This '+kind+' is unavailable or private. Check your music account and retry.');
      return result;
    },
    getNextPageParam:(page,all)=>all.slice(0,-1).some(p=>p.cursor===page.cursor) ? undefined : page.cursor,
    staleTime:300000, gcTime:1800000, retry:1,
  });
  const data = pages.data?.pages[0];
  const loading = pages.isPending;
  const error = !data && pages.error?.message;
  const songs: BrowseItem[] = [...new Map<string,BrowseItem>((pages.data?.pages ?? [])
    .flatMap(page=>page.songs ?? []).map(item=>[item.id,item])).values()];
  const meta = data?.artist ?? data?.album ?? data?.playlist ?? origin;
  const coverUrl = enhanceCoverUrl(meta?.thumbnail || origin?.thumbnail);
  // All pages of an album share one palette, even when individual tracks have
  // separate thumbnail URLs or the browser cannot read pixels from the cover.
  const alternate = [origin?.thumbnail, ...songs.map(t=>t.thumbnail)].find(url=>url && url!==coverUrl);
  const albumArt = kind==='album' ? coverUrl || enhanceCoverUrl(alternate) : null;
  const albumSeed = albumArt || id || 'album';
  const {data: sampled} = useQuery({
    queryKey:['album-accent',albumSeed],
    enabled:!!albumArt,
    queryFn:()=>extractCardPalette(albumArt!,albumSeed),
    staleTime:Infinity,
  });
  const albumPalette = kind==='album' ? sampled ?? getFallbackPalette(albumSeed) : undefined;
  const title = meta?.title || origin?.title || (kind === 'playlist' ? 'Mix' : kind);
  const seconds = songs.reduce((sum,it) => sum + Number(it.duration || 0),0);
  const subtitle = [data?.subtitle || kind, data?.album?.year, data?.playlist?.author,
    songs.length && songs.length + ' tracks', seconds && Math.round(seconds/60) + ' min'].filter(Boolean).join(' · ');
  const ordered = songs.map(it => feedSong({...it, thumbnail: (kind==='album' && albumArt) || it.thumbnail || coverUrl || null,
      artists: it.artists?.length ? it.artists : kind==='artist' ? [{id:id!,name:title}] : data?.album?.artists,
      album: it.album ?? (kind === 'album' ? {id:id!,name:title} : null)}));
  function start(index = 0, shuffle = false) {
    const tracks = [...ordered];
    if (shuffle) for (let i=tracks.length-1; i>0; i--) {
      const j = Math.floor(Math.random()*(i+1));
      [tracks[i],tracks[j]] = [tracks[j],tracks[i]];
    }
    if (tracks.length) playQueue(tracks,index);
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-black">
        <Loader2 className="h-8 w-8 text-zinc-400 animate-spin" />
      </div>
    );
  }

  if (error || !data?.found) {
    return (
      <div className="flex flex-col items-center justify-center min-h-screen bg-black text-center gap-4 px-6">
        <button onClick={()=>pages.refetch()}>Retry</button>
        {origin?.thumbnail ? <img className="size-32 rounded-2xl object-cover" src={origin.thumbnail} alt=""/> : <Music className="h-10 w-10 text-zinc-600" />}
        {origin?.title && <h2 className="text-lg text-white">{origin.title}</h2>}
        <p className="text-zinc-400">{error || 'Not found'}</p>
        <button onClick={() => navigate(-1)} className="text-sm text-zinc-300 underline">
          Go back
        </button>
      </div>
    );
  }

  if (kind==='artist') return <ArtistPage key={id} title={title} cover={coverUrl} alternate={origin?.thumbnail} data={data}
    tracks={ordered} items={songs} onStart={start} onRetry={()=>void pages.refetch()}/>;

  const artists=data.album?.artists?.map(a=>button(a.name,a.id?()=>navigate('/artist/'+a.id):undefined));
  const sections:Section[]=[];
  if(artists?.length) sections.push({buttons:artists});
  sections.push({items:ordered.map((song,i)=>{
    const it=songs[i];
    const artistId=it.artists?.[0]?.id;
    const albumId=it.album?.id;
    const commands=[];
    if(artistId) commands.push(button('Go to artist',()=>navigate('/artist/'+artistId)));
    if(albumId && kind!=='album') commands.push(button('Go to album',()=>navigate('/album/'+albumId)));
    return {...track(song,()=>currentSong?.id===song.id ? togglePlay() : start(i),commands),
      duration:formatDuration(song.duration),
      subtitle:(it.explicit?'E · ':'')+(it.artists?.map(a=>a.name).join(', ') || song.artist?.name || title)};
  })});
  if(!ordered.length) sections.push({action:button('No tracks loaded · Retry',()=>pages.refetch())});
  if(pages.hasNextPage) sections.push({action:button(pages.isFetchingNextPage?'Loading…':pages.isFetchNextPageError?'Retry':'Load more tracks',
    pages.isFetching?undefined:()=>pages.fetchNextPage())});
  sections.push(...shelves(data.sections??[],item=>navigate('/'+(item.type==='playlist'?'ytplaylist':item.type)+'/'+encodeURIComponent(item.id),{state:{item}})));
  return (
    <NativeBrowse page={{key:kind+':'+id,title:kind==='album'?'Album':'Playlist',back:()=>navigate(-1),
      hero:{title,subtitle,alternate,art:coverUrl || albumArt,description:data.description,
        buttons:ordered.length?[button('Play',()=>start(),true),button('Shuffle',()=>start(0,true))]:[]},sections}}>{()=>(
    <div className="relative flex flex-col min-h-screen bg-black/90 pb-32">
      {coverUrl && (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
          <CoverImage fallback={null} src={coverUrl} alt="" className="w-full h-full object-cover opacity-25 blur-3xl scale-110" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/85 to-black" />
        </div>
      )}
      <div className="sticky top-0 z-20 bg-black/60 backdrop-blur-xl px-4 py-3 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 active:scale-90">
          <ArrowLeft className="h-6 w-6 text-white" />
        </button>
      </div>

      <CollectionHeader
        artworkUrl={coverUrl || albumArt} alternate={alternate}
        title={title}
        subtitle={subtitle}
        artSize={160}
        overline={kind === 'album' ? 'Album' : 'Playlist'}
      >
        {songs.length > 0 && <div className="flex items-center gap-3">
          <button
            onClick={() => start(0,true)}
            className="flex items-center gap-2 px-4 py-3 rounded-full bg-white/10 text-white font-bold active:scale-95 transition-transform"
            title="Shuffle"
          >
            <Shuffle className="h-5 w-5" /> Shuffle
          </button>
          <button
            onClick={() => start()}
            className="flex items-center gap-3 px-5 py-3 rounded-full bg-zinc-100 text-black font-bold active:scale-95 transition-transform"
          >
            <Play className="h-5 w-5 fill-current" /> Play
          </button>
        </div>
} </CollectionHeader>
      <div className="px-4">
        {data.album?.artists?.map(a => <button key={a.name} disabled={!a.id} onClick={() => navigate('/artist/'+a.id)}
          className="mr-2 mb-4 bg-zinc-800 rounded-full px-3 py-2 text-sm">{a.name}</button>)}
        {data.description && <details className="text-sm text-zinc-400 mb-4 whitespace-pre-line"><summary>About {title}</summary>{data.description}</details>}
        {songs.length === 0 && <button className="py-4 text-zinc-400" onClick={()=>pages.refetch()}>No tracks loaded · Retry</button>}
        <div className="space-y-2">
          {songs.map((it,i) => <AccentRow key={it.id} compact song={ordered[i]} sharedPalette={albumPalette}
            current={currentSong?.id===it.id} playing={isPlaying}
            subtitle={(it.explicit?'E · ':'')+(it.artists?.map(a=>a.name).join(', ') || ordered[i].artist?.name || title)}
            onPlay={()=>currentSong?.id===it.id ? togglePlay() : start(i)}>
            {ordered[i].duration && <span className="text-xs opacity-75">{formatDuration(ordered[i].duration)}</span>}
            {it.artists?.[0]?.id && <button className="text-xs px-1 py-3" onClick={()=>navigate('/artist/'+it.artists![0].id)}>Artist ↗</button>}
            {it.album?.id && kind !== 'album' && <button className="text-xs px-1 py-3" onClick={()=>navigate('/album/'+it.album!.id)}>Album ↗</button>}
          </AccentRow>)}
        </div>
      </div>
      {pages.hasNextPage && <button className="m-4 py-3 rounded-full bg-zinc-800" disabled={pages.isFetching}
        onClick={()=>pages.fetchNextPage()}>{pages.isFetchingNextPage ? 'Loading…' : pages.isFetchNextPageError ? 'Retry loading tracks' : 'Load more tracks'}</button>}
      {data.sections?.map((s,i) => <DiscoveryShelf key={i} shelf={{...s,items:s.items.filter(it=>it.type !== 'song')}}/>)}
    </div>)}
    </NativeBrowse>
  );
};
export default YtDetailsPage;
