import { useEffect, useState, type ComponentProps, type ReactNode } from 'react';
import { Music2 } from 'lucide-react';

// Remember successful fallback choices across navigation, without retaining bitmaps.
const alternatives = new Map<string, string>();

type Props = Omit<ComponentProps<'img'>, 'src'|'onError'> & {
  src?: string | null;
  alternate?: string | null;
  videoId?: string | null;
  fallback?: ReactNode;
};

export function CoverImage({src,alternate,videoId,...props}:Props) {
  const id = videoId || src?.match(/ytimg\.com\/vi(?:_webp)?\/([\w-]{11})\//)?.[1];
  const thumbnail = id && /^[\w-]{11}$/.test(id) ? 'https://i.ytimg.com/vi/'+id+'/hqdefault.jpg' : null;
  const choices = [...new Set([src,alternate,thumbnail].filter((url):url is string=>!!url))];
  const identity = JSON.stringify(choices);
  return <ImageAttempt key={identity} identity={identity} choices={choices} {...props}/>;
}

function ImageAttempt({identity,choices,fallback=<Music2 className="size-5 opacity-70"/>,...props}:
  Props & {identity:string;choices:string[]}) {
  const [urls] = useState(()=>{
    const last = alternatives.get(identity);
    return last ? [last,...choices.filter(url=>url!==last)] : choices;
  });
  const [index,setIndex] = useState(0);
  // A momentary disconnect should not leave a broken tile for the entire session.
  const [retried,setRetried] = useState(false);
  const url = urls[index];
  useEffect(()=>{
    if (url || !urls.length || retried) return;
    const retry = () => { setRetried(true); setIndex(0); };
    const timer = navigator.onLine ? window.setTimeout(retry,1800) : undefined;
    window.addEventListener('online',retry);
    return () => { window.clearTimeout(timer); window.removeEventListener('online',retry); };
  },[url,urls,retried]);
  if (!url) return <>{fallback}</>;
  return <img {...props} key={url} src={url} onError={()=>setIndex(index+1)} onLoad={()=>{
    if (url===choices[0]) alternatives.delete(identity);
    else {
      alternatives.set(identity,url);
      if (alternatives.size>256) alternatives.delete(alternatives.keys().next().value!);
    }
  }}/>;
}
