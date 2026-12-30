import { CoverImage } from './common/CoverImage';
import { AccentRow, AccentRail } from './songs/AccentList';
import { useNavigate } from 'react-router-dom';
import { usePlayer } from '../hooks/usePlayer';
import { feedSong, type BrowseItem, type Shelf } from '../services/ytBrowse';
import { Music2 } from 'lucide-react';

export function DiscoveryShelf({shelf, browse}: {shelf: Shelf; browse?: (item: BrowseItem) => void}) {
  const nav = useNavigate();
  const {playSong,currentSong,isPlaying,togglePlay} = usePlayer();
  const items = shelf.items.filter(it => it.id && (browse || it.type !== 'link'));
  const songs = items.filter(it=>it.type==='song').map(feedSong);
  const collections = items.filter(it=>it.type!=='song');
  if (!items.length) return null;
  function open(it: BrowseItem) {
    if (it.type === 'link') return browse?.(it);
    nav('/' + (it.type === 'playlist' ? 'ytplaylist' : it.type) + '/' + encodeURIComponent(it.id), {state: {item: it}});
  }
  return <section className="pt-6">
    <div className="flex items-center justify-between px-[var(--gutter,1rem)] mb-3">
      <h2 className="text-lg font-extrabold tracking-tight text-white">{shelf.title || 'Explore'}</h2>
      {browse && shelf.more && <button className="text-sm text-zinc-300" onClick={() => browse(shelf.more!)}>More →</button>}
    </div>
    {songs.length>0 && <div className="px-[var(--gutter,1rem)]"><AccentRail>
      {songs.map(song=><AccentRow key={song.id} compact song={song} current={currentSong?.id===song.id}
        playing={isPlaying} onPlay={()=>currentSong?.id===song.id ? togglePlay() : playSong(song,songs)}/>)}
    </AccentRail></div>}
    {collections.length>0 && <div className="flex gap-3 overflow-x-auto snap-x scroll-px-[var(--gutter,1rem)] scrollbar-none px-[var(--gutter,1rem)] pb-1">
      {collections.map((it,i) => <button key={it.type+it.id+i} onClick={() => open(it)}
        className="shrink-0 w-36 snap-start text-left active:opacity-70">
        <div className={'aspect-square bg-zinc-900 overflow-hidden grid place-items-center '+(it.type === 'artist' ? 'rounded-full' : 'rounded-2xl')}>
          {it.thumbnail ? <CoverImage loading="lazy" className="w-full h-full object-cover" src={it.thumbnail} alt=""/> : <Music2 className="text-zinc-500"/>}
        </div>
        <p className="truncate mt-2 text-sm font-bold text-white">{it.title}</p>
        <p className="truncate text-xs text-zinc-400">{[it.author || it.artists?.map(a=>a.name).join(', ') || it.subtitle || it.type, it.year].filter(Boolean).join(' · ')}</p>
      </button>)}
    </div>}
  </section>;
}
