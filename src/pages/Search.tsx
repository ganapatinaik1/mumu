import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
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
import { ytBrowseSearch, type BrowseItem } from '../services/ytBrowse';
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

const NativeArtistRow: React.FC<{ item: BrowseItem }> = ({ item }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/artist/${item.id}`)}
    >
      <CoverThumb url={item.thumbnail} fallback={<Mic className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{item.title}</p>
        <p className="text-xs text-zinc-500">Artist</p>
      </div>
    </button>
  );
};

const NativeAlbumRow: React.FC<{ item: BrowseItem }> = ({ item }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/album/${item.id}`)}
    >
      <CoverThumb url={item.thumbnail} fallback={<Disc className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{item.title}</p>
        <p className="text-xs text-zinc-500">
          {item.artists?.[0]?.name ?? 'Album'} {item.year ? `· ${item.year}` : ''}
        </p>
      </div>
    </button>
  );
};

const NativePlaylistRow: React.FC<{ item: BrowseItem }> = ({ item }) => {
  const nav = useNavigate();
  return (
    <button
      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left"
      onClick={() => nav(`/ytplaylist/${item.id}`)}
    >
      <CoverThumb url={item.thumbnail} fallback={<Music className="h-5 w-5 text-zinc-300/60" />} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-white truncate">{item.title}</p>
        <p className="text-xs text-zinc-500">Playlist</p>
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
  const [nativeRes, setNativeRes] = useState<Record<string, BrowseItem[]> | null>(null);
  const [nativeLoading, setNativeLoading] = useState(false);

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

  useEffect(() => {
    const wantBrowse = category === 'artists' || category === 'albums' || category === 'playlists';
    if (!wantBrowse || query.trim().length < 2) {
      setNativeRes(null);
      return;
    }
    const controller = new AbortController();
    setNativeLoading(true);
    ytBrowseSearch(query.trim(), category === 'artists' ? 'artists' : category === 'albums' ? 'albums' : 'playlists')
      .then((res: Record<string, BrowseItem[]>) => {
        if (!controller.signal.aborted) setNativeRes(res);
      })
      .catch(() => {})
      .finally(() => {
        if (!controller.signal.aborted) setNativeLoading(false);
      });
    return () => controller.abort();
  }, [category, query]);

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

        {/* No results */}
        {query && !isLoading && !isError && totalResults === 0 && !ytLoading && ytResults.length === 0 && (
          <div className="flex flex-col items-center justify-center pt-20 px-8 text-center">
            <p className="text-white font-semibold mb-1">No results for "{query}"</p>
            <p className="text-zinc-500 text-sm">Try a different search term.</p>
          </div>
        )}

        {/* Results */}
        {((data && totalResults > 0) || ytResults.length > 0 || ytLoading) && (
          <div className="py-2">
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
        {show('artists') && nativeRes && nativeRes.artist.length > 0 && (
          <div className="pb-4">
            <SectionHeader label="Artists" />
            {nativeRes.artist.map((item) => (
              <NativeArtistRow key={item.id} item={item} />
            ))}
            {nativeRes.artist.length === 0 && data && data.artists.length > 0 && data.artists.map((a) => (
              <ArtistRow key={a.id} artist={a} />
            ))}
          </div>
        )}
        {show('albums') && nativeLoading && <div className="px-4 py-3"><Loader2 className="h-5 w-5 text-zinc-500 animate-spin" /></div>}
        {show('albums') && nativeRes && nativeRes.album.length > 0 && (
          <div className="pb-4">
            <SectionHeader label="Albums" />
            {nativeRes.album.map((item) => (
              <NativeAlbumRow key={item.id} item={item} />
            ))}
            {nativeRes.album.length === 0 && data && data.albums.length > 0 && data.albums.map((a) => (
              <AlbumRow key={a.id} album={a} />
            ))}
          </div>
        )}
        {show('artists') && data && data.artists.length > 0 && (
              <section>
                <SectionHeader label="Artists" />
                {data.artists.map((a) => <ArtistRow key={a.id} artist={a} />)}
              </section>
            )}
            {show('albums') && data && data.albums.length > 0 && (
              <section>
                <SectionHeader label="Albums" />
                {data.albums.map((a) => <AlbumRow key={a.id} album={a} />)}
              </section>
            )}
            {show('playlists') && nativeLoading && <div className="px-4 py-3"><Loader2 className="h-5 w-5 text-zinc-500 animate-spin" /></div>}
            {show('playlists') && nativeRes && nativeRes.playlist.length > 0 && (
              <div className="pb-4">
                <SectionHeader label="Playlists" />
                {nativeRes.playlist.map((item) => (
                  <NativePlaylistRow key={item.id} item={item} />
                ))}
              </div>
            )}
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
