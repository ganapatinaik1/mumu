import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Play, Shuffle, Loader2, Music, Album } from 'lucide-react';
import { ytArtistPage, ytAlbumPage, ytPlaylistPage, type BrowsePageResult } from '../services/ytBrowse';
import { streamYTMusicTrack, type YTMusicResult } from '../services/songs';
import { usePlayer } from '../hooks/usePlayer';
import { resolveCover, enhanceCoverUrl } from '../utils/formatTime';

interface YtDetailsPageProps {
  kind: 'artist' | 'album' | 'playlist';
}

export const YtDetailsPage: React.FC<YtDetailsPageProps> = ({ kind }) => {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { playSong } = usePlayer();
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
  }, [kind, id]);

  const loadAndPlay = async (item: any, queue?: any[]) => {
    try {
      const track: YTMusicResult = {
        id: item.id,
        title: item.title,
        artist: item.artists?.[0]?.name ?? 'Unknown Artist',
        duration: null,
        thumbnail: item.thumbnail ?? null,
        url: `https://music.youtube.com/watch?v=${item.id}`,
      };
      const song = await streamYTMusicTrack(track);
      const q = queue && queue.length > 0
        ? await Promise.all(queue.slice(0, 30).map((it: any) => streamYTMusicTrack({ id: it.id, title: it.title, artist: it.artists?.[0]?.name ?? 'Unknown Artist', duration: null, thumbnail: it.thumbnail ?? null, url: `https://music.youtube.com/watch?v=${it.id}` }).catch(() => null)))
        : [song];
      playSong(song, q.filter((x): x is NonNullable<typeof x> => x != null));
    } catch (e) {
      // ignore
    }
  };

  const shufflePlay = async (list: any[]) => {
    if (!list || list.length === 0) return;
    const shuffled = [...list].sort(() => Math.random() - 0.5);
    // load first, then queue the rest in shuffled order
    try {
      const first = await streamYTMusicTrack({
        id: shuffled[0].id,
        title: shuffled[0].title,
        artist: shuffled[0].artists?.[0]?.name ?? 'Unknown Artist',
        duration: null,
        thumbnail: shuffled[0].thumbnail ?? null,
        url: `https://music.youtube.com/watch?v=${shuffled[0].id}`,
      });
      const queue = await Promise.all(
        shuffled.slice(1).map((it) =>
          streamYTMusicTrack({
            id: it.id,
            title: it.title,
            artist: it.artists?.[0]?.name ?? 'Unknown Artist',
            duration: null,
            thumbnail: it.thumbnail ?? null,
            url: `https://music.youtube.com/watch?v=${it.id}`,
          }).catch(() => null)
        )
      );
      playSong(first, queue.filter((q): q is typeof first => q != null));
    } catch {
      // ignore
    }
  };

  const coverUrl = enhanceCoverUrl(
    kind === 'artist' ? data?.artist?.thumbnail : kind === 'album' ? data?.album?.thumbnail : (data as any)?.playlist?.thumbnail,
  );
  const title =
    kind === 'artist' ? data?.artist?.title : kind === 'album' ? data?.album?.title : (data as any)?.playlist?.title;
  const subtitle =
    kind === 'artist'
      ? 'Artist'
      : kind === 'album'
        ? data?.album?.artists?.map((a: any) => a.name).join(', ') || 'Album'
        : 'Playlist';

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
        <Music className="h-10 w-10 text-zinc-600" />
        <p className="text-zinc-400">{error || 'Not found'}</p>
        <button onClick={() => navigate(-1)} className="text-sm text-zinc-300 underline">
          Go back
        </button>
      </div>
    );
  }

  const songs = (kind === 'album' ? data.songs : data.songs) || [];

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

      <div className="px-6 pb-6 flex flex-col sm:flex-row sm:items-end gap-5">
        <div className="w-36 h-36 rounded-xl overflow-hidden bg-zinc-800 flex-shrink-0">
          {coverUrl ? (
            <img src={coverUrl} alt={title} className="w-full h-full object-cover" />
          ) : (
            <div className="w-full h-full flex items-center justify-center">
              {kind === 'artist' ? <Music className="h-10 w-10 text-zinc-500" /> : <Album className="h-10 w-10 text-zinc-500" />}
            </div>
          )}
        </div>
        <div className="min-w-0">
          <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 mb-1">
            {kind === 'artist' ? 'Artist' : 'Album'}
          </p>
          <h1 className="text-3xl font-bold text-white leading-tight">{title}</h1>
          <p className="text-sm text-zinc-400 mt-1 truncate">{subtitle}</p>
        </div>
      </div>

      <div className="px-6 pb-4">
        <div className="flex items-center gap-3">
          <button
            onClick={() => songs && songs.length > 0 && shufflePlay(songs)}
            className="flex items-center gap-2 px-4 py-3 rounded-full bg-white/10 text-white font-bold active:scale-95 transition-transform"
            title="Shuffle"
          >
            <Shuffle className="h-5 w-5" /> Shuffle
          </button>
          <button
            onClick={() => songs && songs.length > 0 && loadAndPlay(songs[0], songs)}
            className="flex items-center gap-3 px-5 py-3 rounded-full bg-zinc-100 text-black font-bold active:scale-95 transition-transform"
          >
            <Play className="h-5 w-5 fill-current" /> Play
          </button>
        </div>
      </div>

      <div className="px-4">
        <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 px-2 pb-2">
          {kind === 'artist' ? 'Tracks' : 'Tracks'}
        </p>
        {songs && songs.length > 0 ? (
          <div className="flex flex-col">
            {songs.map((item: any, idx: number) => {
              const cover = resolveCover({ cover_image_url: item.thumbnail, album: { cover_image_url: null } });
              return (
                <button
                  key={`${item.id}-${idx}`}
                  onClick={() => loadAndPlay(item, [item])}
                  className="flex items-center gap-3 px-2 py-2 rounded-lg active:bg-white/5 text-left"
                >
                  <span className="w-6 text-center text-sm text-zinc-500">{idx + 1}</span>
                  <div className="w-10 h-10 rounded-md overflow-hidden bg-neutral-800 flex-shrink-0">
                    {cover ? <img src={cover} alt="" className="w-full h-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500 m-auto" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {item.artists?.map((a: any) => a.name).join(', ') || 'Unknown Artist'}
                    </p>
                  </div>
                  {item.duration && <span className="text-xs text-zinc-500">{item.duration}</span>}
                </button>
              );
            })}
          </div>
        ) : (
          <p className="text-zinc-500 text-sm px-2 py-4">No tracks found.</p>
        )}

        {kind === 'artist' && data.albums && data.albums.length > 0 && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 px-2 pb-2 mt-4">Albums</p>
            <div className="flex flex-col">
              {data.albums.map((item: any, idx: number) => (
                <button
                  key={`${item.id}-a-${idx}`}
                  onClick={() => navigate(`/album/${item.id}`)}
                  className="flex items-center gap-3 px-2 py-2 rounded-lg active:bg-white/5 text-left"
                >
                  <div className="w-10 h-10 rounded-md overflow-hidden bg-neutral-800 flex-shrink-0">
                    {item.thumbnail ? <img src={enhanceCoverUrl(item.thumbnail) ?? ''} alt="" className="w-full h-full object-cover" /> : <Music className="h-4 w-4 text-zinc-500 m-auto" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-white truncate">{item.title}</p>
                    <p className="text-xs text-zinc-400 truncate">{item.year ?? 'Album'}</p>
                  </div>
                </button>
              ))}
            </div>
          </>
        )}

        {kind === 'artist' && data.related && data.related.some((r: any) => r.type === 'artist') && (
          <>
            <p className="text-xs font-bold uppercase tracking-widest text-zinc-400 px-2 pb-2 mt-4">Related artists</p>
            <div className="flex gap-3 overflow-x-auto px-2 pb-4">
              {data.related.filter((r: any) => r.type === 'artist').map((r: any, idx: number) => (
                <button
                  key={`rel-${r.id}-${idx}`}
                  onClick={() => navigate(`/artist/${r.id}`)}
                  className="flex flex-col items-center gap-2 w-[28%] flex-shrink-0 text-left"
                >
                  <div className="w-full aspect-square rounded-full overflow-hidden bg-neutral-800">
                    {r.thumbnail ? <img src={enhanceCoverUrl(r.thumbnail) ?? ''} alt="" className="w-full h-full object-cover" /> : <Music className="h-6 w-6 text-zinc-500 m-auto" />}
                  </div>
                  <p className="text-xs font-semibold text-white truncate w-full">{r.title}</p>
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
};

export default YtDetailsPage;