import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { Song } from '../types/music';

export interface TrackInfo {
  account:string; song:Song; video?:string; cache:boolean; quality:string; limit:number;
}

interface NativeState {
  token: string;
  position: number;
  duration: number;
  ready: boolean;
  buffering: boolean;
  playing: boolean;
  requested: boolean;
  ended: boolean;
  failed: boolean;
  control?: 'next'|'previous'|'play'|'pause'|'seek';
}

interface PlaybackPlugin {
  open(options: {info?:TrackInfo; token:string; url:string; title:string; artist?:string; album?:string; artwork?:string; volume:number}): Promise<void>;
  command(options: {token:string; action:'play'|'pause'|'seek'|'volume'|'close'|'handoff'; value?:number}): Promise<void>;
  addListener(event:'state', callback:(data:NativeState)=>void): Promise<PluginListenerHandle>;
  addListener(event:'disconnected', callback:(data:{token:string})=>void): Promise<PluginListenerHandle>;
}

const engine = registerPlugin<PlaybackPlugin>('NativePlayback');
const nativeAvailable = Capacitor.getPlatform()==='android' && Capacitor.isPluginAvailable('NativePlayback');

const events = ['loadedmetadata','timeupdate','durationchange','play','pause','canplay','ended',
  'volumechange','waiting','stalled','playing','error','seeked'];

// Public time values are always seconds. A token identifies a single load, including replays of the same song.
class Transport extends EventTarget {
  // A coordinated load prepares Media3 paused. Only the sync clock starts it.
  preparingId?:string;
  private web = new Audio();
  private token = '';
  private url = '';
  private handoffToken = '';
  private last?: NativeState;
  private wanted = false;
  private position = 0;
  private seekTarget?: number;
  private prepared = false;
  private switching = false;
  private transportRevision = 0;
  private listeners?: Promise<PluginListenerHandle[]>;
  private opening: Promise<void> = Promise.resolve();
  private generation = 0;

  constructor() {
    super();
    this.web.preload = 'none';
    for (const name of events) this.web.addEventListener(name,()=>{
      if (!this.native && this.url) this.fire(name);
    });
  }

  private fire(name:string) { this.dispatchEvent(new Event(name)); }
  get loadToken() { return this.token; }
  get native() { return !!(this.token || this.handoffToken); }
  get src() { return this.url; }
  get currentTime() { return this.native ? this.position : this.web.currentTime; }
  set currentTime(time:number) {
    if (!Number.isFinite(time)) return;
    if (!this.native) { this.web.currentTime = time; return; }
    this.position = this.seekTarget = Math.max(0,time);
    void this.send('seek',this.position);
  }
  get duration() { return this.native ? this.last?.duration || 0 : this.web.duration; }
  get paused() { return this.native ? !this.wanted : this.web.paused; }
  get ended() { return this.native ? !!this.last?.ended : this.web.ended; }
  get seeking() { return this.native ? this.seekTarget!==undefined : this.web.seeking; }
  get readyState() { return this.native ? (this.last?.ready ? 4 : this.prepared ? 1 : 0) : this.web.readyState; }
  get playbackRate() { return this.native ? 1 : this.web.playbackRate; }
  get volume() { return this.web.volume; }
  set volume(value:number) { this.web.volume=value; this.updateVolume(); }
  get muted() { return this.web.muted; }
  set muted(value:boolean) { this.web.muted=value; this.updateVolume(); }
  private updateVolume() {
    if (!this.native) return;
    void this.send('volume',this.muted ? 0 : this.volume);
    this.fire('volumechange');
  }

  private receive(state:NativeState) {
    if (!this.token || state.token!==this.token || this.switching) return;
    if (state.failed) { void this.fallback(state.token); return; }
    const old = this.last;
    this.last = state;
    if (!this.seeking) this.position = state.position;
    if (old?.duration!==state.duration) this.fire('durationchange');
    if (state.ready && !this.prepared) {
      this.prepared=true;
      this.fire('loadedmetadata');
    }
    if (state.ready && !old?.ready) this.fire('canplay');
    if (state.playing && !old?.playing) this.fire('playing');
    if (old?.requested!==state.requested || state.ended!==old?.ended) {
      if (state.requested && !state.ended) {
        this.wanted=true;
        this.fire('play');
      } else if (old?.requested || state.ended) {
        this.wanted=false;
        this.fire('pause');
      }
    }
    if (state.buffering && state.requested && (!old?.buffering || !old.requested)) this.fire('waiting');
    this.fire('timeupdate');
    if (state.ended && !old?.ended) this.fire('ended');
    if (state.control) this.dispatchEvent(new CustomEvent('control',{detail:state.control}));
  }

