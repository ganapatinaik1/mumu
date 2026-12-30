import { useState } from 'react';

const limit = 15;
export const searchHistoryKey = (id:string) => 'mumu:search-history:'+id;

function read(key:string):string[] {
  try {
    const entries:unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(entries) ? entries.filter(item=>typeof item==='string' && item.trim()).slice(0,limit) : [];
  } catch { return []; }
}

// The Search page is keyed by account, so switching profiles resets in-memory data too.
export function useSearchHistory(userId:string) {
  const key = searchHistoryKey(userId);
  const [recent,setRecent] = useState(()=>read(key));
  const [storageError,setStorageError] = useState(false);
  function save(next:string[]) {
    try {
      if (next.length) localStorage.setItem(key,JSON.stringify(next));
      else localStorage.removeItem(key);
      setStorageError(false);
    } catch { setStorageError(true); }
    setRecent(next);
  }
  function remember(value:string) {
    const term = value.trim().replace(/\s+/g,' ');
    if (!term) return;
    save([term,...recent.filter(item=>item.toLowerCase()!==term.toLowerCase())].slice(0,limit));
  }
  return {recent,remember,storageError,remove:(term:string)=>save(recent.filter(item=>item!==term)),clear:()=>save([])};
}
