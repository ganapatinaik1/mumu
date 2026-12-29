import type { Listen } from '../components/ListeningHistory';
import type { Song } from '../types/music';
import { extractYTVideoId } from './ytmusicClient';
import { feedSong, type BrowseItem } from './ytBrowse';

const key = (song:Song) => extractYTVideoId(song.audio_url) || song.id;
const day = 86400000;
function seconds(entry:Listen, days:number) {
  return Object.entries(entry.days ?? {}).reduce((sum,[date,n])=>
    Date.now()-Date.parse(date)<days*day ? sum+n : sum,0);
}

export function selectSeeds(local:Listen[], remote:Listen[], history:Song[]) {
  const merged = new Map(remote.map(r=>[r.video_id,r]));
  for (const row of local) {
    const server = merged.get(row.video_id);
    merged.set(row.video_id, !server ? row : {...row, plays:Math.max(row.plays,server.plays),
      last_play: Date.parse(row.last_play)>Date.parse(server.last_play) ? row.last_play : server.last_play});
  }
  const rows = [...merged.values()];
  const recent = rows.slice().sort((a,b)=>Date.parse(b.last_play)-Date.parse(a.last_play));
  const weekly = rows.slice().sort((a,b)=>seconds(b,7)-seconds(a,7));
  const longTerm = rows.slice().sort((a,b)=>seconds(b,90)+b.plays*20-seconds(a,90)-a.plays*20);
  const choices = new Map<string,string>();
  const artists = new Set<string>();
  for (const entry of [recent[0],weekly[0],longTerm[0],...recent.slice(1,5),...weekly.slice(1,5),...longTerm.slice(1,10)]) {
    if (!entry || choices.size>=4 || artists.has(entry.artist.toLowerCase())) continue;
    artists.add(entry.artist.toLowerCase());
    choices.set(entry.video_id,entry.artist);
  }
  for (const song of history) {
    if (choices.size>=4) break;
    const id = extractYTVideoId(song.audio_url);
    if (id && !choices.has(id)) choices.set(id,song.artist?.name || '');
  }
  return [...choices.keys()];
}

export function quickPicks(groups:BrowseItem[][], feed:Song[], recent:Song[], weights:Map<string,number>) {
  const candidates = new Map<string,{song:Song;score:number}>();
  const played = new Set(recent.slice(0,10).map(key));
  function add(song:Song,points:number) {
    const id = key(song);
    const old = candidates.get(id);
    if (old) old.score += points;
    else candidates.set(id,{song,score:points + Math.min(2,weights.get(song.artist?.name.toLowerCase() || '') || 0)
      - (played.has(id) ? 5 : 0)});
  }
  groups.forEach(items=>items.forEach((item,i)=>add(feedSong(item),4+1/(1+i))));
  feed.forEach((song,i)=>add(song,1/(1+i)));
  recent.forEach(song=>add(song,0));
  const counts = new Map<string,number>();
  const picks: Song[] = [];
  for (const {song} of [...candidates.values()].sort((a,b)=>b.score-a.score)) {
    const artist = song.artist?.name.toLowerCase() || song.id;
    const n = counts.get(artist) || 0;
    if (n>=2) continue;
    counts.set(artist,n+1);
    picks.push(song);
    if (picks.length===6) break;
  }
  return picks;
}

export function rediscover(rows:Listen[]) {
  return rows.flatMap(row => {
    const recent = seconds(row,30);
    const older = seconds(row,90)-recent;
    return row.song && older>=60 && older>5*recent ? [row.song] : [];
  });
}
