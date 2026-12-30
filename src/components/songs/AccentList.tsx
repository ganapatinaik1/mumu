import { CoverImage } from '../common/CoverImage';
import { extractYTVideoId } from '../../services/ytmusicClient';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pause, Play } from 'lucide-react';
import type { Song } from '../../types/music';
import type { YTMusicResult } from '../../services/songs';
import { resolveCover } from '../../utils/formatTime';
import { cachedPalette, extractCardPalette, getFallbackPalette, type CardPalette } from '../../utils/cardColor';

type RowProps = {
  song: Song | YTMusicResult;
  subtitle?: string;
  sharedPalette?: CardPalette;
  compact?: boolean;
  current?: boolean;
  playing?: boolean;
  disabled?: boolean;
  onPlay?: () => void;
  leading?: ReactNode;
  children?: ReactNode;
};

export function AccentRow({song, sharedPalette, compact, current, playing, disabled, onPlay, leading, subtitle, children}:RowProps) {
  const cover = 'thumbnail' in song ? song.thumbnail : resolveCover(song);
  const artist = typeof song.artist === 'string' ? song.artist : song.artist?.name;
  const row = useRef<HTMLDivElement>(null);
  const seed = cover || song.id;
  const [sample,setSample] = useState<{key:string;palette:CardPalette}>();
  const palette = sharedPalette ?? (sample?.key===seed ? sample.palette : cachedPalette(seed) ?? getFallbackPalette(seed));
  const shared = !!sharedPalette;

  useEffect(()=>{
    if (shared || !cover || !row.current) return;
    // Defer palette requests for offscreen shelves and long playlists.
    let active = true;
    const observer = new IntersectionObserver(entries=>{
      if (!entries.some(entry=>entry.isIntersecting)) return;
      observer.disconnect();
      extractCardPalette(cover,seed).then(palette=>{ if (active) setSample({key:seed,palette}); });
    },{rootMargin:'160px'});
    observer.observe(row.current);
    return ()=>{active=false;observer.disconnect();};
  },[cover,seed,shared]);

  const Main = onPlay ? 'button' : 'div';
  return <div ref={row} data-accent-row="" style={{backgroundColor:palette.bg}}
    className={'flex items-center min-w-0 w-full gap-1 select-none shadow-md shadow-black/30 transition-colors '+
      (compact?'rounded-2xl px-2 py-1.5 ':'rounded-[18px] px-2.5 py-2 ')+
      (palette.isLight?'text-zinc-950 ':'text-white ')+(current?'ring-2 ring-inset ring-white/80':'')}>
    {leading}
    <Main onClick={onPlay} disabled={disabled} aria-current={current || undefined}
      className={'flex flex-1 min-w-0 items-center text-left '+(compact?'gap-2.5 ':'gap-3.5 ')+(onPlay?'active:scale-[0.985] transition-transform':'')}>
      <span className={'relative grid place-items-center shrink-0 overflow-hidden bg-black/20 shadow-sm '+(compact?'size-11 rounded-[10px]':'size-14 rounded-xl')}>
        <CoverImage src={cover} videoId={'thumbnail' in song ? song.id : extractYTVideoId(song.audio_url)}
          alt="" loading="lazy" className="size-full object-cover"/>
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
export function AccentRail({children,rows=2}:{children:ReactNode;rows?:1|2|3}) {
  return <div style={{gridTemplateRows:'repeat('+rows+', auto)'}} className="grid grid-flow-col auto-cols-[min(88%,360px)] gap-2 overflow-x-auto snap-x snap-mandatory scrollbar-none -mx-[var(--gutter,1rem)] px-[var(--gutter,1rem)] scroll-px-[var(--gutter,1rem)] pb-2 [&>*]:snap-start">
    {children}
  </div>;
}
