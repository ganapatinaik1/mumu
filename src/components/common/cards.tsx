import { CoverImage } from './CoverImage';
import React from 'react';
import { Play, Pause, Music } from 'lucide-react';

export interface ArtworkProps {
  alternate?:string|null;
  url?: string | null;
  icon?: React.ReactNode;
  size?: number;
  rounded?: string;
  circular?: boolean;
  isCurrent?: boolean;
  isPlaying?: boolean;
  children?: React.ReactNode;
  className?: string;
}

export const Artwork: React.FC<ArtworkProps> = ({
  url,
  alternate,
  icon,
  size = 160,
  rounded = 'rounded-xl',
  circular = false,
  isCurrent,
  isPlaying,
  children,
  className = '',
}) => {
  const radius = circular ? 'rounded-full' : rounded;
  return (
    <div
      className={`relative flex-shrink-0 overflow-hidden bg-zinc-800 ${radius} ${className}`}
      style={{ width: size, height: size }}
    >
      {url ? (
        <CoverImage src={url} alternate={alternate} alt="" loading="lazy" className="w-full h-full object-cover" />
      ) : icon ? (
        <div className="w-full h-full flex items-center justify-center bg-zinc-700/60">{icon}</div>
      ) : (
        <div className="w-full h-full flex items-center justify-center bg-zinc-700/60">
          <Music className="h-1/3 w-1/3 text-zinc-400" />
        </div>
      )}
      {isCurrent && (
        <div className="absolute inset-0 pointer-events-none bg-black/25 flex items-center justify-center">
          {isPlaying ? (
            <span className="flex items-center gap-1">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse [animation-delay:150ms]" />
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse [animation-delay:300ms]" />
            </span>
          ) : null}
        </div>
      )}
      {children}
    </div>
  );
};

export interface GridCardProps {
  artworkUrl?: string | null;
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  subtitleBadge?: React.ReactNode;
  circular?: boolean;
  size?: number;
  isCurrent?: boolean;
  isPlaying?: boolean;
  showPlayOnHover?: boolean;
  onPlay?: () => void;
  onClick?: () => void;
  className?: string;
}

export const GridCard: React.FC<GridCardProps> = ({
  artworkUrl,
  icon,
  title,
  subtitle,
  subtitleBadge,
  circular,
  size = 160,
  isCurrent,
  isPlaying,
  showPlayOnHover = true,
  onPlay,
  onClick,
  className = '',
}) => {
  const content = (
    <div className={`group flex flex-col ${circular ? 'items-center text-center' : 'items-start text-left'} ${className}`}>
      <div className="relative" style={{ width: size, height: size }}>
        <Artwork url={artworkUrl} icon={icon} size={size} circular={circular} isCurrent={isCurrent} isPlaying={isPlaying} />
        {showPlayOnHover && onPlay && (
          <button
            onClick={(e) => {
              e.stopPropagation();
              onPlay?.();
            }}
            className="absolute bottom-1.5 right-1.5 w-9 h-9 rounded-full bg-white text-black flex items-center justify-center shadow-lg opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 group-active:opacity-100 transition-all duration-200"
            aria-label="Play"
          >
            {isPlaying && isCurrent ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
          </button>
        )}
      </div>
      <div className={`mt-1.5 ${circular ? 'w-full' : ''}`}>
        <p className="text-[13px] font-bold text-white leading-tight truncate">{title}</p>
        {subtitleBadge ? (
          <div className="mt-0.5 flex items-center gap-1">
            {subtitleBadge}
            {subtitle && <span className="text-[11px] text-zinc-400 truncate">{subtitle}</span>}
          </div>
        ) : subtitle ? (
          <p className="text-[11px] text-zinc-400 truncate mt-0.5">{subtitle}</p>
        ) : null}
      </div>
    </div>
  );

  if (onClick) {
    return (
      <button onClick={onClick} className="text-left focus:outline-none">
        {content}
      </button>
    );
  }
  return content;
};

export interface ListItemProps {
  artworkUrl?: string | null;
  icon?: React.ReactNode;
  title: string;
  subtitle?: string;
  leftBadge?: React.ReactNode;
  size?: number;
  isCurrent?: boolean;
  isPlaying?: boolean;
  showPlay?: boolean;
  onPlay?: () => void;
  onClick?: () => void;
  className?: string;
}

export const ListItem: React.FC<ListItemProps> = ({
  artworkUrl,
  icon,
  title,
  subtitle,
  leftBadge,
  size = 48,
  isCurrent,
  isPlaying,
  showPlay = true,
  onPlay,
  onClick,
  className = '',
}) => {
  const content = (
    <div className={`group flex items-center gap-3 w-full px-2 py-1.5 rounded-lg active:bg-white/5 transition-colors ${className}`}>
      <Artwork url={artworkUrl} icon={icon} size={size} />
      <div className="flex-1 min-w-0">
        {leftBadge}
        <p className="text-sm font-semibold text-white truncate">{title}</p>
        {subtitle && <p className="text-xs text-zinc-400 truncate">{subtitle}</p>}
      </div>
      {showPlay && (
        <button
          onClick={(e) => {
            e.stopPropagation();
            onPlay?.();
          }}
          className="flex-shrink-0 w-9 h-9 rounded-full bg-white/10 text-white flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
          aria-label="Play"
        >
          {isPlaying && isCurrent ? <Pause className="h-4 w-4 fill-current" /> : <Play className="h-4 w-4 fill-current" />}
        </button>
      )}
    </div>
  );

  if (onClick) {
    return (
      <button onClick={onClick} className="text-left w-full focus:outline-none">
        {content}
      </button>
    );
  }
  return content;
};

export interface CollectionHeaderProps {
  alternate?:string|null;
  artworkUrl?: string | null;
  icon?: React.ReactNode;
  title: string;
  subtitle?: React.ReactNode;
  artSize?: number;
  circular?: boolean;
  actions?: React.ReactNode;
  children?: React.ReactNode;
  overline?: string;
}

export const CollectionHeader: React.FC<CollectionHeaderProps> = ({
  alternate,
  artworkUrl,
  icon,
  title,
  subtitle,
  artSize = 200,
  circular,
  actions,
  children,
  overline,
}) => (
  <div className="relative">
    {artworkUrl && (
      <div className="absolute inset-x-0 -top-10 h-72 pointer-events-none overflow-hidden -z-10">
        <CoverImage fallback={null} src={artworkUrl} alt="" className="w-full h-full object-cover opacity-20 blur-3xl scale-110" />
        <div className="absolute inset-0 bg-gradient-to-b from-black/60 to-black" />
      </div>
    )}
    <div className="px-4 pt-4 pb-5 flex flex-col sm:flex-row sm:items-end gap-4">
      <Artwork url={artworkUrl} alternate={alternate} icon={icon} size={artSize} circular={circular} />
      <div className={`min-w-0 flex flex-col justify-end ${circular ? 'items-center text-center' : 'items-start text-left'}`}>
        <p className="text-[11px] font-bold uppercase tracking-widest text-zinc-400 mb-1">
          {overline ?? (circular ? 'Artist' : 'Album')}
        </p>
        <h1 className="text-2xl sm:text-3xl font-extrabold text-white leading-tight break-words">{title}</h1>
        {subtitle && <div className="mt-1 text-sm text-zinc-400">{subtitle}</div>}
        {actions && <div className="mt-3">{actions}</div>}
      </div>
    </div>
    {children && <div className="px-4 pb-6">{children}</div>}
  </div>
);