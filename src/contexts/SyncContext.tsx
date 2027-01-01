import { androidData, data, profile, restoredQueues } from '../services/nativeData';
import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { apiFetch } from '../services/api';
import { normalizeProfile } from '../services/normalize';
import { useAuth } from '../hooks/useAuth';
import { usePlayer } from '../hooks/usePlayer';
import { audio } from '../playback/transport';
import type { Profile } from '../types';

export interface SyncSession {
  id: string;
  host_id: string;
  guest_id: string;
  status: 'pending' | 'active' | 'ended' | 'declined';
  created_at?: string;
  updated_at?: string;
  host?: Profile;
  guest?: Profile;
}

interface SyncContextType {
  activeSession: SyncSession | null;
  connectedFriend: Profile | null;
  isController: boolean;
  syncStatus:string;
  latencyMs?:number;
  createSession: (friendId: string) => Promise<void>;
  requestSyncInvite: (friendId: string) => Promise<void>;
  acceptSession: (sessionId: string) => Promise<void>;
  declineSession: (sessionId: string) => Promise<void>;
  cancelSession: (sessionId: string) => Promise<void>;
  leaveSession: () => Promise<void>;
  pendingRequests: SyncSession[];
  sentRequests: SyncSession[];
}

const SyncContext = createContext<SyncContextType | undefined>(undefined);

function normalizeSession(s: any): SyncSession {
  return {
    id: s.id,
    host_id: s.host_id,
    guest_id: s.guest_id,
    status: s.status,
    created_at: s.created_at,
    updated_at: s.updated_at,
    host: normalizeProfile(s.host) ?? undefined,
    guest: normalizeProfile(s.guest) ?? undefined,
  };
}

