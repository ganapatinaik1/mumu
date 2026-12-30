import type { Song } from '../types/music';

// Queue, sync and listening history share one clock in seconds, regardless of engine.
export interface Transport extends EventTarget {
  readonly src: string;
  readonly duration: number;
  readonly readyState: number;
  readonly paused: boolean;
  readonly seeking: boolean;
  readonly ended: boolean;
  readonly playbackRate: number;
  currentTime: number;
  muted: boolean;
  volume: number;
  play(): Promise<void>;
  pause(): void;
  load(): void;
}

const web = new Audio();
web.preload = 'none';
export const audio: Transport = web;

export function setSource(url: string, _song: Song) {
  web.preload = 'auto';
  web.src = url;
}
