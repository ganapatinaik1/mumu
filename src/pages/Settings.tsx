import { androidData, profile } from '../services/nativeData';
import { searchHistoryKey } from '../hooks/useSearchHistory';
import { apiFetch } from '../services/api';
import { useAuth } from '../hooks/useAuth';
import React, { useState, useEffect, useCallback } from 'react';
import { Capacitor, registerPlugin } from '@capacitor/core';
import { getYTCookie, setYTCookie, isYouTubeSignedIn, signInToYouTube, signOutFromYouTube } from '../services/ytmusicClient';
import {NativeBrowse,button,type Preference} from '../components/browse/NativeBrowse';
import {useBackDismiss} from '../hooks/useBackDismiss';
import { ArrowLeft, ChevronRight, X } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useSettings } from '../contexts/SettingsContext';
import { streamQuality } from '../contexts/SettingsContext';

import {
  getCacheSize,
  getCachedSongCount,
  clearAllCache,
  formatCacheSize,
} from '../services/offlineCache';

const appUpdates = registerPlugin<{checkNow():Promise<void>}>('AppUpdates');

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

  const [advanced,setAdvanced]=useState(false);
  useBackDismiss(advanced,()=>setAdvanced(false));
  const {audioQuality,setAudioQuality}=useSettings();
  const android=Capacitor.getPlatform()==='android';
  const quality=streamQuality(audioQuality);
  const sections:{title:string;preferences:Preference[]}[]=[
    {title:'Playback',preferences:[
      ...(android?[{
        icon:'quality' as const,title:'Streaming quality',subtitle:'Applies from the next track',
        value:quality==='HIGH'?'High':quality==='LOW'?'Low':'Auto',
        choices:[button('Low',()=>setAudioQuality('low'),quality==='LOW'),
          button('Auto',()=>setAudioQuality('auto'),quality==='AUTO'),
          button('High',()=>setAudioQuality('original'),quality==='HIGH')],
      }]:[]),
      {icon:'cache',title:'Offline cache',subtitle:'Keep recently played songs on this phone',
        checked:offlineCacheEnabled,run:()=>setOfflineCacheEnabled(!offlineCacheEnabled)},
      {icon:'clear',title:cachedSongCount+' cached '+(cachedSongCount===1?'track':'tracks'),
        subtitle:formatCacheSize(cacheSize)+' of '+formatCacheSize(cacheLimitBytes),
        fraction:Math.min(1,cacheSize/Math.max(1,cacheLimitBytes)),value:clearingCache?'Clearing…':'Clear',
        run:cacheSize && !clearingCache ? handleClearCache:undefined},
    ]},
    {title:'YouTube Music',preferences:[
      {icon:'music',title:ytSignedIn?'Signed in':'Not signed in',value:Capacitor.isNativePlatform()?
        ytSigningIn?'Connecting…':ytSignedIn?'Sign out':'Sign in':undefined,
        run:Capacitor.isNativePlatform() && !ytSigningIn?(ytSignedIn?handleSignOut:handleSignIn):undefined},
      {icon:'advanced',title:'Advanced sign-in',run:()=>setAdvanced(true)},
    ]},
    {title:'About',preferences:[
      {icon:'update',title:android?'Check for updates':'MuMu',subtitle:'Version 4.0.0',
        run:android?()=>void appUpdates.checkNow().catch(()=>window.alert('Could not check for updates.')):undefined},
      {icon:'delete',title:deleting?'Deleting…':'Delete MuMu account',run:deleting?undefined:deleteAccount},
    ]},
  ];
  return <>
    <NativeBrowse blocked={advanced} page={{key:'settings',title:'Settings',back:()=>nav(-1),sections}}>{()=>(
      <main className="min-h-screen bg-black pt-safe px-4 pb-24 text-white">
        <header className="flex items-center py-3 gap-3"><button aria-label="Back" onClick={()=>nav(-1)}><ArrowLeft/></button>
          <h1 className="font-bold text-[22px]">Settings</h1></header>
        {sections.map(section=><section key={section.title} className="mt-5">
          <h2 className="text-lg font-bold mb-2">{section.title}</h2>
          {section.preferences.map(row=><div key={row.icon} className="bg-zinc-900 rounded-2xl p-3 mb-2">
            <button disabled={!row.run} onClick={row.run} className="flex w-full text-left items-center gap-2">
              <span className="flex-1"><span className={row.icon==='delete'?'text-red-300':'text-sm font-bold'}>{row.title}</span>
              {row.subtitle && <span className="block text-xs text-zinc-400">{row.subtitle}</span>}</span>
              {row.checked!==undefined ? (row.checked?'On':'Off') : row.value || (row.run && <ChevronRight size={16}/>)}
            </button>
            {row.choices?.map(c=><button key={c.label} aria-pressed={c.selected} className="text-xs rounded-full px-4 py-2 mt-2 aria-pressed:bg-zinc-700" onClick={c.run}>{c.label}</button>)}
          </div>)}
        </section>)}
      </main>
    )}</NativeBrowse>
    {advanced && <div className="fixed inset-0 z-[100] flex items-end bg-black/70" onClick={()=>setAdvanced(false)}>
      <section role="dialog" aria-label="Advanced sign-in" onClick={e=>e.stopPropagation()} className="w-full bg-zinc-900 p-5 rounded-t-3xl pb-safe">
        <header className="flex justify-between items-center mb-4"><h2 className="text-lg font-bold">Advanced sign-in</h2>
          <button aria-label="Close" onClick={()=>setAdvanced(false)}><X/></button></header>
        <textarea value={ytCookie} onChange={e=>setYtCookieState(e.target.value)} placeholder="Paste your YouTube Music cookie"
          rows={3} className="bg-black/40 rounded-xl p-3 w-full text-sm" />
        <button onClick={handleSaveCookie} className="w-full bg-white text-black font-bold text-sm rounded-full my-4 py-3">{cookieSaved?'Saved':'Save cookie'}</button>
      </section>
    </div>}
  </>;
};

export default Settings;
