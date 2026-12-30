import { androidData, profile } from '../services/nativeData';
import { searchHistoryKey } from '../hooks/useSearchHistory';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import React, { useState, useEffect, useCallback } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { getYTCookie, setYTCookie, isYouTubeSignedIn, signInToYouTube, signOutFromYouTube } from '../services/ytmusicClient';
import { motion } from 'framer-motion';
import { ArrowLeft, ChevronRight, Loader2, Trash2, HardDrive, AudioLines, DownloadCloud, Info, Music2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSettings } from '../contexts/SettingsContext';
import { streamQuality } from '../contexts/SettingsContext';
import { useAccentTheme } from '../contexts/AccentThemeContext';
import {
  getCacheSize,
  getCachedSongCount,
  clearAllCache,
  formatCacheSize,
} from '../services/offlineCache';

// ─── Section Card ────────────────────────────────────────────
const SectionCard: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="mx-4 mb-5 bg-[#17171a] rounded-[22px] overflow-hidden border border-white/5">
    {children}
  </div>
);

const appUpdates = registerPlugin<{checkNow():Promise<void>}>('AppUpdates');

const SectionRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  sub?: string;
  onClick?: () => void;
  rightNode?: React.ReactNode;
}> = ({ icon, label, sub, onClick, rightNode }) => (
  <motion.button
    whileTap={{ scale: 0.98 }}
    onClick={onClick}
    className="w-full flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors text-left"
  >
    <span className="flex-shrink-0 text-zinc-400">{icon}</span>
    <div className="flex-1 min-w-0">
      <p className="text-[14px] font-medium text-white">{label}</p>
      {sub && <p className="text-xs text-zinc-400">{sub}</p>}
    </div>
    {rightNode ?? <ChevronRight className="h-4 w-4 text-zinc-600 flex-shrink-0" />}
  </motion.button>
);

const Divider: React.FC = () => <div className="h-px bg-white/5 mx-4" />;

// Toggle row for on/off settings
const ToggleRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  sub?: string;
  value: boolean;
  onChange: (v: boolean) => void;
}> = ({ icon, label, sub, value, onChange }) => (
  <motion.button
    whileTap={{ scale: 0.98 }}
    onClick={() => onChange(!value)}
    className="w-full flex items-center gap-3.5 px-4 py-3.5 active:bg-white/5 transition-colors text-left"
  >
    <span className="flex-shrink-0 text-zinc-400">{icon}</span>
    <div className="flex-1 min-w-0">
      <p className="text-[14px] font-medium text-white">{label}</p>
      {sub && <p className="text-xs text-zinc-400">{sub}</p>}
    </div>
    <div
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onChange(!value);
      }}
      className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
        value ? 'bg-emerald-600' : 'bg-neutral-700'
      }`}
    >
      <span
        className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white transition-transform ${
          value ? 'translate-x-5' : ''
        }`}
      />
    </div>
  </motion.button>
);

// ─── Audio Quality Setting ───────────────────────────────────
const AudioQualitySetting: React.FC = () => {
  const { audioQuality, setAudioQuality } = useSettings();

  const selected=streamQuality(audioQuality);
  const {accentRgb}=useAccentTheme();
  return <section className="mx-4 mb-5 p-5 rounded-[24px] border border-white/10"
    style={{background:'radial-gradient(ellipse at 0 0, rgba('+accentRgb+',.48), transparent 90%), #17171a'}}>
    <h2 className="font-bold text-lg flex gap-2 items-center"><AudioLines size={20}/>Streaming quality</h2>
    <div role="group" aria-label="Streaming quality" className="my-4 flex bg-black/35 rounded-full p-1">
      {(['low','auto','original'] as const).map(q=>{
        const active=streamQuality(q)===selected;
        return <button key={q} aria-pressed={active} onClick={()=>setAudioQuality(q)}
          className="flex-1 py-2 rounded-full text-sm text-white/75 font-semibold aria-pressed:bg-white aria-pressed:text-black">
          {q==='original'?'High':q==='low'?'Low':'Auto'}</button>;
      })}
    </div>
    <p className="text-[13px] text-white/80">{selected==='LOW'?'Use less data on the next stream.':selected==='AUTO'?
      'Let the player choose an available format.':'Prefer the highest available quality.'}</p>
    <p className="text-xs mt-1 text-white/60">Applies from the next track.</p>
  </section>;
};

