import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Music2, Pause, Play } from 'lucide-react';
import type { Song } from '../../types/music';
import type { YTMusicResult } from '../../services/songs';
import { resolveCover } from '../../utils/formatTime';
import { extractCardPalette, getFallbackPalette } from '../../utils/cardColor';

type RowProps = {
  song: Song | YTMusicResult;
  subtitle?: string;
  compact?: boolean;
  current?: boolean;
  playing?: boolean;
  disabled?: boolean;
  onPlay?: () => void;
  leading?: ReactNode;
  children?: ReactNode;
};

export function AccentRow({song, compact, current, playing, disabled, onPlay, leading, subtitle, children}:RowProps) {
  const cover = 'thumbnail' in song ? song.thumbnail : resolveCover(song);
  const artist = typeof song.artist === 'string' ? song.artist : song.artist?.name;
  const row = useRef<HTMLDivElement>(null);
  const [palette,setPalette] = useState(()=>getFallbackPalette(song.id));

  useEffect(()=>{
    setPalette(getFallbackPalette(song.id));
    if (!cover || !row.current) return;
    // Defer palette requests for offscreen shelves and long playlists.
    let active = true;
    const observer = new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      extractCardPalette(cover,song.id).then(value=>{ if (active) setPalette(value); });
    },{rootMargin:'160px'});
    observer.observe(row.current);
    return ()=>{active=false;observer.disconnect();};
  },[cover,song.id]);

  const Main = onPlay ? 'button' : 'div';
  return <div ref={row} data-accent-row="" style={{backgroundColor:palette.bg}}
    className={'flex items-center min-w-0 w-full gap-1 select-none shadow-md shadow-black/30 transition-colors '+
      (compact?'rounded-2xl px-2 py-1.5 ':'rounded-[18px] px-2.5 py-2 ')+
      (palette.isLight?'text-zinc-950 ':'text-white ')+(current?'ring-2 ring-inset ring-white/80':'')}>
    {leading}
    <Main onClick={onPlay} disabled={disabled} aria-current={current || undefined}
      className={'flex flex-1 min-w-0 items-center text-left '+(compact?'gap-2.5 ':'gap-3.5 ')+(onPlay?'active:scale-[0.985] transition-transform':'')}>
      <span className={'relative grid place-items-center shrink-0 overflow-hidden bg-black/20 shadow-sm '+(compact?'size-11 rounded-[10px]':'size-14 rounded-xl')}>
        {cover ? <img src={cover} alt="" loading="lazy" decoding="async" className="size-full object-cover"/> : <Music2 className="size-5 opacity-75"/>}
        {current && <span className="absolute inset-0 bg-black/45 grid place-items-center text-white">
          {playing ? <Pause className="size-5 fill-current"/> : <Play className="size-5 fill-current"/>}
        </span>}
      </span>
      <span className="block min-w-0">
        <span className={'block font-bold truncate leading-snug '+(compact?'text-sm':'text-[15px]')}>{song.title}</span>
        <span className="block text-xs font-medium truncate mt-0.5 opacity-80">{subtitle || artist || 'Unknown Artist'}</span>
      </span>
    </Main>
    {children}
  </div>;
}

// Fill down each column before moving right so swipe order follows the queue.
export function AccentRail({children}:{children:ReactNode}) {
  return <div className="grid grid-flow-col grid-rows-2 auto-cols-[min(88%,360px)] gap-2 overflow-x-auto snap-x snap-mandatory scrollbar-none -mx-4 px-4 scroll-px-4 pb-2 [&>*]:snap-start">
    {children}
  </div>;
}
