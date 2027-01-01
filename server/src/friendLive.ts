import type { Server } from 'node:http';
import jwt from 'jsonwebtoken';
import { WebSocket, WebSocketServer } from 'ws';
import { pool } from './db.js';
import { transition } from './room.js';

type Peer = { socket: WebSocket; session: string; account: string; expires: number; ready: number };
const peers = new Set<Peer>();
const connected = (id: string) => [...peers].filter(p =>
  p.session === id && p.socket.readyState === WebSocket.OPEN && p.expires > Date.now());

function send(p: Peer, body: object) {
  if (p.socket.bufferedAmount > 512 * 1024) return p.socket.terminate();
  if (p.socket.readyState === WebSocket.OPEN) p.socket.send(JSON.stringify({...body,serverTime:Date.now()}));
}

export function publishFriendState(id: string, state: any) {
  for (const peer of connected(id)) send(peer,{sync_state:state});
}

async function read(id: string, account: string) {
  const {rows} = await pool.query(
    `SELECT host_id,guest_id,sync_state FROM public.sync_sessions
     WHERE id=$1 AND status='active' AND $2 IN (host_id,guest_id)`, [id,account]);
  return rows[0];
}

// Share the same compare-and-swap boundary with HTTP clients. A delayed
// readiness acknowledgement cannot start an older song after a skip.
async function commit(id: string, previous: any, state: any) {
  const result = await pool.query(
    `UPDATE public.sync_sessions SET sync_state=$1 WHERE id=$2 AND status='active'
      AND sync_state IS NOT DISTINCT FROM $3::jsonb AND host_id=$4 AND guest_id=$5`,
    [state,id,previous.sync_state,previous.host_id,previous.guest_id]);
  if (!result.rowCount) return false;
  publishFriendState(id,state);
  return true;
}

async function release(id: string, account: string, revision: number) {
  const pair = await read(id,account);
  const s = pair?.sync_state;
  if (!s?.prepareUntil || s.revision !== revision) return;
  const ready = new Set(connected(id).filter(p=>p.ready===revision).map(p=>p.account));
  if (Date.now()<s.prepareUntil && !(ready.has(pair.host_id) && ready.has(pair.guest_id))) return;
  const next = {...s,revision:revision+1,isPlaying:true,timestamp:Date.now()+450,scheduled:true};
  delete next.prepareUntil;
  await commit(id,pair,next);
}

async function message(p: Peer, text: string) {
  const received = Date.now();
  const frame = JSON.parse(text);
  const {id,op} = frame;
  if (!Number.isSafeInteger(id) || id<1) return p.socket.close(1008);
  const reply = (code:number, fields:object={})=>send(p,{id,code,received,...fields});
  const pair = await read(p.session,p.account);
  if (!pair || p.expires<=Date.now()) return p.socket.close(4003,'Inactive session');
  const state = pair.sync_state;
  if (op==='read') {
    if (state?.prepareUntil && state.prepareUntil<=Date.now()) {
      await release(p.session,p.account,state.revision);
      return reply(409);
    }
    return reply(200,{status:'active',host_id:pair.host_id,
      sync_state: state?.revision===frame.since ? undefined : state});
  }
  if (op==='ready') {
    if (state?.prepareUntil && frame.revision===state.revision && frame.track===state.song.id) {
      p.ready=state.revision;
      await release(p.session,p.account,state.revision);
    }
    return reply(200);
  }
  if (op==='stall') {
    if (state?.isPlaying && state.revision===frame.revision && frame.track===state.song.id &&
        connected(p.session).some(other=>other.account!==p.account)) {
      const time=Date.now();
      const paused={...state,revision:state.revision+1,isPlaying:false,scheduled:false,
        currentTime:state.currentTime+Math.max(0,time-state.timestamp)/1000,
        timestamp:time,prepareUntil:time+3000};
      if(await commit(p.session,pair,paused)){
        setTimeout(()=>void release(p.session,p.account,paused.revision).catch(()=>{}),3050).unref();
      }
    }
    return reply(200);
  }
  const input=frame.command;
  if (op!=='command' || !input?.commandId ||
      !['track','init','seek','queue','control','heartbeat'].includes(input.type)) return reply(400);
  // A control captured before a skip must never reinstall the previous queue.
  if (state && input.type!=='track' && input.song?.id!==state.song?.id) return reply(409);
  if (input.type==='heartbeat' && (state?.senderId!==p.account || state?.prepareUntil)) return reply(409);
  // Keep queue edits separate from transport actions, even during simultaneous edits.
  if (state && ['seek','control','heartbeat'].includes(input.type)) {
    input.queue=state.queue;
    input.index=state.index;
    input.song=state.song;
  }
  const result=transition(pair,p.account,input,Date.now());
  if (result.status!==200) return reply(result.status);
  const next=result.state;
  if (result.write) {
    if (connected(p.session).some(other=>other.account!==p.account) &&
        ((input.type==='track' && input.isPlaying) || (state?.prepareUntil && input.type==='queue'))) {
      next.isPlaying=false;
      next.prepareUntil=Date.now()+8000;
    }
    if (!await commit(p.session,pair,next)) return reply(409);
    if (next.prepareUntil) {
      setTimeout(()=>void release(p.session,p.account,next.revision).catch(()=>{}),8050).unref();
    }
  }
  reply(200,{revision:next.revision,sync_state:next});
}

export function attachFriendLive(server: Server) {
  const sockets=new WebSocketServer({noServer:true,maxPayload:160*1024,perMessageDeflate:false});
  server.on('upgrade',async (req,socket,head)=>{
    socket.on('error',()=>socket.destroy());
    const deny=()=>socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
    try {
      const session=/^\/api\/sync\/sessions\/([a-f0-9-]{36})\/live$/i.exec(req.url??'')?.[1];
      const bearer=req.headers.authorization;
      if (!session || !bearer?.startsWith('Bearer ') || !process.env.JWT_SECRET) return deny();
      const claims=jwt.verify(bearer.slice(7),process.env.JWT_SECRET,{algorithms:['HS256']});
      if (typeof claims==='string' || typeof claims.id!=='string' || !claims.exp ||
          !await read(session,claims.id)) return deny();
      sockets.handleUpgrade(req,socket,head,ws=>{
        const peer:Peer={socket:ws,session,account:claims.id,expires:claims.exp!*1000,ready:0};
        peers.add(peer);
        let work=Promise.resolve(), queued=0, last=Date.now();
        const watchdog=setInterval(()=>{
          if (Date.now()-last>30000 || Date.now()>=peer.expires) ws.terminate();
        },10000);
        ws.on('close',()=>{clearInterval(watchdog);peers.delete(peer)});
        ws.on('error',()=>ws.terminate());
        ws.on('message',(raw,binary)=>{
          last=Date.now();
          if (binary || ++queued>12) return ws.close(1008);
          work=work.then(async()=>{
            if (ws.readyState===WebSocket.OPEN) await message(peer,raw.toString());
          }).catch(()=>ws.close(1011)).finally(()=>{queued--});
        });
      });
    } catch { deny(); }
  });
}
