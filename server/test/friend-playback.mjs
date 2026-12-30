import assert from 'node:assert/strict';
import {transition} from '../dist/room.js';

const room={host_id:'host',guest_id:'guest',sync_state:null};
const song={id:'test',title:'Fixture',audio_url:'ytmusic://test_123-45'};
const cmd={commandId:'test-sync-01',type:'init',baseRevision:0,song,queue:[song],index:0,currentTime:5,isPlaying:true};
const first=transition(room,'host',cmd,1000);
assert.equal(first.status,200);
assert.equal(first.state.revision,1);
assert.equal(transition(room,'guest',cmd,1001).status,409);
assert.equal(transition(room,'guest',{...cmd,type:'track'},1002).status,200);
for(const audio_url of ['ytmusic://short','https://example.org/test','ytmusic://test_123-45?x']){
  assert.equal(transition(room,'host',{...cmd,queue:[{...song,audio_url}]},1003).status,400);
}
room.sync_state=first.state;
assert.equal(transition(room,'host',cmd,1100).state.revision,1);
const pause=transition(room,'guest',{...cmd,type:'control',baseRevision:1,isPlaying:false},1200);
assert.equal(pause.state.isPlaying,false);
assert.equal(pause.state.senderId,'guest');
assert.equal(pause.state.revision,2);
