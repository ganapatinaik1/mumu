import { useNavigate } from 'react-router-dom';
import { usePlayer } from '../hooks/usePlayer';
import { feedSong, type BrowseItem, type Shelf } from '../services/ytBrowse';
import { Music2 } from 'lucide-react';

export function DiscoveryShelf({shelf, browse}: {shelf: Shelf; browse?: (item: BrowseItem) => void}) {
  const nav = useNavigate();
  const {playSong} = usePlayer();
  const items = shelf.items.filter(it => it.id && (browse || it.type !== 'link'));
  if (!items.length) return null;
  function open(it: BrowseItem) {
    if (it.type === 'link') return browse?.(it);
    if (it.type === 'song') return playSong(feedSong(it), items.filter(i => i.type === 'song').map(feedSong));
    nav('/' + (it.type === 'playlist' ? 'ytplaylist' : it.type) + '/' + encodeURIComponent(it.id), {state: {item: it}});
  }
  return <section className="pt-6">
    <div className="flex items-center justify-between px-4 mb-3">
      <h2 className="text-lg font-extrabold tracking-tight text-white">{shelf.title || 'Explore'}</h2>
      {browse && shelf.more && <button className="text-sm text-zinc-300" onClick={() => browse(shelf.more!)}>More →</button>}
    </div>
    <div className="flex gap-3 overflow-x-auto snap-x scrollbar-none px-4 pb-1">
      {items.map((it,i) => <button key={it.type+it.id+i} onClick={() => open(it)}
        className="shrink-0 w-36 snap-start text-left active:opacity-70">
        <div className={'aspect-square bg-zinc-900 overflow-hidden grid place-items-center '+(it.type === 'artist' ? 'rounded-full' : 'rounded-2xl')}>
          {it.thumbnail ? <img loading="lazy" className="w-full h-full object-cover" src={it.thumbnail} alt=""/> : <Music2 className="text-zinc-500"/>}
        </div>
        <p className="truncate mt-2 text-sm font-bold text-white">{it.title}</p>
        <p className="truncate text-xs text-zinc-400">{[it.author || it.artists?.map(a=>a.name).join(', ') || it.subtitle || it.type, it.year].filter(Boolean).join(' · ')}</p>
      </button>)}
    </div>
  </section>;
}
