import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { Search as SearchIcon, Music, Mic, Disc, User, X, Loader2, Play } from 'lucide-react';
import { useSearch } from '../hooks/useSearch';
import { usePlayer } from '../hooks/usePlayer';
import { SONGS_QUERY_KEY } from '../hooks/useSongs';
import {
  searchYTMusic,
  streamYTMusicTrack,
  type YTMusicResult,
} from '../services/songs';
import { searchYTMusicClient } from '../services/ytmusicClient';
import { resolveCover, formatDuration } from '../utils/formatTime';
import { enhanceCoverUrl } from '../utils/formatTime';
import { GridCard } from '../components/common/cards';
import { continuePage, ytBrowseSearch, type BrowseItem } from '../services/ytBrowse';
import { FavoriteButton } from '../components/common/FavoriteButton';
import type { SearchCategory } from '../types/search';
import type { Song, Artist, Album } from '../types/music';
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
const CoverThumb: React.FC<{ url: string | null; fallback: React.ReactNode }> = ({ url, fallback }) => {
  const enhanced = enhanceCoverUrl(url);
  return (
    <div className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-800 flex-shrink-0 flex items-center justify-center">
      {enhanced ? <img src={enhanced} alt="" loading="lazy" className="w-full h-full object-cover" /> : fallback}
    </div>
  );
};

const SongRow: React.FC<{ song: Song; queue: Song[] }> = ({ song, queue }) => {
  const { playSong, currentSong, isPlaying, togglePlay } = usePlayer();
  const isCurrent = currentSong?.id === song.id;
  const cover = resolveCover(song);
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => isCurrent ? togglePlay() : playSong(song, queue)}
    >
      <CoverThumb url={cover} fallback={<Music className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className={`text-sm font-semibold truncate ${isCurrent ? 'text-zinc-300' : 'text-white'}`}>{song.title}</p>
        <p className="text-xs text-zinc-400 truncate">{song.artist?.name ?? 'Unknown Artist'}</p>
      </div>
      <div onClick={(e) => e.stopPropagation()}>
        <FavoriteButton songId={song.id} size="sm" />
      </div>
      <span className="text-xs text-zinc-500 flex-shrink-0">{formatDuration(song.duration)}</span>
      {isCurrent && isPlaying && <div className="w-1.5 h-1.5 rounded-full bg-zinc-400 animate-pulse flex-shrink-0" />}
    </button>
  );
};

const ArtistRow: React.FC<{ artist: Artist }> = ({ artist }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/artist/${artist.id}`)}
    >
      <CoverThumb url={artist.image_url ?? null} fallback={<Mic className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{artist.name}</p>
        <p className="text-xs text-zinc-500">Artist</p>
      </div>
    </button>
  );
};

const AlbumRow: React.FC<{ album: Album }> = ({ album }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/album/${album.id}`)}
    >
      <CoverThumb url={album.cover_image_url ?? null} fallback={<Disc className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{album.title}</p>
        <p className="text-xs text-zinc-500 truncate">{album.artist?.name ?? 'Album'} · {album.release_year ?? ''}</p>
      </div>
    </button>
  );
};