// ─── Settings Page ────────────────────────────────────────────
export const Settings: React.FC = () => {
  const { user, signOut } = useAuth();
  const [deleting, setDeleting] = useState(false);
  async function deleteAccount() {
    if (deleting || window.prompt('Permanently delete your MuMu profile, playlists, likes, history and friendships? Type DELETE to confirm.') !== 'DELETE') return;
    setDeleting(true);
    try {
      await apiFetch('/api/users/me', {method:'DELETE', body: JSON.stringify({confirmation:'DELETE'})});
    } catch {
      setDeleting(false);
      window.alert('Deletion could not be confirmed. Check your connection and try again.');
      return;
    }
    for (const key of Object.keys(localStorage)) {
      if (key.startsWith('mumu:lyrics:'+user?.id+':')) localStorage.removeItem(key);
    }
    if (user) localStorage.removeItem(searchHistoryKey(user.id));
    localStorage.removeItem('mumu:lyrics-provider:'+user?.id);
    localStorage.removeItem('mumu:pending-listens:'+user?.id);
    localStorage.removeItem('mumu:listens:'+user?.id);
    if (androidData && user) await profile(user.id,'purge').catch(console.warn);
    await signOut();
    await clearAllCache().catch(console.warn);
    window.location.replace('/login');
  }
  const nav = useNavigate();
  const {
    offlineCacheEnabled,
    setOfflineCacheEnabled,
    cacheLimitBytes,
  } = useSettings();

  const [cacheSize, setCacheSize] = useState(0);
  const [cachedSongCount, setCachedSongCount] = useState(0);
  const [clearingCache, setClearingCache] = useState(false);
  const [ytCookie, setYtCookieState] = useState(() => getYTCookie());
  const [cookieSaved, setCookieSaved] = useState(false);
  const [ytSignedIn, setYtSignedIn] = useState(false);
  const [ytSigningIn, setYtSigningIn] = useState(false);

  const refreshSignInState = useCallback(async () => {
    if (!Capacitor.isNativePlatform()) {
      setYtSignedIn(Boolean(getYTCookie()));
      return;
    }
    try {
      setYtSignedIn(await isYouTubeSignedIn());
    } catch {
      setYtSignedIn(false);
    }
  }, []);

  useEffect(() => {
    refreshSignInState();
  }, [refreshSignInState]);

  const handleSignIn = async () => {
    setYtSigningIn(true);
    try {
      const ok = await signInToYouTube();
      if (ok) {
        setYtSignedIn(true);
        const cookie = getYTCookie();
        if (cookie) setYtCookieState(cookie);
      }
    } finally {
      setYtSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOutFromYouTube();
    setYtCookieState('');
    setYtSignedIn(false);
  };

  const handleSaveCookie = async () => {
    await setYTCookie(ytCookie);
    setCookieSaved(true);
    setTimeout(() => setCookieSaved(false), 2000);
  };

  const refreshCacheStats = useCallback(() => {
    setCacheSize(getCacheSize());
    setCachedSongCount(getCachedSongCount());
    if (androidData && user) void profile<{bytes:number;count:number}>(user.id,'stats',{limit:cacheLimitBytes})
      .then(stats=>{
        setCacheSize(getCacheSize()+stats.bytes);
        setCachedSongCount(getCachedSongCount()+stats.count);
      }).catch(console.warn);
  }, [user?.id,cacheLimitBytes]);

  const handleClearCache = useCallback(async () => {
    setClearingCache(true);
    try {
      if (androidData && user) await profile(user.id,'clear');
      await clearAllCache();
      refreshCacheStats();
    } catch {
      // Silently fail
    } finally {
      setClearingCache(false);
    }
  }, [refreshCacheStats]);

  // Refresh cache stats on mount and when cache is toggled
  useEffect(() => {
    refreshCacheStats();
  }, [offlineCacheEnabled, refreshCacheStats]);

  return (
    <div className="min-h-screen bg-black pb-32">
      {/* Header */}
      <div className="sticky top-0 z-20 bg-black pt-safe">
        <div className="px-4 py-4 flex items-center gap-3">
          <motion.button
            whileTap={{ scale: 0.92 }}
            aria-label="Back" onClick={() => nav(-1)}
            className="p-2.5 bg-zinc-900 text-white rounded-full"
          >
            <ArrowLeft className="h-5 w-5" />
          </motion.button>
          <h1 className="text-2xl tracking-tight font-bold text-white">Settings</h1>
        </div>
      </div>

      {Capacitor.getPlatform()==='android' && <AudioQualitySetting/>}
      <h2 className="mx-5 mb-2 font-bold text-lg">Storage</h2>
      <SectionCard>
        <ToggleRow
          icon={<HardDrive size={19}/>}
          label="Offline cache"
          sub="Keep recently played tracks on this phone"
          value={offlineCacheEnabled}
          onChange={setOfflineCacheEnabled}
        />
        <Divider />
        <div className="px-4 py-3.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>{cachedSongCount} cached {cachedSongCount===1?'track':'tracks'}</span>
            <span className="text-zinc-200">{formatCacheSize(cacheSize)} of {formatCacheSize(cacheLimitBytes)}</span>
          </div>
          <div className="mt-3 h-1.5 rounded-full bg-white/10 overflow-hidden">
            <div className="h-full rounded-full bg-emerald-300" style={{width:Math.min(100,cacheSize/Math.max(1,cacheLimitBytes)*100)+'%'}}/>
          </div>
        </div>
        <Divider />
        <button
          onClick={handleClearCache}
          disabled={cacheSize === 0 || clearingCache}
          className="w-full flex items-center justify-center gap-2 px-4 py-3 text-red-400 text-sm font-medium active:bg-white/5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {clearingCache ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          Clear Cache
        </button>
      </SectionCard>

      <h2 className="mx-5 mb-2 font-bold text-lg">Connected account</h2>
      <SectionCard>
        <div className="px-4 py-3.5 space-y-2.5">
          <div className="flex items-center justify-between">
            <p className="flex items-center gap-2 font-semibold text-sm"><Music2 size={18}/>YouTube Music</p>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${ytSignedIn ? 'bg-green-500/15 text-green-400' : 'bg-zinc-800 text-zinc-400'}`}>
              {ytSignedIn ? 'Signed in' : 'Not signed in'}
            </span>
          </div>

          {Capacitor.isNativePlatform() ? (
            <button
              onClick={ytSignedIn ? handleSignOut : handleSignIn}
              disabled={ytSigningIn}
              className="w-full py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold transition-colors disabled:opacity-60 flex items-center justify-center gap-2"
            >
              {ytSigningIn ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {ytSignedIn ? 'Sign out of YouTube' : 'Sign in to YouTube'}
            </button>
          ) : (
            <p className="text-xs text-zinc-400">Sign-in is only available in the Android app.</p>
          )}

          <details className="text-xs text-zinc-400">
            <summary className="cursor-pointer font-bold text-zinc-400">Advanced sign-in</summary>
            <textarea
              value={ytCookie}
              onChange={(e) => setYtCookieState(e.target.value)}
              placeholder="Paste music.youtube.com Cookie header (contains SAPISID=...)"
              rows={2}
              className="w-full mt-2 px-3 py-2 bg-zinc-900 border border-white/10 rounded-xl text-xs text-white placeholder-zinc-600 focus:outline-none focus:border-zinc-400"
            />
            <button
              onClick={handleSaveCookie}
              className="mt-2 w-full py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold transition-colors"
            >
              {cookieSaved ? 'Saved!' : 'Save Cookie'}
            </button>
          </details>
        </div>
      </SectionCard>

      <h2 className="mx-5 mb-2 font-bold text-lg">About MuMu</h2>
      <SectionCard>
        <SectionRow
          icon={<Info size={19}/>}
          label="App version"
          sub="3.2.0"
          rightNode={<span />}
        />
        {Capacitor.getPlatform()==='android' && <>
          <Divider />
          <SectionRow icon={<DownloadCloud size={19}/>} label="Check for updates" sub="Latest stable release from GitHub"
            onClick={()=>void appUpdates.checkNow().catch(()=>window.alert('Could not check for updates.'))}/>
        </>}
      </SectionCard>
      <button disabled={deleting} onClick={deleteAccount} className="mx-5 py-3 flex gap-2 items-center text-sm font-semibold text-red-300">
        <Trash2 size={16}/>{deleting?'Deleting…':'Delete MuMu account'}
      </button>
    </div>
  );
};

export default Settings;