  private async send(action:'play'|'pause'|'seek'|'volume',value?:number) {
    const token = this.token;
    const revision = this.transportRevision;
    try {
      await this.opening;
      if (!token || token!==this.token || this.switching) return;
      // Play/pause may have changed several times while binding the service.
      if ((action==='play' || action==='pause') && revision!==this.transportRevision) return;
      if (action==='seek' && this.seekTarget!==value) return;
      await engine.command({token,action,value});
      if (token===this.token && action==='seek' && this.seekTarget===value) {
        this.seekTarget=undefined;
        this.fire('seeked');
      }
    } catch { await this.fallback(token); }
  }

  async play() {
    if (!this.native) return this.web.play();
    this.wanted=true;
    this.transportRevision++;
    await this.send('play');
  }
  pause() {
    if (!this.native) return this.web.pause();
    this.wanted=false;
    this.transportRevision++;
    void this.send('pause');
  }
  load() { if (!this.native) this.web.load(); }

  // Invalidate callbacks immediately but retain the bound session while resolving
  // a replacement. Only a real stop, failed resolution or web source closes it.
  reset(replacing=false) {
    this.generation++;
    this.switching=false;
    const token = this.token || this.handoffToken;
    const alreadyWaiting = !!this.handoffToken;
    this.handoffToken = replacing ? token : '';
    this.url='';
    this.token='';
    this.wanted=false;
    this.position=0;
    this.prepared=false;
    this.last=undefined;
    this.seekTarget=undefined;
    if (this.handoffToken) {
      if (!alreadyWaiting) void engine.command({token,action:'handoff'}).catch(()=>{
        if (this.handoffToken===token) this.reset();
      });
      this.fire('enginechange');
    } else if (token) {
      void engine.command({token,action:'close'}).catch(()=>{});
      this.fire('enginechange');
    } else if (this.web.hasAttribute('src')) {
      this.web.pause();
      this.web.removeAttribute('src');
      this.web.load();
    }
    this.fire('timeupdate');
    this.fire('durationchange');
  }

  private startWeb() {
    this.web.preload='auto';
    this.web.src=this.url;
  }

  private async fallback(token:string) {
    if (!token || token!==this.token || this.switching) return;
    console.warn('Media3 playback unavailable, switching this track to the web player.');
    this.switching=true;
    if (this.wanted) this.fire('waiting');
    const generation=this.generation;
    try { await engine.command({token,action:'close'}); }
    catch { /* The Android service may already have disconnected. */ }
    if (generation!==this.generation) return;
    this.token='';
    this.switching=false;
    if (this.url.startsWith('mumu-cache://')) {
      this.wanted=false;
      this.fire('error');
      return;
    }
    this.startWeb();
    if (this.position>0) this.web.currentTime=this.position;
    this.fire('enginechange');
    if (this.wanted) await this.web.play().catch(error=>{
      if (generation===this.generation && error?.name!=='AbortError') this.fire('error');
    });
  }

  select(url:string,song:Song,info?:TrackInfo) {
    const useNative=nativeAvailable && (url.startsWith('https://') || url.startsWith('mumu-cache://'));
    if (this.url || (!useNative && this.handoffToken)) this.reset(useNative);
    this.url=url;
    if (!useNative) {
      this.startWeb();
      return;
    }
    this.handoffToken='';
    const token=this.token=crypto.randomUUID();
    this.fire('enginechange');
    this.listeners ??= Promise.all([
      engine.addListener('state',state=>this.receive(state)),
      engine.addListener('disconnected',event=>{void this.fallback(event.token);}),
    ]);
    this.opening=this.listeners.then(async()=>{
      if (this.token!==token) return;
      await engine.open({info,token,url,title:song.title,artist:song.artist?.name,album:song.album?.title,
        artwork:song.cover_image_url || song.album?.cover_image_url || undefined,volume:this.muted ? 0 : this.volume});
    }).catch(()=>this.fallback(token));
  }
}

export const audio = new Transport();
export const setSource = (url:string,song:Song,info?:TrackInfo)=>audio.select(url,song,info);
export const subscribeEngine = (listener:()=>void) => {
  audio.addEventListener('enginechange',listener);
  return ()=>audio.removeEventListener('enginechange',listener);
};
export const usingNative = ()=>audio.native;
