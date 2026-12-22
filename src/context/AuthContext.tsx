import React, { createContext, useState, useEffect, useCallback } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import type { Profile } from '../types';
import {
  API_BASE_URL,
  AUTH_CHANGED_EVENT,
  apiFetch,
  getAuthToken,
  resolveMediaUrl,
  setAuthToken,
} from '../services/api';

interface AuthContextType {
  user: any | null;
  profile: Profile | null;
  loading: boolean;
  error: string | null;
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
  isConfigured: boolean;
}

export const AuthContext = createContext<AuthContextType | undefined>(undefined);

function toProfile(u: any): Profile {
  return {
    id: u.id,
    username: u.username,
    display_name: u.display_name ?? null,
    avatar_url: resolveMediaUrl(u.avatar_url),
    bio: u.bio ?? null,
    is_admin: Boolean(u.is_admin || u.role === 'admin'),
    created_at: u.created_at,
    updated_at: u.updated_at,
  };
}

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [user, setUser] = useState<any | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const isConfigured = Boolean(API_BASE_URL);

  const loadCurrentUser = useCallback(async () => {
    const token = getAuthToken();
    if (!token) {
      setUser(null);
      setProfile(null);
      setLoading(false);
      return;
    }

    try {
      const { user: me } = await apiFetch<{ user: any }>('/api/auth/me');
      setUser(me);
      setProfile(toProfile(me));
      setError(null);
    } catch (err: any) {
      console.warn('Auth session expired or invalid:', err?.message);
      setUser(null);
      setProfile(null);
      // Clear expired token silently without re-looping if token still exists
      localStorage.removeItem('mumu_auth_token');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadCurrentUser();
  }, [loadCurrentUser]);

  const signOut = useCallback(async () => {
    setLoading(true);
    setAuthToken(null);
    setUser(null);
    setProfile(null);
    setLoading(false);
  }, []);

  // Check web URL query parameters for Google OAuth callback (?token=... or ?error=...)
  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      const urlToken = params.get('token');
      const urlError = params.get('error');

      if (urlToken) {
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
        setAuthToken(urlToken);
      } else if (urlError) {
        setError(urlError);
        const cleanUrl = window.location.pathname;
        window.history.replaceState({}, document.title, cleanUrl);
      }
    } catch {
      // ignore URL parse errors
    }
  }, []);

  // Listen for Capacitor Android deep-link callback (mumu://auth?token=...)
  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;

    const handleDeepLink = (rawUrl: string) => {
      try {
        if (!rawUrl.startsWith('mumu://auth')) return;
        const queryIdx = rawUrl.indexOf('?');
        if (queryIdx === -1) return;
        const params = new URLSearchParams(rawUrl.slice(queryIdx + 1));
        const deepToken = params.get('token');
        const deepError = params.get('error');

        if (deepToken) {
          setLoading(true);
          setAuthToken(deepToken);
        } else if (deepError) {
          setError(deepError);
        }
      } catch (e) {
        console.error('Failed to parse auth deep link:', e);
      }
    };

    CapApp.getLaunchUrl()
      .then((launch) => {
        if (launch?.url) handleDeepLink(launch.url);
      })
      .catch(() => {});

    const subPromise = CapApp.addListener('appUrlOpen', (event) => {
      if (event?.url) handleDeepLink(event.url);
    });

    return () => {
      subPromise.then((sub) => sub.remove()).catch(() => {});
    };
  }, []);

  // Load user on startup and whenever auth token changes
  useEffect(() => {
    loadCurrentUser();

    const onAuthChanged = () => {
      loadCurrentUser();
    };

    window.addEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    return () => {
      window.removeEventListener(AUTH_CHANGED_EVENT, onAuthChanged);
    };
  }, [loadCurrentUser]);

  return (
    <AuthContext.Provider
      value={{ user, profile, loading, error, refreshProfile, signOut, isConfigured }}
    >
      {children}
    </AuthContext.Provider>
  );
};
