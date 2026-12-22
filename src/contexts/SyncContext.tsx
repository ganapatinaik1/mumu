import React, { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { apiFetch } from '../services/api';
import { normalizeProfile } from '../services/normalize';
import { useAuth } from '../hooks/useAuth';
import { usePlayer } from '../hooks/usePlayer';
import { audio } from './PlayerContext';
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
  const { playSong, currentSong, queue, isPlaying } = usePlayer();
  const [activeSession, setActiveSession] = useState<SyncSession | null>(null);
  const [pendingRequests, setPendingRequests] = useState<SyncSession[]>([]);
  const [sentRequests, setSentRequests] = useState<SyncSession[]>([]);

  const ignoreNextEvent = useRef(false);
  const localUserPaused = useRef(false);
  const currentSongRef = useRef(currentSong);
  const queueRef = useRef(queue);
  const isPlayingRef = useRef(isPlaying);
  const activeSessionIdRef = useRef<string | null>(null);
  const lastRemoteStateRef = useRef<number>(0);

  useEffect(() => { currentSongRef.current = currentSong; }, [currentSong]);
  useEffect(() => { queueRef.current = queue; }, [queue]);
  useEffect(() => { isPlayingRef.current = isPlaying; }, [isPlaying]);
  useEffect(() => { activeSessionIdRef.current = activeSession?.id ?? null; }, [activeSession?.id]);

  const connectedFriend = activeSession
    ? activeSession.host_id === user?.id
      ? activeSession.guest || null
      : activeSession.host || null
    : null;

  // Both connected users are equal co-controllers in collaborative sync!
  const isController = true;

  // Push local playback state to the server (peers poll it)
  const broadcastSyncState = useCallback(
    (type: string, extraData?: any) => {
      const sessionId = activeSessionIdRef.current;
      const song = currentSongRef.current;
      if (!sessionId || !song || !user) return;

      const payload = {
        type,
        senderId: user.id,
        song,
        queue: type === 'heartbeat' ? undefined : queueRef.current,
        isPlaying: isPlayingRef.current,
        currentTime: audio.currentTime,
        timestamp: Date.now(),
        ...extraData,
      };

      apiFetch(`/api/sync/sessions/${encodeURIComponent(sessionId)}/state`, {
        method: 'POST',
        body: JSON.stringify(payload),
      }).catch(() => {});
    },
    [user?.id]
  );

  const applyRemoteState = useCallback((remote: any) => {
    if (!remote || !remote.song || !remote.senderId) return;
    if (remote.senderId === user?.id) return;
    if (remote.type === 'resync-request') {
      broadcastSyncState('resync-response');
      return;
    }

    const networkDelay = (Date.now() - remote.timestamp) / 1000;
    const targetTime = remote.isPlaying
      ? remote.currentTime + (networkDelay > 0 && networkDelay < 5 ? networkDelay : 0)
      : remote.currentTime;

    ignoreNextEvent.current = true;

    let remoteStateApplied = false;
    const apply = () => {
      if (remoteStateApplied) return;
      remoteStateApplied = true;
      if (Math.abs(audio.currentTime - targetTime) > 0.35) {
        audio.currentTime = Math.max(0, targetTime);
      }
      if (remote.isPlaying && audio.paused) {
        audio.play().catch(console.warn);
      } else if (!remote.isPlaying && !audio.paused) {
        audio.pause();
      }
      setTimeout(() => { ignoreNextEvent.current = false; }, 800);
    };

    if (currentSongRef.current?.id !== remote.song.id) {
      const q = remote.queue && remote.queue.length > 0 ? remote.queue : [remote.song];
      audio.addEventListener('loadedmetadata', apply, { once: true });
      playSong(remote.song, q);
      setTimeout(apply, 1200);
    } else {
      apply();
    }
  }, [broadcastSyncState, playSong, user?.id]);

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

  // Poll remote playback state while a session is active
  useEffect(() => {
    const sessionId = activeSession?.id;
    if (!sessionId || !user || activeSession.status !== 'active') return;

    broadcastSyncState('init');

    let cancelled = false;
    const pollState = async () => {
      try {
        const res = await apiFetch<{ status: string; sync_state: any }>(
          `/api/sync/sessions/${encodeURIComponent(sessionId)}/state`
        );
        if (cancelled) return;

        if (res.status === 'ended' || res.status === 'declined') {
          setActiveSession(null);
          return;
        }

        if (res.sync_state) {
          const remoteTs = Number(res.sync_state.timestamp) || 0;
          if (remoteTs > lastRemoteStateRef.current) {
            lastRemoteStateRef.current = remoteTs;
            applyRemoteState(res.sync_state);
          }
        }
      } catch {
        // ignore transient network errors
      }
    };

    pollState();
    const interval = setInterval(pollState, 1500);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, [activeSession?.id, activeSession?.status, user, applyRemoteState, broadcastSyncState]);

  // Track deliberate play/pause controls and broadcast
  useEffect(() => {
    const onSyncControl = (event: Event) => {
      if (!activeSession || ignoreNextEvent.current) return;
      const action = (event as CustomEvent<{ action: 'play' | 'pause' }>).detail?.action;
      if (!action) return;
      localUserPaused.current = action === 'pause';
      broadcastSyncState(action, { isPlaying: action === 'play', currentTime: audio.currentTime });
    };

    window.addEventListener('mumu-sync-control', onSyncControl);
    return () => window.removeEventListener('mumu-sync-control', onSyncControl);
  }, [activeSession, broadcastSyncState]);

  // Broadcast track changes
  useEffect(() => {
    if (!activeSession || ignoreNextEvent.current) return;
    broadcastSyncState('track-change');
  }, [currentSong?.id, activeSession, broadcastSyncState]);

  // After an interruption, ask the other peer for its latest shared state
  useEffect(() => {
    if (!activeSession) return;
    const onVisibilityChange = () => {
      if (!document.hidden && !localUserPaused.current && audio.paused) {
        broadcastSyncState('resync-request');
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => document.removeEventListener('visibilitychange', onVisibilityChange);
  }, [activeSession, broadcastSyncState]);

  // Broadcast seek events
  useEffect(() => {
    if (!activeSession) return;
    const onSeeked = () => {
      if (!ignoreNextEvent.current) {
        broadcastSyncState('seek');
      }
    };
    audio.addEventListener('seeked', onSeeked);
    return () => audio.removeEventListener('seeked', onSeeked);
  }, [activeSession, broadcastSyncState]);

  // Position heartbeats keep both peers within a fraction of a second
  useEffect(() => {
    if (!activeSession) return;
    const interval = setInterval(() => {
      if (isPlayingRef.current && !ignoreNextEvent.current) {
        broadcastSyncState('heartbeat');
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [activeSession?.id, broadcastSyncState]);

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
      body: JSON.stringify({ host_id: friendId, guest_id: user.id }),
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
