import type { Song } from '../types/music';
import type { YTMusicResult } from './songs';

export type SearchTrack = Song | YTMusicResult;

function normalize(value:string) {
  return value.normalize('NFKC').toLowerCase().replace(/[’‘]/g,"'").replace(/\s+/gu,' ').trim();
}

function recordingKey(item:SearchTrack) {
  const title=normalize(item.title).replace(/\s*[(\[](?:official (?:audio|video|music video)|lyrics?|lyric video)[)\]]$/u,'').trim();
  const artist=normalize(('audio_url' in item ? item.artist?.name : item.artist) || '').replace(/ - topic$/u,'');
  if(!title || !artist || artist==='unknown artist' || artist==='[object object]') return '';
  return JSON.stringify([title,artist]);
}

// Keep provider ranking. An existing song brings its playlist/favorite ID with it.
// Different uploads can have different video IDs for the same recording.
export function mergeSearchTracks(saved:Song[],fresh:YTMusicResult[],videoId:(url:string)=>string|null):SearchTrack[] {
  const byId=new Map<string,number>();
  const byRecording=new Map<string,number[]>();
  const rows:SearchTrack[]=[];
  for(const item of [...fresh,...saved]) {
    const stored='audio_url' in item;
    const id=stored ? videoId(item.audio_url)||item.id : item.id;
    const key=recordingKey(item);
    const candidates=byRecording.get(key)??[];
    const index=byId.get(id) ?? candidates.find(i=>{
      const a=Number(rows[i].duration), b=Number(item.duration);
      // Older server records may have no duration. Keep distinct edits and mixes.
      return a>0 && b>0 ? Math.abs(a-b)<=2 : stored!==('audio_url' in rows[i]);
    });
    if(index===undefined) {
      byId.set(id,rows.length);
      if(key) { candidates.push(rows.length); byRecording.set(key,candidates); }
      rows.push(item);
    } else {
      byId.set(id,index);
      const previous=rows[index];
      if(stored && !('audio_url' in previous)) {
        rows[index]={...item,cover_image_url:item.cover_image_url || previous.thumbnail,
          duration:item.duration || previous.duration};
      }
    }
  }
  return rows;
}
