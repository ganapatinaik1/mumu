import { androidData, connect, profile, data, restoredQueues } from '../services/nativeData';
import { useAuth } from '../hooks/useAuth';
import { audio, setSource, subscribeEngine, usingNative } from '../playback/transport';
import { Capacitor, registerPlugin } from '@capacitor/core';
const MediaSessionNative = Capacitor.getPlatform() === 'android'
  ? registerPlugin<any>('MediaSession') : null;
import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useRef,
  useCallback,
  useMemo,
} from 'react';
import type { Song, PlayerContextType, RepeatMode } from '../types/music';
import { useSettings, streamQuality } from './SettingsContext';
import { useAccentTheme } from './AccentThemeContext';
import {
  getCachedBlobUrl,
  cacheSong,
  getCacheEntry,
} from '../services/offlineCache';
import { extractDominantColor } from '../hooks/useAccentColor';
import { DEFAULT_HEX as DEFAULT_ACCENT_HEX } from '../contexts/AccentThemeContext';
import { incrementPlayCount } from '../services/songs';
import { extractYTVideoId, extractStreamUrl } from '../services/ytmusicClient';

export const PlayerContext = createContext<PlayerContextType | undefined>(undefined);

interface PlayerTimeContextType {
  currentTime: number;
  duration: number;
}

export const PlayerTimeContext = createContext<PlayerTimeContextType>({
  currentTime: 0,
  duration: 0,
});

export const usePlayerTime = () => useContext(PlayerTimeContext);

export const notifySyncControl = (action: 'play' | 'pause') => {
  window.dispatchEvent(new CustomEvent('mumu-sync-control', { detail: { action } }));
};

// Background preloader for the next track
const preloadAudio = new Audio();
preloadAudio.preload = 'none';