const UserRow: React.FC<{ profile: Profile }> = ({ profile }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/user/${profile.username}`)}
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

const SoundCloudRow: React.FC<{
  item: YTMusicResult;
  downloadingId: string | null;
  onSelect: (item: YTMusicResult) => void;
}> = ({ item, downloadingId, onSelect }) => {
  const isDownloading = downloadingId === item.id;
  return (
    <button
      disabled={Boolean(downloadingId)}
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left disabled:opacity-60"
      onClick={() => onSelect(item)}
    >
      <CoverThumb url={item.thumbnail} fallback={<Music className="h-5 w-5 text-zinc-400" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold truncate text-white">{item.title}</p>
        <p className="text-xs text-zinc-400 truncate">{item.artist}</p>
      </div>
      <span className="text-xs text-zinc-500 flex-shrink-0">{formatDuration(item.duration)}</span>
      {isDownloading ? (
        <Loader2 className="h-4 w-4 text-zinc-200 animate-spin flex-shrink-0" />
      ) : (
        <Play className="h-4 w-4 text-zinc-400 flex-shrink-0" />
      )}
    </button>
  );
};

// ─── Main Search Page ─────────────────────────────────────────
export const Search: React.FC = () => {
  const nav = useNavigate();
  const [input, setInput] = useState('');
  const [category, setCategory] = useState<SearchCategory>('all');
  const query = useDebounce(input, 300);
  const scQuery = useDebounce(input, 350);
  const queryClient = useQueryClient();
  const { playSong } = usePlayer();

  const { data, isLoading, isError, error } = useSearch(query);

  const [ytResults, setYtResults] = useState<YTMusicResult[]>([]);
  const [ytLoading, setYtLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const {user} = useAuth();
  const term = query.trim();
  const browse = useInfiniteQuery({
    queryKey:['native-search',user?.id,category,term],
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
    getNextPageParam:last=>last.cursors.length ? last.cursors : undefined,
  });
  const nativeLoading = browse.isLoading;
  const items = browse.data?.pages.flatMap(page=>page.items) ?? [];
  const byType = (type:BrowseItem['type'])=>[...new Map(items.filter(i=>i.type===type).map(i=>[i.id,i])).values()];
  const nativeRes = {artist:byType('artist'),album:byType('album'),playlist:byType('playlist')};

  useEffect(() => {
    const trimmed = scQuery.trim();
    if (trimmed.length < 3) {
      setYtResults([]);
      setYtLoading(false);
      return;
    }
    const controller = new AbortController();
    setYtLoading(true);

    searchYTMusicClient(trimmed)
      .then((res) => {
        if (!controller.signal.aborted) {
          if (res.length > 0) {
            setYtResults(res);
          } else {
            return searchYTMusic(trimmed, controller.signal).then((fallback) => {
              if (!controller.signal.aborted) setYtResults(fallback);
            });
          }
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          searchYTMusic(trimmed, controller.signal)
            .then((fallback) => {
              if (!controller.signal.aborted) setYtResults(fallback);
            })
            .catch(() => {});
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setYtLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [scQuery]);

  const handleSelectYTMusic = async (item: YTMusicResult) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    try {
      const song = await streamYTMusicTrack(item);
      queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
      playSong(song, [song]);
    } catch {
      // silently ignore
    } finally {
      setDownloadingId(null);
    }
  };

  const hasBrowse = Boolean(nativeRes && (nativeRes.artist.length || nativeRes.album.length || nativeRes.playlist.length));
  const totalResults = data
    ? data.songs.length + data.artists.length + data.albums.length + data.users.length
    : 0;

  const show = (cat: SearchCategory) => category === 'all' || category === cat;

  return (
    <div className="flex flex-col min-h-screen bg-black/90 pb-32">
      {/* ── Header ── */}
      <div className="sticky top-0 z-20 bg-black/95 backdrop-blur-xl pt-safe">
        <div className="px-4 pt-4 pb-2">
          <h1 className="text-2xl font-extrabold text-white font-outfit mb-3">Search</h1>
          {/* Search bar */}
          <div className="relative flex items-center">
            <SearchIcon className="absolute left-3.5 h-4 w-4 text-zinc-400 pointer-events-none" />
            <input
              type="text"
              inputMode="search"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Songs, artists, albums, people…"
              className="w-full pl-10 pr-10 py-3 bg-neutral-900 border border-white/5 rounded-2xl text-white placeholder-zinc-500 text-sm focus:outline-none focus:border-zinc-500/50 transition-colors"
              autoComplete="off"
              autoCorrect="off"
              spellCheck={false}
            />
            {input && (
              <button
                className="absolute right-3.5 text-zinc-500 active:text-white"
                onClick={() => setInput('')}
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>
        </div>

        {/* Category tabs */}
        <div className="flex gap-2 px-4 pb-3 overflow-x-auto scrollbar-none">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              onClick={() => setCategory(c.id)}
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
        {/* Empty input */}
        {!query && (
          <div className="flex flex-col items-center justify-center pt-24 text-center px-8">
            <div className="w-16 h-16 rounded-full bg-neutral-900 flex items-center justify-center mb-4">
              <SearchIcon className="h-7 w-7 text-zinc-600" />
            </div>
            <p className="text-zinc-400 text-sm">Search for songs, artists, albums, or people</p>
          </div>
        )}

        {/* Loading */}
        {query && isLoading && (
          <div className="flex items-center justify-center pt-16">
            <Loader2 className="h-6 w-6 text-zinc-300 animate-spin" />
          </div>
        )}

        {/* Error */}
        {query && isError && (
          <div className="px-4 pt-8 text-center">
            <p className="text-red-400 text-sm">{(error as Error).message}</p>
          </div>
        )}

        {browse.isError && <button className="px-4 py-3 text-zinc-300" onClick={()=>browse.refetch()}>Retry music search</button>}
        {/* No results */}
        {query && !isLoading && !nativeLoading && !browse.isError && !hasBrowse && !isError && totalResults === 0 && !ytLoading && ytResults.length === 0 && (
          <div className="flex flex-col items-center justify-center pt-20 px-8 text-center">
            <p className="text-white font-semibold mb-1">No results for "{query}"</p>
            <p className="text-zinc-500 text-sm">Try a different search term.</p>
          </div>
        )}

        {/* Results */}
        {(nativeLoading || hasBrowse || (data && totalResults > 0) || ytResults.length > 0 || ytLoading) && (
          <div className="py-2">
            {category === 'all' && nativeRes?.artist[0] && (
              <button className="mx-4 mb-4 flex items-center gap-4 rounded-2xl bg-zinc-900 p-4 text-left w-[calc(100%-2rem)]" onClick={()=>nav('/artist/'+nativeRes.artist[0].id)}>
                <img className="size-20 rounded-full object-cover" src={nativeRes.artist[0].thumbnail || undefined} alt=""/>
                <div><p className="text-xs text-zinc-400">Artist</p><p className="text-xl text-white font-bold">{nativeRes.artist[0].title}</p>
                <p className="text-sm text-zinc-400">{nativeRes.artist[0].subtitle}</p></div>
              </button>
            )}
            {show('songs') && data && data.songs.length > 0 && (
              <section>
                <SectionHeader label="Songs" />
                {data.songs.map((s) => <SongRow key={s.id} song={s} queue={data.songs} />)}
              </section>
            )}
            {show('songs') && (ytResults.length > 0 || ytLoading) && (
              <section className="mt-2">
                <div className="flex items-center justify-between pr-4">
                  <SectionHeader label="More Results" />
                  {ytLoading && (
                    <Loader2 className="h-3.5 w-3.5 text-zinc-400 animate-spin" />
                  )}
                </div>
                {ytResults.map((item) => (
                  <SoundCloudRow
                    key={`yt-${item.id}`}
                    item={item}
                    downloadingId={downloadingId}
                    onSelect={handleSelectYTMusic}
                  />
                ))}
              </section>
            )}
             {show('artists') && nativeLoading && <div className="px-4 py-3"><Loader2 className="h-5 w-5 text-zinc-500 animate-spin" /></div>}
        {show('artists') && nativeRes && nativeRes.artist.length > (category === 'all' ? 1 : 0) && (
          <div className="pb-5">
            <SectionHeader label="Artists" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4">
              {nativeRes.artist.slice(category === "all" ? 1 : 0).map((item) => (
                <GridCard
                  key={item.id}
                  title={item.title}
                  artworkUrl={item.thumbnail}
                  circular
                  size={144}
                  subtitle={item.subtitle || "Artist"}
                  onClick={() => nav(`/artist/${item.id}`)}
                  
                />
              ))}
            </div>
          </div>
        )}
        {show('albums') && nativeLoading && <div className="px-4 py-3"><Loader2 className="h-5 w-5 text-zinc-500 animate-spin" /></div>}
        {show('albums') && nativeRes && nativeRes.album.length > 0 && (
          <div className="pb-5">
            <SectionHeader label="Albums" />
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4">
              {nativeRes.album.map((item) => (
                <GridCard
                  key={item.id}
                  title={item.title}
                  subtitle={[item.artists?.[0]?.name || 'Album', item.year].filter(Boolean).join(' · ')}
                  artworkUrl={item.thumbnail}
                  size={144}
                  onClick={() => nav(`/album/${item.id}`)}
                />
              ))}
            </div>
          </div>
        )}
        {show('artists') && !nativeRes?.artist.length && data && data.artists.length > 0 && (
              <section>
                <SectionHeader label="Artists" />
                {data.artists.map((a) => <ArtistRow key={a.id} artist={a} />)}
              </section>
            )}
            {show('albums') && !nativeRes?.album.length && data && data.albums.length > 0 && (
              <section>
                <SectionHeader label="Albums" />
                {data.albums.map((a) => <AlbumRow key={a.id} album={a} />)}
              </section>
            )}
            {show('playlists') && nativeLoading && <div className="px-4 py-3"><Loader2 className="h-5 w-5 text-zinc-500 animate-spin" /></div>}
            {show('playlists') && nativeRes && nativeRes.playlist.length > 0 && (
              <div className="pb-5">
                <SectionHeader label="Playlists" />
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-x-3 gap-y-4">
                  {nativeRes.playlist.map((item) => (
                    <GridCard
                      key={item.id}
                      title={item.title}
                      subtitle={item.author || item.subtitle || "Playlist"}
                      artworkUrl={item.thumbnail}
                      size={144}
                      onClick={() => nav(`/ytplaylist/${item.id}`)}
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
                {data.users.map((u) => <UserRow key={u.id} profile={u} />)}
              </section>
            )}
          </div>
        )}
      </div>
    </div>
  );
};

export default Search;
