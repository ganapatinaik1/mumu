import {button,track,type Section,type Entry} from './NativeBrowse';
import {feedSong,type BrowseItem,type Shelf} from '../../services/ytBrowse';
import type {Song} from '../../types/music';

export function collectionEntry(item:BrowseItem,open:(item:BrowseItem)=>void):Entry {
  return {id:item.id,title:item.title,artist:item.type==='artist',art:item.thumbnail,run:()=>open(item),
    subtitle:[item.author || item.artists?.map(a=>a.name).join(', ') || item.subtitle || item.type,
      item.year].filter(Boolean).join(' · ')};
}

export function shelves(source:Shelf[],open:(item:BrowseItem)=>void,play?:(song:Song,songs:Song[])=>void):Section[] {
  const sections:Section[]=[];
  for(const shelf of source) {
    const items=shelf.items.filter(i=>i.id && (play || i.type!=='link'));
    const songs=items.filter(i=>i.type==='song').map(feedSong);
    const cards=items.filter(i=>i.type!=='song');
    const header={title:shelf.title || 'Explore',action:play && shelf.more ? button('More',()=>open(shelf.more!)):undefined};
    const rail=play && songs.length>0;
    if(rail) sections.push({...header,type:'rail',items:songs.map(s=>track(s,()=>play(s,songs)))});
    if(cards.length) sections.push({...(rail?{}:header),type:'cards',items:cards.map(i=>collectionEntry(i,open))});
  }
  return sections;
}
