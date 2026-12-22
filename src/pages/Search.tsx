import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { Search as SearchIcon, Music, Mic, Disc, User, X, Loader2, Download, Check, Ban } from 'lucide-react';
import { useSearch } from '../hooks/useSearch';
import { usePlayer } from '../hooks/usePlayer';
import { SONGS_QUERY_KEY } from '../hooks/useSongs';
import {
  searchSoundCloud,
  downloadSoundCloudTrack,
  searchTorrents,
  downloadTorrent,
  getTorrentJob,
  type SoundCloudResult,
  type TorrentSearchResult,
} from '../services/songs';
import { normalizeSong } from '../services/normalize';
import { resolveCover, formatDuration } from '../utils/formatTime';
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
  { id: 'users',   label: 'People'  },
];

// ─── Result row components ────────────────────────────────────
const CoverThumb: React.FC<{ url: string | null; fallback: React.ReactNode }> = ({ url, fallback }) => (
  <div className="w-12 h-12 rounded-lg overflow-hidden bg-neutral-800 flex-shrink-0 flex items-center justify-center">
    {url ? <img src={url} alt="" className="w-full h-full object-cover" /> : fallback}
  </div>
);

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
  item: SoundCloudResult;
  downloadingId: string | null;
  onSelect: (item: SoundCloudResult) => void;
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
        <p className="text-xs text-zinc-400 truncate">
          {item.artist} · SoundCloud
        </p>
      </div>
      <span className="text-xs text-zinc-500 flex-shrink-0">{formatDuration(item.duration)}</span>
      {isDownloading ? (
        <Loader2 className="h-4 w-4 text-zinc-200 animate-spin flex-shrink-0" />
      ) : (
        <Download className="h-4 w-4 text-zinc-400 flex-shrink-0" />
      )}
    </button>
  );
};