export const PlayerProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const native = React.useSyncExternalStore(subscribeEngine,usingNative);
  const {user, loading:authLoading} = useAuth();
  const account = user?.id;
  const { audioQuality, offlineCacheEnabled, cacheLimitBytes } = useSettings();
  const { setAccentFromHex } = useAccentTheme();

  // Resolve audio URL with cache-first priority:
  // 1. Check persistent cache → return blob URL if cached
  // 2. Otherwise return the streaming URL (which will be cached during playback)
  const resolveAudioUrl = useCallback(
    async (song: Song): Promise<string> => {
      const streamingUrl =
        audioQuality === 'compressed' && song.compressed_audio_url
          ? song.compressed_audio_url
          : song.audio_url;

      // Check if this version of the song is cached (single read, no double blob load)
      if (offlineCacheEnabled) {
        if (androidData && account) {
          const cached = await profile<{hit:boolean}>(account,'cached',{id:song.id,quality:audioQuality,limit:cacheLimitBytes})
            .catch(()=>null);
          if (cached?.hit) return 'mumu-cache://recording';
        }
        const entry = getCacheEntry(song.id);
        if (entry && entry.quality === audioQuality) {
          const blobUrl = await getCachedBlobUrl(song.id);
          if (blobUrl) return blobUrl;
        }
      }

      // If this is a YouTube Music stream, resolve direct URL client-side on the user's IP
      const ytVideoId = extractYTVideoId(streamingUrl);
      if (ytVideoId) {
        try {
          return await extractStreamUrl(ytVideoId,streamQuality(audioQuality));
        } catch (err) {
          console.warn('Client YT stream resolve failed, falling back:', err);
        }
      }

      // Not cached — return streaming URL; cache will be saved during playback
      return streamingUrl;
    },
    [account, audioQuality, offlineCacheEnabled, cacheLimitBytes]
  );

  // Synchronous helper for getting the streaming URL (no cache check)
  const getStreamingUrl = useCallback(
    (song: Song): string => {
      if (audioQuality === 'compressed' && song.compressed_audio_url) {
        return song.compressed_audio_url;
      }
      return song.audio_url;
    },
    [audioQuality]
  );

  const [queue, setQueue] = useState<Song[]>([]);
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isLoadingTrack,setIsLoadingTrack] = useState(false);
  // A pause during URL resolution must survive until the source is ready.
  const resolving=useRef<{id:string;autoplay:boolean}|null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [isMuted, setIsMuted] = useState(false);
  const [repeatMode, setRepeatMode] = useState<RepeatMode>('off');
  const [isShuffle, setIsShuffle] = useState(false);
  const [playbackError, setPlaybackError] = useState<string | null>(null);

  const currentIndex_ref = useRef(currentIndex);
  const queue_ref = useRef(queue);
  const repeatMode_ref = useRef(repeatMode);
  const isShuffle_ref = useRef(isShuffle);
  const isPlaying_ref = useRef(isPlaying);
  const pendingPlay = useRef(false); // true when play() needs to fire on canplay
  const lastPlayedSongIdRef = useRef<string | null>(null); // track last played song for change detection
  const pendingCacheRef = useRef<{ songId: string; url: string; quality: string } | null>(null);
  const activeBlobUrlRef = useRef<string | null>(null);
  const preloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => { currentIndex_ref.current = currentIndex; }, [currentIndex]);
  useEffect(() => { queue_ref.current = queue; }, [queue]);
  useEffect(() => { repeatMode_ref.current = repeatMode; }, [repeatMode]);
  useEffect(() => { isShuffle_ref.current = isShuffle; }, [isShuffle]);
  useEffect(() => { isPlaying_ref.current = isPlaying; }, [isPlaying]);

  // Derive current song
  const currentSong = currentIndex >= 0 && currentIndex < queue.length
    ? queue[currentIndex]
    : null;

  const restoring = useRef<{id:string;position:number}|null>(null);
  const owner = useRef(account);
  const profileChanged = owner.current!==account;
  const savedOwner = useRef<string|undefined>(undefined);
  useEffect(()=>{
    if (!androidData) return;
    if (owner.current !== account) {
      owner.current = account;
      savedOwner.current = undefined;
      restoring.current = null;
      audio.reset();
      setQueue([]);
      setCurrentIndex(-1);
    }
    if (authLoading) return;
    if (!account) {
      void data.run({op:'logout'}).catch(console.warn);
      return;
    }
    let cancelled = false;
    type Saved = {queue:Song[];index:number;position:number;repeat:RepeatMode;shuffle:boolean};
    void profile<{value?:Saved}>(account,'restore').then(({value})=>{
      if (cancelled || queue_ref.current.length || !value?.queue?.[value.index]?.audio_url) return;
      restoring.current = {id:value.queue[value.index].id,position:value.position};
      setRepeatMode(value.repeat);
      setIsShuffle(value.shuffle);
      restoredQueues.add(value.queue);
      setQueue(value.queue);
      setCurrentIndex(value.index);
    }).catch(()=>{});
    return ()=>{cancelled=true;};
  },[account,authLoading]);

  useEffect(()=>{
    if (!androidData || !account || profileChanged || queue_ref.current!==queue) return;
    if (!currentSong) {
      if (savedOwner.current===account) void profile(account,'save').catch(()=>{});
      savedOwner.current=undefined;
      return;
    }
    savedOwner.current=account;
    let last = 0;
    function save() {
      if (!audio.src || restoring.current || lastPlayedSongIdRef.current!==currentSong?.id) return;
      last = Date.now();
      const start = Math.max(0,currentIndex-25);
      const tracks = queue.slice(start,start+100);
      // Never persist resolved stream identities or object URLs.
      if (tracks.some(t=>/^(blob:|data:)|googlevideo\.com|[?&](token|signature|sig)=/i.test(
        [t.audio_url,t.compressed_audio_url].join(' ')))) return;
      void profile(account!,'save',{value:{queue:tracks,index:currentIndex-start,
        position:audio.ended ? 0 : audio.currentTime,repeat:repeatMode,shuffle:isShuffle}}).catch(()=>{});
    }
    const tick = ()=>{ if (!audio.native && Date.now()-last>=10000) save(); };
    const events = ['pause','seeked','playing','ended'];
    events.forEach(name=>audio.addEventListener(name,save));
    audio.addEventListener('timeupdate',tick);
    document.addEventListener('visibilitychange',save);
    save();
    return ()=>{
      events.forEach(name=>audio.removeEventListener(name,save));
      audio.removeEventListener('timeupdate',tick);
      document.removeEventListener('visibilitychange',save);
    };
  },[account,queue,currentIndex,currentSong,repeatMode,isShuffle]);

  // Update global accent theme when song changes
  useEffect(() => {
    if (!currentSong) {
      setAccentFromHex(DEFAULT_ACCENT_HEX);
      return;
    }
    const coverUrl = currentSong.cover_image_url || currentSong.album?.cover_image_url;
    if (!coverUrl) {
      setAccentFromHex(DEFAULT_ACCENT_HEX);
      return;
    }
    extractDominantColor(coverUrl).then((hex) => {
      setAccentFromHex(hex);
    });
  }, [currentSong?.id, currentSong?.cover_image_url, currentSong?.album?.cover_image_url, setAccentFromHex]);

  const activeSong = useRef(currentSong);
  useEffect(()=>{ activeSong.current=currentSong; },[currentSong]);

  const attemptPlay = useCallback(() => {
    if (!audio.src) return;
    audio.play()
      .catch((err) => {
        if (err.name === 'AbortError') return;
        setIsLoadingTrack(false);
        console.warn('Playback deferred:', err);
        setIsPlaying(false);
        pendingPlay.current = false;
      });
  }, []);

  const preloadNextTrack = useCallback(() => {
    const q = queue_ref.current;
    const idx = currentIndex_ref.current;
    if (idx < 0 || idx >= q.length - 1) return;
    const next = q[idx + 1];
    const url = getStreamingUrl(next);
    if (next && url && preloadAudio.src !== url) {
      preloadAudio.src = url;
      preloadAudio.preload = 'auto';
      preloadAudio.load();
    }
  }, [getStreamingUrl]);

  // Wire audio events once
  useEffect(() => {
    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onDurationChange = () => setDuration(isFinite(audio.duration) ? audio.duration : 0);
    const onPlay = () => { setIsPlaying(true); pendingPlay.current = false; };
    const onPause = () => { setIsLoadingTrack(false); pendingPlay.current = false; setIsPlaying(false); };

    // This fires as soon as the browser has enough data to begin playback.
    // We fire play() here — this is the earliest possible moment.
    const onCanPlay = () => {
      if (pendingPlay.current) {
        pendingPlay.current = false;
        audio.play().then(() => setIsPlaying(true)).catch(console.warn);
      }
    };

    const onEnded = () => {
      setIsLoadingTrack(false);
      const q = queue_ref.current;
      const idx = currentIndex_ref.current;
      const repeat = repeatMode_ref.current;
      const shuffle = isShuffle_ref.current;
      if (!q.length || idx<0) return;
      if (repeat === 'one' || (repeat==='all' && q.length===1)) { audio.currentTime = 0; attemptPlay(); return; }
      if (shuffle && q.length>1) {
        const offset = 1+Math.floor(Math.random()*(q.length-1));
        setCurrentIndex((idx+offset)%q.length);
        return;
      }
      const isLast = idx === q.length - 1;
      if (isLast) {
        if (repeat === 'all') setCurrentIndex(0);
        else { setIsPlaying(false); setCurrentTime(0); }
      } else {
        setCurrentIndex(idx + 1);
      }
    };

    const onVolumeChange = () => {
      setVolumeState(audio.volume);
      setIsMuted(audio.muted);
    };

    // Stall detection & recovery: if audio progress freezes while playing, recover
    let stallTimer: ReturnType<typeof setTimeout> | null = null;
    let cacheTimer: ReturnType<typeof setTimeout> | null = null;

    const handleStall = () => {
      if (audio.native) return;
      if (stallTimer) clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        if (!audio.native && isPlaying_ref.current && !audio.ended) {
          if (audio.paused) {
            audio.play().catch(() => {});
          } else if (audio.readyState < 3) {
            const savedTime = audio.currentTime;
            audio.load();
            audio.currentTime = savedTime;
            audio.play().catch(() => {});
          }
        }
      }, 4000);
    };

    const onWaiting = () => {
      if (!audio.paused && !audio.ended) setIsLoadingTrack(true);
      handleStall();
    };
    const onStalled = () => handleStall();

    const onPlaying = () => {
      setIsLoadingTrack(false);
      if (stallTimer) { clearTimeout(stallTimer); stallTimer = null; }

      // Defer background caching by 5s so initial playback network buffer is not choked
      if (!audio.native && pendingCacheRef.current) {
        const cacheInfo = pendingCacheRef.current;
        pendingCacheRef.current = null;
        if (cacheTimer) clearTimeout(cacheTimer);
        cacheTimer = setTimeout(() => {
          cacheSong(cacheInfo.songId, cacheInfo.url, cacheInfo.quality, undefined).catch(() => {});
        }, 5000);
      }
    };

    // Handle playback errors (e.g. offline and not cached)
    const onError = () => {
      setIsLoadingTrack(false);
      const currentSong = activeSong.current;
      if (currentSong) {
        if (!navigator.onLine) {
          setPlaybackError(`"${currentSong.title}" is not available offline. Connect to the internet and try again.`);
        } else {
          setPlaybackError(`"${currentSong.title}" could not be played. Please check your connection.`);
        }
        setIsPlaying(false);
      }
    };

    // Clear error when playback succeeds
    const onCanPlayForError = () => {
      if (audio.native) setIsLoadingTrack(false);
      setPlaybackError(null);
    };

    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('durationchange', onDurationChange);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('canplay', onCanPlay);
    audio.addEventListener('canplay', onCanPlayForError);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('volumechange', onVolumeChange);
    audio.addEventListener('waiting', onWaiting);
    audio.addEventListener('stalled', onStalled);
    audio.addEventListener('playing', onPlaying);
    audio.addEventListener('error', onError);

    audio.volume = 0.8;

    return () => {
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('durationchange', onDurationChange);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('canplay', onCanPlay);
      audio.removeEventListener('canplay', onCanPlayForError);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('volumechange', onVolumeChange);
      audio.removeEventListener('waiting', onWaiting);
      audio.removeEventListener('stalled', onStalled);
      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('error', onError);
      if (stallTimer) clearTimeout(stallTimer);
      if (cacheTimer) clearTimeout(cacheTimer);
      pendingPlay.current = false;
    };
  }, [attemptPlay]);

  // Load + play when currentIndex changes
  useEffect(() => {
    if (androidData && profileChanged) return;
    const song = queue[currentIndex];
    if (song?.audio_url && lastPlayedSongIdRef.current === song.id) return;
    lastPlayedSongIdRef.current = null;
    if (preloadTimerRef.current) clearTimeout(preloadTimerRef.current);
    pendingCacheRef.current = null;
    audio.reset(!!song?.audio_url);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    if (activeBlobUrlRef.current) {
      URL.revokeObjectURL(activeBlobUrlRef.current);
      activeBlobUrlRef.current = null;
    }
    if (!song?.audio_url) {
      resolving.current=null;
      setIsLoadingTrack(false);
      return;
    }
    const request = resolving.current?.id===song.id ? resolving.current :
      {id:song.id,autoplay:restoring.current?.id!==song.id};
    resolving.current=request;
    setIsLoadingTrack(request.autoplay);
    setPlaybackError(null);

    let cancelled = false;

    // A queue edit must not re-resolve or restart the active recording.
    Promise.all([resolveAudioUrl(song),account ? connect(account) : false]).then(async ([url,connected]) => {
      if (cancelled) {
        if (url.startsWith('blob:')) URL.revokeObjectURL(url);
        return;
      }
      setPlaybackError(null);
      lastPlayedSongIdRef.current = song.id;
      if (offlineCacheEnabled && !url.startsWith('blob:')) {
        pendingCacheRef.current = {songId:song.id,url,quality:audioQuality};
      }
      if (url.startsWith('blob:')) activeBlobUrlRef.current = url;
      setSource(url,song,connected && account ? {account,song,video:extractYTVideoId(song.audio_url)||undefined,
        cache:offlineCacheEnabled,quality:audioQuality,limit:cacheLimitBytes} : undefined);
      resolving.current=null;
      const resume = restoring.current;
      restoring.current = null;
      if (resume?.id===song.id) {
        setIsLoadingTrack(false);
        pendingPlay.current = false;
        audio.currentTime = resume.position;
        setCurrentTime(resume.position);
        return;
      }
      if (!request.autoplay) return;
      if (audio.native && audio.preparingId===song.id) {
        pendingPlay.current=false;
        return;
      }
      pendingPlay.current = !audio.native;
      setIsPlaying(true);
      if (!song.audio_url?.startsWith('ytmusic://')) incrementPlayCount(song.id);
      if (!audio.native) preloadTimerRef.current = setTimeout(preloadNextTrack,10000);
      await audio.play();
      if (!cancelled) pendingPlay.current = false;
    }).catch(error=>{
      if (cancelled) return;
      if (!audio.src && audio.native) audio.reset();
      resolving.current=null;
      setIsLoadingTrack(false);
      if (error?.name==='AbortError') return;
      pendingPlay.current = false;
      setIsPlaying(false);
      setPlaybackError('Could not start playback. Please retry.');
    });

    return () => {
      cancelled = true;
      pendingPlay.current = false;
    };
  }, [account, currentIndex, queue, audioQuality, offlineCacheEnabled, resolveAudioUrl, preloadNextTrack]); // eslint-disable-line

  const playSong = useCallback((song: Song, newQueue?: Song[]) => {
    const q = newQueue ?? [song];
    const idx = q.findIndex((s) => s.id === song.id);
    setQueue(q);
    setCurrentIndex(idx >= 0 ? idx : 0);
  }, []);

  const playQueue = useCallback((songs: Song[], startIndex = 0) => {
    setQueue(songs);
    setCurrentIndex(startIndex);
  }, []);

  const playNext = useCallback((song: Song) => {
    setQueue((prevQueue) => {
      if (prevQueue.length === 0) { setCurrentIndex(0); return [song]; }
      const newQ = [...prevQueue];
      newQ.splice(currentIndex_ref.current + 1, 0, song);
      return newQ;
    });
  }, []);

  const addToQueue = useCallback((song: Song) => {
    setQueue((prevQueue) => {
      if (prevQueue.length === 0) { setCurrentIndex(0); return [song]; }
      return [...prevQueue, song];
    });
  }, []);

  const removeFromQueue = useCallback((targetIndex: number) => {
    setQueue((prevQueue) => {
      if (targetIndex < 0 || targetIndex >= prevQueue.length) return prevQueue;
      const newQ = prevQueue.filter((_, i) => i !== targetIndex);
      const currIdx = currentIndex_ref.current;
      if (targetIndex < currIdx) setCurrentIndex(currIdx - 1);
      else if (targetIndex === currIdx) {
        if (newQ.length === 0) { setCurrentIndex(-1); audio.pause(); setIsPlaying(false); }
        else if (currIdx >= newQ.length) setCurrentIndex(newQ.length - 1);
      }
      return newQ;
    });
  }, []);

  const reorderQueue = useCallback((newQueue: Song[]) => {
    setQueue((prevQueue) => {
      // Build a map of song ID -> new position
      const newIndexMap = new Map<string, number>();
      newQueue.forEach((s, i) => newIndexMap.set(s.id, i));

      // Find the current song in the new arrangement
      const currSongId = prevQueue[currentIndex_ref.current]?.id;
      const newCurrIdx = currSongId !== undefined ? (newIndexMap.get(currSongId) ?? 0) : 0;

      if (newCurrIdx !== currentIndex_ref.current) {
        setCurrentIndex(newCurrIdx);
      }

      return newQueue;
    });
  }, []);

  const clearQueue = useCallback(() => {
    setQueue((prevQueue) => {
      const currIdx = currentIndex_ref.current;
      if (currIdx >= 0 && currIdx < prevQueue.length) {
        setCurrentIndex(0);
        return [prevQueue[currIdx]];
      }
      setCurrentIndex(-1);
      return [];
    });
  }, []);

  const togglePlay = useCallback(() => {
    if (!audio.src) {
      const request=resolving.current;
      if (!request || request.id!==activeSong.current?.id || restoring.current?.id===request.id) return;
      request.autoplay=!request.autoplay;
      setIsLoadingTrack(request.autoplay);
      notifySyncControl(request.autoplay?'play':'pause');
      return;
    }
    if (audio.paused) {
      if (audio.readyState<3) setIsLoadingTrack(true);
      setIsPlaying(true);
      attemptPlay();
      notifySyncControl('play');
    } else {
      pendingPlay.current = false;
      audio.pause();
      setIsLoadingTrack(false);
      setIsPlaying(false);
      notifySyncControl('pause');
    }
  }, [attemptPlay]);

  const next = useCallback(() => {
    const q = queue_ref.current;
    const idx = currentIndex_ref.current;
    if (q.length === 0) return;
    if (isShuffle_ref.current) { setCurrentIndex(Math.floor(Math.random() * q.length)); return; }
    const nextIdx = idx + 1;
    if (nextIdx < q.length) setCurrentIndex(nextIdx);
    else if (repeatMode_ref.current === 'all') setCurrentIndex(0);
  }, []);

  const prev = useCallback(() => {
    const idx = currentIndex_ref.current;
    if (audio.currentTime > 3) {
      audio.currentTime = 0;
      window.dispatchEvent(new Event('mumu-seek'));
      return;
    }
    const prevIdx = idx - 1;
    if (prevIdx >= 0) setCurrentIndex(prevIdx);
    else if (repeatMode_ref.current === 'all') setCurrentIndex(queue_ref.current.length - 1);
  }, []);

  const seek = useCallback((time: number) => {
    audio.currentTime = Math.max(0, Math.min(time, audio.duration || 0));
    setCurrentTime(audio.currentTime);
    window.dispatchEvent(new Event('mumu-seek'));
  }, []);

  const setVolume = useCallback((v: number) => {
    const clamped = Math.max(0, Math.min(1, v));
    audio.volume = clamped;
    if (clamped > 0) audio.muted = false;
  }, []);

  const toggleMute = useCallback(() => { audio.muted = !audio.muted; }, []);

  const toggleRepeat = useCallback(() => {
    setRepeatMode((prev) => {
      if (prev === 'off') return 'all';
      if (prev === 'all') return 'one';
      return 'off';
    });
  }, []);

  const toggleShuffle = useCallback(() => setIsShuffle((prev) => !prev), []);

  // Media3 handles the Android session itself. Never publish a second session for it.
  useEffect(()=>{
    if (!native) return;
    MediaSessionNative?.stop().catch(console.warn);
    if ('mediaSession' in navigator) {
      navigator.mediaSession.metadata=null;
      navigator.mediaSession.playbackState='none';
    }
    const control = (event:Event)=>{
      const action = (event as CustomEvent).detail;
      if (action==='next') next();
      else if (action==='previous') prev();
      else if (action==='seek') window.dispatchEvent(new Event('mumu-seek'));
      else if (action==='play' || action==='pause') notifySyncControl(action);
    };
    audio.addEventListener('control',control);
    return ()=>audio.removeEventListener('control',control);
  },[native,next,prev]);

  // MediaSession API Integration for Android / Lockscreen / Notification / Samsung Now Bar
  useEffect(() => {
    if (native || !('mediaSession' in navigator)) return;

    if (currentSong) {
      let rawArtwork = currentSong.cover_image_url || currentSong.album?.cover_image_url || '/app_icon.jpg';
      let artworkSrc = rawArtwork;
      
      // Ensure absolute URL for Android MediaSession
      if (artworkSrc.startsWith('/')) {
        artworkSrc = window.location.origin + artworkSrc;
      }

      const artistName = currentSong.artist?.name || 'Unknown Artist';
      const albumTitle = currentSong.album?.title || 'mumu';

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: currentSong.title,
          artist: artistName,
          album: albumTitle,
          artwork: [
            { src: artworkSrc, sizes: '96x96', type: 'image/jpeg' },
            { src: artworkSrc, sizes: '128x128', type: 'image/jpeg' },
            { src: artworkSrc, sizes: '192x192', type: 'image/jpeg' },
            { src: artworkSrc, sizes: '256x256', type: 'image/jpeg' },
            { src: artworkSrc, sizes: '384x384', type: 'image/jpeg' },
            { src: artworkSrc, sizes: '512x512', type: 'image/jpeg' },
          ],
        });
      } catch (err) {
        console.warn('Failed to set MediaMetadata:', err);
      }
    } else {
      navigator.mediaSession.metadata = null;
    }
  }, [currentSong, native]);

  // Update MediaSession playback state & position state
  useEffect(() => {
    if (native || !('mediaSession' in navigator)) return;

    navigator.mediaSession.playbackState = isPlaying ? 'playing' : 'paused';

    if ('setPositionState' in navigator.mediaSession && duration > 0 && isFinite(duration) && isFinite(currentTime)) {
      try {
        navigator.mediaSession.setPositionState({
          duration: duration,
          playbackRate: audio.playbackRate || 1,
          position: Math.min(currentTime, duration),
        });
      } catch (e) {
        // Ignore edge-case duration sync errors
      }
    }
  }, [isPlaying, currentTime, duration, native]);

  // Wire MediaSession Action Handlers once
  useEffect(() => {
    if (native || !('mediaSession' in navigator)) return;

    const actionHandlers: [MediaSessionAction, MediaSessionActionHandler][] = [
      ['play', () => { audio.play().catch(console.warn); setIsPlaying(true); notifySyncControl('play'); }],
      ['pause', () => { audio.pause(); setIsPlaying(false); notifySyncControl('pause'); }],
      ['previoustrack', () => prev()],
      ['nexttrack', () => next()],
      [
        'seekto',
        (details) => {
          if (details.seekTime !== undefined && details.seekTime !== null) {
            seek(details.seekTime);
          }
        },
      ],
      [
        'seekbackward',
        (details) => {
          const skipTime = details.seekOffset || 10;
          seek(Math.max(audio.currentTime - skipTime, 0));
        },
      ],
      [
        'seekforward',
        (details) => {
          const skipTime = details.seekOffset || 10;
          seek(Math.min(audio.currentTime + skipTime, audio.duration || 0));
        },
      ],
    ];

    for (const [action, handler] of actionHandlers) {
      try {
        navigator.mediaSession.setActionHandler(action, handler);
      } catch (error) {
        // Action might not be supported by browser/device version
      }
    }

    return () => {
      for (const [action] of actionHandlers) {
        try {
          navigator.mediaSession.setActionHandler(action, null);
        } catch (error) {}
      }
    };
  }, [prev, next, seek, native]);



  // Native Android MediaSession integration via Capacitor plugin
  useEffect(() => {
    if (native || !MediaSessionNative) return;
    const plugin = MediaSessionNative;

    if (currentSong) {
      let rawArtwork = currentSong.cover_image_url || currentSong.album?.cover_image_url || '';
      let artworkUrl = rawArtwork;
      if (artworkUrl && artworkUrl.startsWith('/')) {
        artworkUrl = window.location.origin + artworkUrl;
      }

      plugin.updateMetadata({
        title: currentSong.title,
        artist: currentSong.artist?.name || 'Unknown Artist',
        album: currentSong.album?.title || 'mumu',
        artworkUrl: artworkUrl || '',
        duration: currentSong.duration || 0,
      }).catch(() => {});
    }
  }, [currentSong, native]);

  useEffect(() => {
    if (native || !MediaSessionNative) return;
    const plugin = MediaSessionNative;

    if (!currentSong) { plugin.stop().catch(console.warn); return; }
    if (!audio.src || audio.native) return;
    const update = () => plugin.updatePlaybackState({
      state: audio.paused ? 'paused' : 'playing',
      position: audio.currentTime,
      duration: Number.isFinite(audio.duration) ? audio.duration : currentSong.duration || 0,
    }).catch(console.warn);
    update();
    audio.addEventListener('seeked', update);
    return () => audio.removeEventListener('seeked', update);
  }, [isPlaying, duration, currentSong?.id, native]);

  useEffect(() => {
    if (native || !MediaSessionNative) return;
    const plugin = MediaSessionNative;

    const listener = (data: any) => {
      const action = data?.action;
      if (action === 'play') { audio.play().catch(console.warn); setIsPlaying(true); notifySyncControl('play'); }
      else if (action === 'pause') { audio.pause(); setIsPlaying(false); notifySyncControl('pause'); }
      else if (action === 'stop') { audio.pause(); setIsPlaying(false); notifySyncControl('pause'); }
      else if (action === 'next') { next(); }
      else if (action === 'previous') { prev(); }
      else if (action === 'seek' && data?.position !== undefined) { seek(data.position); }
    };

    const subscription = plugin.addListener('mediaButton', listener);
    return () => {
      subscription.then((handle: {remove: () => Promise<void>}) => handle.remove()).catch(console.warn);
    };
  }, [prev, next, seek, native]);

  useEffect(() => {
    const stop = () => {
      if (preloadTimerRef.current) clearTimeout(preloadTimerRef.current);
      if (!audio.native) MediaSessionNative?.stop().catch(console.warn);
      audio.reset();
    };
    window.addEventListener('beforeunload', stop);
    return () => window.removeEventListener('beforeunload', stop);
  }, []);

  const playerValue = useMemo<PlayerContextType>(
    () => ({
      queue,
      currentIndex,
      currentSong,
      isPlaying,
      isLoadingTrack,
      currentTime: 0,
      duration: 0,
      volume,
      isMuted,
      repeatMode,
      isShuffle,
      playbackError,
      playSong,
      playQueue,
      playNext,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      clearQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      toggleRepeat,
      toggleShuffle,
    }),
    [
      queue,
      currentIndex,
      currentSong,
      isPlaying,
      isLoadingTrack,
      volume,
      isMuted,
      repeatMode,
      isShuffle,
      playbackError,
      playSong,
      playQueue,
      playNext,
      addToQueue,
      removeFromQueue,
      reorderQueue,
      clearQueue,
      togglePlay,
      next,
      prev,
      seek,
      setVolume,
      toggleMute,
      toggleRepeat,
      toggleShuffle,
    ]
  );

  const timeValue = useMemo(() => ({ currentTime, duration }), [currentTime, duration]);

  return (
    <PlayerContext.Provider value={playerValue}>
      <PlayerTimeContext.Provider value={timeValue}>
        {children}
      </PlayerTimeContext.Provider>
    </PlayerContext.Provider>
  );
};

export default PlayerProvider;
