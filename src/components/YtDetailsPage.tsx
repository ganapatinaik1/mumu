import React, { useEffect, useState } from 'react';
import { useParams, useNavigate, useLocation } from 'react-router-dom';
import { ArrowLeft, Play, Shuffle, Loader2, Music } from 'lucide-react';
import { ytArtistPage, ytAlbumPage, ytPlaylistPage, type BrowsePageResult } from '../services/ytBrowse';
import { DiscoveryShelf } from './DiscoveryShelf';
import { feedSong, type BrowseItem } from '../services/ytBrowse';
import { usePlayer } from '../hooks/usePlayer';
import { enhanceCoverUrl } from '../utils/formatTime';
import { CollectionHeader } from './common/cards';

interface YtDetailsPageProps {
  kind: 'artist' | 'album' | 'playlist';
}

export const YtDetailsPage: React.FC<YtDetailsPageProps> = ({ kind }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { playQueue, currentSong, isPlaying, togglePlay } = usePlayer();
  const origin = useLocation().state?.item as BrowseItem | undefined;
  const [retry, setRetry] = useState(0);
  const [data, setData] = useState<BrowsePageResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    const run = kind === 'artist' ? ytArtistPage(id!) : kind === 'album' ? ytAlbumPage(id!) : ytPlaylistPage(id!);
    run
      .then((res: BrowsePageResult) => {
        if (!cancelled) {
          setData(res);
          if (!res?.found) setError('Could not load this page.');
        }
      })
      .catch((e: any) => {
        if (!cancelled) setError(e?.message || 'Failed to load.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [kind, id, retry]);

  const songs: BrowseItem[] = data?.songs ?? [];
  const meta = data?.artist ?? data?.album ?? data?.playlist ?? origin;
  const coverUrl = enhanceCoverUrl(meta?.thumbnail || origin?.thumbnail);
  const title = meta?.title || origin?.title || 'Mix';
  const seconds = songs.reduce((sum,it) => sum + Number(it.duration || 0),0);
  const subtitle = [data?.subtitle || kind, data?.album?.year, data?.playlist?.author,
    songs.length && songs.length + ' tracks', seconds && Math.round(seconds/60) + ' min'].filter(Boolean).join(' · ');
  function start(index = 0, shuffle = false) {
    const tracks = songs.map(it => feedSong({...it, thumbnail: it.thumbnail || coverUrl || null,
      artists: it.artists?.length ? it.artists : data?.album?.artists,
      album: it.album ?? (kind === 'album' ? {id:id!,name:title} : null)}));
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
        <button onClick={()=>setRetry(v=>v+1)}>Retry</button>
        <Music className="h-10 w-10 text-zinc-600" />
        <p className="text-zinc-400">{error || 'Not found'}</p>
        <button onClick={() => navigate(-1)} className="text-sm text-zinc-300 underline">
          Go back
        </button>
      </div>
    );
  }

  return (
    <div className="relative flex flex-col min-h-screen bg-black/90 pb-32">
      {coverUrl && (
        <div className="fixed inset-0 -z-10 overflow-hidden pointer-events-none">
          <img src={coverUrl} alt="" className="w-full h-full object-cover opacity-25 blur-3xl scale-110" />
          <div className="absolute inset-0 bg-gradient-to-b from-black/60 via-black/85 to-black" />
        </div>
      )}
      <div className="sticky top-0 z-20 bg-black/60 backdrop-blur-xl px-4 py-3 flex items-center gap-3">
        <button onClick={() => navigate(-1)} className="p-2 -ml-2 active:scale-90">
          <ArrowLeft className="h-6 w-6 text-white" />
        </button>
      </div>

      <CollectionHeader
        artworkUrl={coverUrl}
        title={title}
        subtitle={subtitle}
        circular={kind === 'artist'}
        artSize={160}
        overline={kind === 'artist' ? 'Artist' : kind === 'album' ? 'Album' : 'Playlist'}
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
        {songs.length === 0 && <button className="py-4 text-zinc-400" onClick={()=>setRetry(v=>v+1)}>No tracks loaded · Retry</button>}
        {songs.map((it,i) => {
          const time = Number(it.duration);
          return <div key={it.id+i} className="flex items-center gap-3 py-2">
            <button onClick={()=>currentSong?.id === it.id ? togglePlay() : start(i)} className="flex flex-1 min-w-0 items-center gap-3 text-left">
              {it.thumbnail || coverUrl ? <img loading="lazy" className="size-12 rounded-lg object-cover" src={it.thumbnail || coverUrl!} alt=""/> : <Music/>}
              <div className="min-w-0">
                <p className="truncate font-semibold">{currentSong?.id === it.id && isPlaying ? 'Ⅱ ' : ''}{it.title}</p>
                <p className="truncate text-xs text-zinc-400">{it.explicit && 'E · '}{it.artists?.map(a=>a.name).join(', ') || title}</p>
              </div>
            </button>
            {time>0 && <span className="text-xs text-zinc-400">{Math.floor(time/60)}:{String(time%60).padStart(2,'0')}</span>}
            {it.album?.id && kind !== 'album' && <button className="text-xs text-zinc-300 py-3" onClick={()=>navigate('/album/'+it.album!.id)}>Album ↗</button>}
          </div>;
        })}
      </div>
      {data.sections?.map((s,i) => <DiscoveryShelf key={i} shelf={{...s,items:s.items.filter(it=>it.type !== 'song')}}/>)}
    </div>
  );
};
export default YtDetailsPage;
