import { AccentRow } from './AccentList';
import React from 'react';
import type { Song } from '../../types/music';
import { usePlayer } from '../../hooks/usePlayer';
import { formatDuration } from '../../utils/formatTime';
import { FavoriteButton } from '../common/FavoriteButton';

interface SongCardProps {
  song: Song;
  queue?: Song[];
}

export const SongCard: React.FC<SongCardProps> = ({ song, queue }) => {
  const { playSong, currentSong, isPlaying, togglePlay } = usePlayer();

  const current = currentSong?.id===song.id;
  return <AccentRow song={song} compact current={current} playing={isPlaying}
    onPlay={()=>current ? togglePlay() : playSong(song,queue)}>
    <span className="text-xs opacity-75">{formatDuration(song.duration)}</span>
    <FavoriteButton songId={song.id} className="size-9"/>
  </AccentRow>;
};