// ─── Main Search Page ─────────────────────────────────────────
export const Search: React.FC = () => {
  const [input, setInput] = useState('');
  const [category, setCategory] = useState<SearchCategory>('all');
  const query = useDebounce(input, 300);
  const scQuery = useDebounce(input, 600);
  const queryClient = useQueryClient();
  const { playSong } = usePlayer();

  const { data, isLoading, isError, error } = useSearch(query);

  const [scResults, setScResults] = useState<SoundCloudResult[]>([]);
  const [scLoading, setScLoading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [scError, setScError] = useState<string | null>(null);

  const [torrentResults, setTorrentResults] = useState<TorrentSearchResult[]>([]);
  const [torrentLoading, setTorrentLoading] = useState(false);
  const [torrentError, setTorrentError] = useState<string | null>(null);
  const [downloadingTorrentId, setDownloadingTorrentId] = useState<string | null>(null);
  const [queuedTorrentIds, setQueuedTorrentIds] = useState<Set<string>>(new Set());

  useEffect(() => {
    const trimmed = scQuery.trim();
    if (trimmed.length < 3) {
      setScResults([]);
      setScError(null);
      setScLoading(false);
      setTorrentResults([]);
      setTorrentError(null);
      setTorrentLoading(false);
      return;
    }
    const controller = new AbortController();
    setScLoading(true);
    setScError(null);
    setTorrentLoading(true);
    setTorrentError(null);

    searchSoundCloud(trimmed, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setScResults(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setScError(err?.message || 'SoundCloud search failed');
      })
      .finally(() => {
        if (!controller.signal.aborted) setScLoading(false);
      });

    searchTorrents(trimmed, controller.signal)
      .then((res) => {
        if (!controller.signal.aborted) setTorrentResults(res);
      })
      .catch((err) => {
        if (!controller.signal.aborted) setTorrentError(err?.message || 'Torrent search failed');
      })
      .finally(() => {
        if (!controller.signal.aborted) setTorrentLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [scQuery]);

  const handleDownloadTorrent = async (item: TorrentSearchResult) => {
    if (item.tooLarge) {
      setTorrentError(`Skipped "${item.title}" (${item.sizeMb} MB > 20 MB limit)`);
      return;
    }
    if (downloadingTorrentId) return;
    setDownloadingTorrentId(item.id);
    setTorrentError(null);
    try {
      const res = await downloadTorrent(item);
      if (typeof res.torrentId === 'number') {
        for (let i = 0; i < 60; i++) {
          await new Promise((r) => setTimeout(r, 2000));
          const job = await getTorrentJob(res.torrentId);
          if (job.status === 'done' && job.song) {
            const song = normalizeSong(job.song);
            setQueuedTorrentIds((prev) => new Set(prev).add(item.id));
            queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
            playSong(song, [song]);
            break;
          }
          if (job.status === 'error') {
            setTorrentError(job.error || 'Torrent download failed');
            break;
          }
        }
      } else {
        setTorrentError('Torrent queued in rqbit (waiting for peers)');
      }
    } catch (err: any) {
      setTorrentError(err?.message || 'Failed to send to rqbit');
    } finally {
      setDownloadingTorrentId(null);
    }
  };

  const handleSelectSoundCloud = async (item: SoundCloudResult) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    setScError(null);
    try {
      const song = await downloadSoundCloudTrack(item);
      queryClient.invalidateQueries({ queryKey: SONGS_QUERY_KEY });
      playSong(song, [song]);
    } catch (err: any) {
      setScError(err?.message || 'Failed to download track');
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
              type="search"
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
        {query && !isLoading && !isError && totalResults === 0 && !scLoading && scResults.length === 0 && (
          <div className="flex flex-col items-center justify-center pt-20 px-8 text-center">
            <p className="text-white font-semibold mb-1">No results for "{query}"</p>
            <p className="text-zinc-500 text-sm">Try a different search term.</p>
          </div>
        )}

        {/* Results */}
        {((data && totalResults > 0) || scResults.length > 0 || scLoading || scError || torrentResults.length > 0 || torrentLoading || torrentError) && (
          <div className="py-2">
            {show('songs') && data && data.songs.length > 0 && (
              <section>
                <SectionHeader label="Songs" />
                {data.songs.map((s) => <SongRow key={s.id} song={s} queue={data.songs} />)}
              </section>
            )}
            {show('songs') && (torrentLoading || torrentResults.length > 0 || torrentError) && (
              <section className="mt-2">
                <SectionHeader label="Torrents (Prowlarr → rqbit, ≤20 MB)" />
                {torrentError && (
                  <p className="px-4 py-1 text-xs text-red-400">{torrentError}</p>
                )}
                {torrentLoading && (
                  <div className="flex items-center gap-2 px-4 py-3 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Searching Prowlarr…
                  </div>
                )}
                {torrentResults.map((item) => {
                  const isDownloading = downloadingTorrentId === item.id;
                  const queued = queuedTorrentIds.has(item.id);
                  return (
                    <button
                      key={item.id}
                      disabled={item.tooLarge || Boolean(downloadingTorrentId)}
                      onClick={() => handleDownloadTorrent(item)}
                      className="w-full flex items-center gap-3 px-4 py-2.5 active:bg-white/5 transition-colors text-left disabled:opacity-50"
                    >
                      <CoverThumb url={null} fallback={<Music className="h-5 w-5 text-zinc-400" />} />
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-semibold truncate text-white">{item.title}</p>
                        <p className="text-xs text-zinc-400 truncate">
                          {item.indexer} · {item.sizeMb} MB · {item.seeders} seeders
                          {item.tooLarge ? ' · Over 20 MB' : ''}
                        </p>
                      </div>
                      {item.tooLarge ? (
                        <Ban className="h-4 w-4 text-zinc-500 flex-shrink-0" />
                      ) : isDownloading ? (
                        <Loader2 className="h-4 w-4 text-zinc-200 animate-spin flex-shrink-0" />
                      ) : queued ? (
                        <Check className="h-4 w-4 text-emerald-400 flex-shrink-0" />
                      ) : (
                        <Download className="h-4 w-4 text-zinc-400 flex-shrink-0" />
                      )}
                    </button>
                  );
                })}
              </section>
            )}
            {show('songs') && (scLoading || scResults.length > 0 || scError) && (
              <section className="mt-2">
                <SectionHeader label="SoundCloud (Download & Play)" />
                {scError && (
                  <p className="px-4 py-1 text-xs text-red-400">{scError}</p>
                )}
                {scLoading && (
                  <div className="flex items-center gap-2 px-4 py-3 text-xs text-zinc-400">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    Searching SoundCloud…
                  </div>
                )}
                {scResults.map((item) => (
                  <SoundCloudRow
                    key={item.id}
                    item={item}
                    downloadingId={downloadingId}
                    onSelect={handleSelectSoundCloud}
                  />
                ))}
              </section>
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
