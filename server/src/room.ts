// Only the authenticated member and server clock establish identity and order.
type Room = { host_id: string; guest_id: string; sync_state: any };
export function transition(room: Room, actor: string, input: any, now: number) {
  const prev = room.sync_state;
  const revision = prev?.revision ?? 0;
  const modern = input?.commandId !== undefined;
  const key = actor + '/' + input?.commandId;
  const history: string[] = Array.isArray(prev?.recentCommands) ? prev.recentCommands : [];
  if (modern && history.includes(key)) return { status: 200, state: prev };
  if (modern && (!/^[a-zA-Z0-9-]{8,64}$/.test(input.commandId) ||
      !Number.isSafeInteger(input.baseRevision))) return { status: 400 };
  if (modern && input.baseRevision !== revision) return { status: 409 };
  if (input?.type === 'handoff') {
    if (!modern || actor !== room.host_id || !prev) return { status: 403 };
    return { status: 200, swap: true, write: true, state: {
      ...prev, revision: revision + 1, recentCommands: [...history.slice(-15), key]
    }};
  }
  if (input?.type === 'init' && (prev || actor !== room.host_id)) return { status: 409 };
  if (!modern && (revision && prev.modern || input?.type === 'resync-request')) {
    return { status: 409 };
  }
  const queue = input?.queue ?? prev?.queue ?? [input?.song];
  if (!(prev || actor === room.host_id || (modern && actor === room.guest_id && input.type === 'track')) || !Array.isArray(queue) || !queue.length || queue.length > 100 ||
      !queue.every(s => typeof s?.id === 'string' && typeof s.title === 'string'
        && typeof s.audio_url === 'string' && (/^ytmusic:\/\/[\w-]{11}$/.test(s.audio_url) || /^https:\/\/(?:mumu\.undo\.it\/(?:storage\/.+|api\/ytmusic\/stream\/[\w-]{11})|(?:music\.|www\.)?youtube\.com\/watch\?v=[\w-]{11}|youtu\.be\/[\w-]{11})$/.test(s.audio_url))
        && (!s.compressed_audio_url || /^https:\/\/mumu\.undo\.it\/storage\//.test(s.compressed_audio_url))) ||
      typeof input?.isPlaying !== 'boolean' || !Number.isFinite(input.currentTime) ||
      input.currentTime < 0 || input.currentTime > 86400) return { status: 400 };
  const index = input.index ?? queue.findIndex(s => s.id === input.song?.id);
  if (!Number.isInteger(index) || !queue[index] || queue[index].id !== input.song?.id) return { status: 400 };
  const state = {
    revision: revision + 1, timestamp: now, senderId: actor, modern,
    recentCommands: modern ? [...history.slice(-15), key] : [],
    type: 'snapshot', song: queue[index], queue, index,
    isPlaying: input.isPlaying, currentTime: input.currentTime,
  };
  if (Buffer.byteLength(JSON.stringify(state)) > 131072) return { status: 413 };
  return { status: 200, write: true, state };
}