export const SyncProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const { playQueue, currentSong, queue, currentIndex } = usePlayer();
  const [latencyMs,setLatencyMs]=useState<number>();
  const [syncStatus,setSyncStatus]=useState('Connecting');
  const [activeSession, setActiveSession] = useState<SyncSession | null>(null);
  const [pendingRequests, setPendingRequests] = useState<SyncSession[]>([]);
  const [sentRequests, setSentRequests] = useState<SyncSession[]>([]);

  const player = useRef({currentSong, queue, currentIndex});
  player.current = {currentSong, queue, currentIndex};
  const localChange = useRef<() => void>(() => {});
  useEffect(() => localChange.current(), [currentSong?.id, queue, currentIndex]);

  const connectedFriend = activeSession
    ? activeSession.host_id === user?.id
      ? activeSession.guest || null
      : activeSession.host || null
    : null;

  // Both connected users are equal co-controllers in collaborative sync!
  const isController = true;

  // Fetch pending, sent and active sessions
  const fetchPendingAndSent = useCallback(async () => {
    if (!user) return;
    try {
      const data = await apiFetch<{
        pending: any[];
        sent: any[];
        active: any | null;
      }>('/api/sync/sessions');

      setPendingRequests((data.pending ?? []).map(normalizeSession));
      setSentRequests((data.sent ?? []).map(normalizeSession));
      setActiveSession(data.active ? normalizeSession(data.active) : null);
    } catch (err) {
      console.error('Error fetching sync requests:', err);
    }
  }, [user?.id]);

  // Poll notifications & restore active session on mount
  useEffect(() => {
    if (!user) {
      setActiveSession(null);
      setPendingRequests([]);
      setSentRequests([]);
      return;
    }

    fetchPendingAndSent();
    const interval = setInterval(fetchPendingAndSent, 3000);
    return () => clearInterval(interval);
  }, [user, fetchPendingAndSent]);

  // One ordered stream per friendship. Only explicit controls change the leader.
  useEffect(() => {
    if (!activeSession || !user || activeSession.status !== 'active') return;
    if (activeSession.host_id!==user.id && activeSession.guest_id!==user.id) return;
    const path = '/api/sync/sessions/' + activeSession.id + '/state';
    const generation = crypto.randomUUID();
    const account = user.id;
    let native = androidData;
    let live=false, nativePlaying=false;
    setLatencyMs(undefined);
    setSyncStatus(native?'Connecting':'HTTP');
    let removeListener: (()=>Promise<void>)|undefined;
    let nativeTarget = 0, received = 0;
    let closed = false, busy = false, initialized = false;
    let snapshot: any = null;
    let offset = 0, best = Infinity, lastSent = 0;
    let pending: any = null;
    let timer: number;
    let failures = 0;
    let remoteQueue: typeof queue | undefined;
    let remoteIndex = -1;
    let loading = false;
    const position = () => native ? nativeTarget + (nativePlaying ? (performance.now()-received)/1000 : 0)
      : snapshot.currentTime + (snapshot.isPlaying
      ? Math.max(0, Date.now() + offset - snapshot.timestamp) / 1000 : 0);
    function adopt() {
      const q = snapshot.queue || [snapshot.song];
      const index = snapshot.index ?? 0;
      if (player.current.currentSong?.id !== snapshot.song.id ||
          player.current.currentIndex !== index || q.length !== player.current.queue.length ||
          q.some((song: any, i: number) => song.id !== player.current.queue[i]?.id)) {
        loading = player.current.currentSong?.id !== snapshot.song.id;
        if (loading && native) audio.preparingId=snapshot.song.id;
        remoteQueue = q;
        remoteIndex = index;
        playQueue(q, index);
      }
    }
    function align() {
      if ((native && audio.native) || !snapshot || loading || pending || audio.readyState < 1 ||
          player.current.currentSong?.id !== snapshot.song.id || audio.seeking) return;
      const target = position();
      if (target >= audio.duration) return;
      if (Math.abs(audio.currentTime - target) > 0.45) audio.currentTime = target;
      if (!(native ? nativePlaying : snapshot.isPlaying)) audio.pause();
      else if (audio.paused && (!audio.ended || target < audio.duration - 1)) audio.play().catch(console.warn);
    }
    function ready() {
      loading = false;
      if (snapshot?.senderId !== user.id) align();
    }
    function send(type: string, playing = !audio.paused) {
      const {currentSong: song, queue, currentIndex} = player.current;
      if (!song || closed) return;
      const start = Math.max(0, currentIndex - 15);
      pending = {type, song, queue: queue.slice(start, start + 48), index: currentIndex - start,
        currentTime: type === 'track' ? 0 : audio.currentTime, isPlaying: playing,
        commandId: crypto.randomUUID()};
      if (initialized) void pump();
    }
    async function pump() {
      if (busy || closed) return;
      if (native) {
        if (!initialized) return;
        const command = pending;
        pending = null;
        void profile(account,'sendSync',{generation,command}).catch(console.warn);
        return;
      }
      busy = true;
      clearTimeout(timer);
      const command = initialized && pending;
      if (command) pending = null;
      const revision = snapshot?.revision ?? 0;
      const start = Date.now();
      try {
        const response = await apiFetch(path + (command ? '' : '?since=' + revision), {
          signal: AbortSignal.timeout(5000),
          ...(command ? {method: 'POST', body: JSON.stringify({...command, baseRevision: revision})} : {})
        });
        if (closed) return;
        failures = 0;
        const elapsed = Date.now() - start;
        if (elapsed <= best && response.serverTime) {
          best = elapsed;
          offset = response.serverTime - start - elapsed / 2;
        }
        if (command) {
          lastSent = Date.now();
          snapshot = {...command, senderId: user.id, timestamp: response.serverTime, revision: response.revision};
          return;
        }
        if (response.status !== 'active') { setActiveSession(null); return; }
        initialized = true;
        if (response.sync_state && !pending) {
          snapshot = response.sync_state;
          adopt();
          align();
        } else if (!snapshot && !pending && response.host_id === user.id) {
          send('init');
        } else if (snapshot?.senderId !== user.id) {
          align();
        } else if (!audio.paused && !loading && Date.now() - lastSent > 4000) {
          send('heartbeat');
        }
      } catch (error: any) {
        if (closed) return;
        failures = Math.min(5, failures + 1);
        if (error.message === 'Session not found' || error.message === 'Inactive session') setActiveSession(null);
        else if (command && !pending && (error instanceof TypeError || error.name === 'TimeoutError')) pending = command;
        else console.warn('Playback sync', error.message);
      } finally {
        busy = false;
        if (!closed) timer = window.setTimeout(pump, failures ? 300 * 2 ** failures : pending && initialized ? 30 : 450);
      }
    }
    localChange.current = () => {
      const {queue, currentIndex, currentSong} = player.current;
      if (restoredQueues.has(queue)) return;
      if (queue === remoteQueue && currentIndex === remoteIndex) { remoteQueue = undefined; return; }
      loading = false;
      if (currentSong?.id !== snapshot?.song.id) {
        audio.preparingId=live ? currentSong?.id : undefined;
        send('track', true);
      }
      else send('queue');
    };
    // Only the last controller advances the queue, including shuffle and repeat.
    const ended = (event: Event) => {
      if (!snapshot) return;
      if (snapshot.senderId !== user.id) event.stopImmediatePropagation();
      else window.setTimeout(() => {
        if (!closed && audio.ended) send('control', false);
      }, 100);
    };
    audio.addEventListener('ended', ended, true);
    const control = (e: Event) => send('control', (e as CustomEvent).detail.action === 'play');
    const seek = () => send('seek');
    const resume = () => { if (!document.hidden) { best = Infinity; void pump(); } };
    window.addEventListener('mumu-sync-control', control);
    window.addEventListener('mumu-seek', seek);
    audio.addEventListener('loadedmetadata', ready);
    document.addEventListener('visibilitychange', resume);
    async function start() {
      if (native) {
        try {
          const listener = await data.addListener('friendState',event=>{
            if (closed || event.generation!==generation) return;
            if (event.ended) { setActiveSession(null); return; }
            if (event.status) {
              live=['Live','Preparing both players','Starting together'].includes(event.status);
              setLatencyMs(live && event.rtt!=null && event.rtt>=0 ? event.rtt : undefined);
              setSyncStatus(event.status);
              return;
            }
            if (event.error) { setSyncStatus('Sync update rejected'); console.warn('Sync command rejected',event.error); return; }
            if (event.action==='init') { if (!pending) send('init'); return; }
            if (event.snapshot) {
              snapshot = event.snapshot;
              if (snapshot.senderId!==account) adopt();
            }
            if (!snapshot || snapshot.revision!==event.revision) return;
            nativePlaying=event.playing ?? snapshot.isPlaying;
            nativeTarget = event.target;
            received = performance.now();
            if (!event.handled && snapshot.senderId!==account) align();
            if (event.action==='heartbeat' && !audio.native && !audio.paused && !loading &&
                snapshot.song.id===player.current.currentSong?.id) send('heartbeat');
          });
          if (closed) { await listener.remove(); return; }
          removeListener = ()=>listener.remove();
          await profile(account,'startSync',{session:activeSession!.id,generation});
          if (closed) {
            await data.run({op:'stopSync',account,generation});
            return;
          }
          initialized = true;
          if (pending) void pump();
          return;
        } catch {
          void removeListener?.();
          removeListener=undefined;
          native=false;
          setSyncStatus('HTTP');
        }
      }
      void pump();
    }
    void start();
    return () => {
      if (native) {
        void removeListener?.();
        void data.run({op:'stopSync',account,generation}).catch(()=>{});
      }
      audio.preparingId=undefined;
      closed = true;
      audio.removeEventListener('ended', ended, true);
      clearTimeout(timer);
      localChange.current = () => {};
      window.removeEventListener('mumu-sync-control', control);
      window.removeEventListener('mumu-seek', seek);
      audio.removeEventListener('loadedmetadata', ready);
      document.removeEventListener('visibilitychange', resume);
    };
  }, [activeSession?.id, activeSession?.status, user?.id, playQueue]);

  // Actions
  const createSession = async (friendId: string) => {
    if (!user) return;
    try {
      const { session } = await apiFetch<{ session: any }>('/api/sync/sessions', {
        method: 'POST',
        body: JSON.stringify({ host_id: user.id, guest_id: friendId }),
      });
      const normalized = normalizeSession(session);
      if (normalized.status === 'active') {
        setActiveSession(normalized);
      }
      await fetchPendingAndSent();
    } catch (err: any) {
      console.error('Failed to create sync session:', err?.message);
      alert(`Could not send sync invite: ${err?.message || 'Unknown error'}`);
      throw err;
    }
  };

  const requestSyncInvite = async (friendId: string) => {
    if (!user) return;
    await apiFetch('/api/sync/sessions', {
      method: 'POST',
      body: JSON.stringify({ guest_id: friendId }),
    });
    fetchPendingAndSent();
  };

  const acceptSession = async (sessionId: string) => {
    const { session } = await apiFetch<{ session: any }>(
      `/api/sync/sessions/${encodeURIComponent(sessionId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status: 'active' }),
      }
    );
    setActiveSession(normalizeSession(session));
    fetchPendingAndSent();
  };

  const declineSession = async (sessionId: string) => {
    await apiFetch(`/api/sync/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'declined' }),
    }).catch(() => {});
    if (activeSession?.id === sessionId) setActiveSession(null);
    fetchPendingAndSent();
  };

  const cancelSession = async (sessionId: string) => {
    await apiFetch(`/api/sync/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    }).catch(() => {});
    if (activeSession?.id === sessionId) setActiveSession(null);
    fetchPendingAndSent();
  };

  const leaveSession = async () => {
    if (activeSession) {
      await apiFetch(`/api/sync/sessions/${encodeURIComponent(activeSession.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'ended' }),
      }).catch(() => {});
    }
    setActiveSession(null);
    fetchPendingAndSent();
  };

  return (
    <SyncContext.Provider
      value={{
        activeSession,
        connectedFriend,
        isController,
        syncStatus,
        latencyMs,
        createSession,
        requestSyncInvite,
        acceptSession,
        declineSession,
        cancelSession,
        leaveSession,
        pendingRequests,
        sentRequests,
      }}
    >
      {children}
    </SyncContext.Provider>
  );
};

export const useSync = () => {
  const context = useContext(SyncContext);
  if (context === undefined) {
    throw new Error('useSync must be used within a SyncProvider');
  }
  return context;
};
