// Run after tsc. Real localhost WebSockets, synthetic accounts, no database or audio.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {randomUUID} from 'node:crypto';
import {once} from 'node:events';
import jwt from 'jsonwebtoken';
import WebSocket from 'ws';
import {pool} from '../dist/db.js';
import {attachFriendLive} from '../dist/friendLive.js';
process.env.JWT_SECRET=randomUUID();
const session=randomUUID();
const pair={host_id:'a',guest_id:'b',sync_state:null};
let active=true;
pool.query=async(sql,args)=>{
  if(sql.startsWith('SELECT'))return {rows:active&&args[0]===session&&['a','b'].includes(args[1])?[structuredClone(pair)]:[]};
  assert.match(sql,/^UPDATE public.sync_sessions/);
  if(!active||args[2]?.revision!==pair.sync_state?.revision)return {rowCount:0};
  pair.sync_state=structuredClone(args[0]);return {rowCount:1};
};
const server=createServer();
attachFriendLive(server);
server.listen(0,'127.0.0.1');
await once(server,'listening');
const connect=id=>new WebSocket('ws://127.0.0.1:'+server.address().port+'/api/sync/sessions/'+session+'/live',{
  headers:{Authorization:'Bearer '+jwt.sign({id},process.env.JWT_SECRET,{expiresIn:60})}});
let seq=0;
function call(ws,op,fields={}){
  const id=++seq;
  return new Promise((resolve,reject)=>{
    const timer=setTimeout(()=>reject(new Error('Timeout '+op)),2000);
    function receive(raw){
      const data=JSON.parse(raw);
      if(data.id!==id)return;
      clearTimeout(timer);ws.off('message',receive);resolve(data);
    }
    ws.on('message',receive);ws.send(JSON.stringify({id,op,...fields}));
  });
}
const a=connect('a'),b=connect('b'),other=connect('other');
try{
  const [, , [err]]=await Promise.all([once(a,'open'),once(b,'open'),once(other,'error')]);
  assert.match(err.message,/403/);
  const song={id:'track',title:'Test',audio_url:'ytmusic://test_123-45'};
  const command={type:'track',commandId:randomUUID(),song,queue:[song],index:0,currentTime:0,isPlaying:true,baseRevision:0};
  const pushed=once(a,'message');
  const init=await call(b,'command',{command});
  assert.equal(JSON.parse((await pushed)[0]).sync_state.song.id,'track');
  assert.equal(init.sync_state.isPlaying,false);
  await call(a,'ready',{revision:1,track:'track'});
  await call(b,'ready',{revision:1,track:'wrong'});
  assert.equal(pair.sync_state.isPlaying,false);
  await call(b,'ready',{revision:1,track:'track'});
  assert.equal(pair.sync_state.isPlaying,true);
  assert.ok(pair.sync_state.timestamp>Date.now());
  const edit={...command,commandId:randomUUID(),type:'control',baseRevision:2,isPlaying:false};
  assert.equal((await call(a,'command',{command:edit})).revision,3);
  assert.equal((await call(a,'command',{command:edit})).revision,3);
  assert.equal((await call(b,'command',{command:{...edit,commandId:randomUUID()}})).code,409);
  assert.equal((await call(b,'command',{command:{...edit,type:'seek',currentTime:35,baseRevision:3,commandId:randomUUID()}})).revision,4);
  assert.equal((await call(a,'read')).sync_state.currentTime,35);
  const playing={...edit,commandId:randomUUID(),baseRevision:4,isPlaying:true};
  assert.equal((await call(a,'command',{command:playing})).revision,5);
  await call(b,'stall',{revision:5,track:'track'});
  assert.equal(pair.sync_state.isPlaying,false);
  assert.ok(pair.sync_state.prepareUntil);
  await call(b,'ready',{revision:6,track:'track'});
  await call(a,'ready',{revision:6,track:'track'});
  assert.equal(pair.sync_state.revision,7);
  assert.equal(pair.sync_state.isPlaying,true);
  const stale={...edit,baseRevision:7,commandId:randomUUID(),song:{...song,id:'old'}};
  assert.equal((await call(b,'command',{command:stale})).code,409);
  active=false;
  const closed=once(a,'close');
  a.send(JSON.stringify({op:'read',id:100}));
  assert.equal((await closed)[0],4003);
  console.log('Two-way playback, timing, privacy and stale writes passed');
}finally{a.terminate();b.terminate();server.close()}
