import { useSyncExternalStore } from 'react';

const change = 'mumu:lyrics-provider-change';

function subscribe(refresh:()=>void) {
  window.addEventListener(change,refresh);
  window.addEventListener('storage',refresh);
  return ()=>{
    window.removeEventListener(change,refresh);
    window.removeEventListener('storage',refresh);
  };
}

export function useLyricsProvider(userId?:string) {
  const key = 'mumu:lyrics-provider:'+userId;
  const provider = useSyncExternalStore(subscribe,()=>{
    try { return userId && localStorage.getItem(key) || 'off'; }
    catch { return 'off'; }
  });
  function selectProvider(value:string) {
    if (!userId) return;
    try {
      localStorage.setItem(key,value);
      window.dispatchEvent(new Event(change));
    } catch { window.alert('Could not save your lyrics preference.'); }
  }
  return {provider,selectProvider};
}
