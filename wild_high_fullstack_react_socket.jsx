/*
Wild High — Multiplayer card game (up to 5 players)
Single repository layout shown below. Copy files into a project folder.

How to run (quick):
1) In project root run: npm install
2) Start server and client concurrently (we provide npm scripts): npm run dev

What you get:
- server/: Node + Express + Socket.io server (port 4000)
- client/: Vite + React frontend (port 5173)

Notes:
- This is a functional prototype. No authentication. Room codes are simple.
- Modifiers are random per round. Host can start the match. Players see results at round end.

FILES:
*/

/* ---------- package.json (project root) ---------- */
// package.json
{
  "name": "wild-high-game",
  "version": "1.0.0",
  "private": true,
  "scripts": {
    "install:all": "(cd server && npm install) && (cd client && npm install)",
    "dev": "concurrently \"cd server && npm run dev\" \"cd client && npm run dev\"",
    "start": "node server/index.js"
  },
  "devDependencies": {
    "concurrently": "^8.2.0"
  }
}

/* ---------- server/package.json ---------- */
// server/package.json
{
  "name": "wild-high-server",
  "version": "1.0.0",
  "main": "index.js",
  "scripts": {
    "dev": "nodemon index.js",
    "start": "node index.js"
  },
  "dependencies": {
    "cors": "^2.8.5",
    "express": "^4.18.2",
    "http": "^0.0.1-security",
    "socket.io": "^4.7.2",
    "short-uuid": "^4.2.0"
  },
  "devDependencies": {
    "nodemon": "^2.0.22"
  }
}

/* ---------- server/index.js ---------- */
// server/index.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const ShortUniqueId = require('short-uuid');

const uid = ShortUniqueId();

const app = express();
app.use(cors());
const server = http.createServer(app);
const io = new Server(server, {
  cors: {
    origin: '*',
  }
});

const PORT = process.env.PORT || 4000;

// In-memory rooms store (prototype)
const rooms = {}; // { roomId: { players: [{id,name,score}], state, hostId, roundIndex, rounds, deck } }

function makeDeck(includeJokers = true) {
  const suits = ['♠','♥','♦','♣'];
  const ranks = [2,3,4,5,6,7,8,9,10,11,12,13,14]; // 11=J,12=Q,13=K,14=A
  const deck = [];
  for (const s of suits) {
    for (const r of ranks) deck.push({suit: s, rank: r, code: `${r}${s}`} );
  }
  if (includeJokers) {
    deck.push({suit: 'JOK', rank: 0, code: 'JK1'});
    deck.push({suit: 'JOK', rank: 0, code: 'JK2'});
  }
  return shuffle(deck);
}

function shuffle(array) {
  for (let i=array.length-1;i>0;i--) {
    const j=Math.floor(Math.random()*(i+1));
    [array[i],array[j]]=[array[j],array[i]];
  }
  return array;
}

function draw(deck, n=1){
  return deck.splice(0,n);
}

function nextModifier() {
  const mods = [
    {id:'jokers_enabled', name:'Jokers Enabled', fn: (hand)=>hand},
    {id:'jokers_disabled', name:'Jokers Disabled', fn: (hand)=>hand},
    {id:'diamonds_disabled', name:'Diamonds Disabled', fn: (hand)=>hand},
    {id:'sum_mode', name:'Sum Mode', fn: (hand)=>hand},
    {id:'reverse_power', name:'Reverse Power (lowest wins)', fn: (hand)=>hand},
    {id:'high_stakes', name:'High Stakes (double points)', fn: (hand)=>hand}
  ];
  return mods[Math.floor(Math.random()*mods.length)];
}

function evaluateHand(hand, modifier) {
  // hand: [{suit, rank, code}, {suit, rank, code}]
  // handle jokers: rank=0 indicates joker
  // returns {type:'double_joker'|'pair'|'high','value':number}

  // clone ranks
  const r1 = hand[0].rank;
  const r2 = hand[1].rank;
  const isJ1 = hand[0].suit==='JOK';
  const isJ2 = hand[1].suit==='JOK';

  // Apply modifiers affecting ranks/validity
  // For prototype, only implement key behaviors:
  if (modifier && modifier.id === 'jokers_disabled') {
    // treat jokers as rank = 0 (lowest)
  }

  // Double joker
  if (isJ1 && isJ2) return {type:'double_joker', value:9999};

  // One joker -> becomes same as other card -> pair
  if (isJ1 && !isJ2) return {type:'pair', value: r2, pairRank: r2};
  if (!isJ1 && isJ2) return {type:'pair', value: r1, pairRank: r1};

  // Pair
  if (r1 === r2) return {type:'pair', value: r1, pairRank: r1};

  // Diamonds disabled modifier: if one card is diamond, ignore it
  if (modifier && modifier.id === 'diamonds_disabled') {
    const ranks = hand.filter(h=>h.suit!=='♦').map(h=>h.rank);
    if (ranks.length===0) return {type:'high', value:0};
    const maxRank = Math.max(...ranks);
    return {type:'high', value:maxRank};
  }

  // Sum mode
  if (modifier && modifier.id === 'sum_mode') {
    return {type:'sum', value: r1 + r2};
  }

  // Normal high-card: highest rank
  const maxRank = Math.max(r1,r2);
  return {type:'high', value: maxRank};
}

io.on('connection', socket => {
  console.log('socket', socket.id, 'connected');

  socket.on('createRoom', ({name, maxPlayers=5}, cb) => {
    const roomId = uid.generate().slice(0,5).toUpperCase();
    rooms[roomId] = {
      id: roomId,
      hostId: socket.id,
      players: [],
      maxPlayers,
      state: 'lobby',
      roundIndex: 0,
      totalRounds: 5,
      modifier: null,
      deck: makeDeck(true)
    };
    socket.join(roomId);
    rooms[roomId].players.push({id: socket.id, name: name || 'Player', score:0, hand:[]});
    io.to(roomId).emit('roomUpdate', rooms[roomId]);
    cb({ok:true, roomId});
  });

  socket.on('joinRoom', ({roomId, name}, cb) => {
    const room = rooms[roomId];
    if (!room) return cb({ok:false, error:'Room not found'});
    if (room.players.length >= room.maxPlayers) return cb({ok:false, error:'Room full'});
    socket.join(roomId);
    room.players.push({id: socket.id, name: name||'Player', score:0, hand:[]});
    io.to(roomId).emit('roomUpdate', room);
    cb({ok:true});
  });

  socket.on('startGame', ({roomId, totalRounds}, cb) => {
    const room = rooms[roomId];
    if (!room) return cb && cb({ok:false, error:'Room not found'});
    if (socket.id !== room.hostId) return cb && cb({ok:false, error:'Not host'});
    room.state = 'playing';
    room.roundIndex = 0;
    room.totalRounds = totalRounds || 5;
    room.deck = makeDeck(true);
    io.to(roomId).emit('gameStarted', room);
    startRound(roomId);
    cb && cb({ok:true});
  });

  socket.on('leaveRoom', ({roomId}, cb) => {
    const room = rooms[roomId];
    if (!room) return cb && cb({ok:false});
    room.players = room.players.filter(p=>p.id!==socket.id);
    socket.leave(roomId);
    if (room.players.length===0) delete rooms[roomId];
    else io.to(roomId).emit('roomUpdate', room);
    cb && cb({ok:true});
  });

  socket.on('disconnect', () => {
    // remove from rooms
    for (const roomId in rooms) {
      const room = rooms[roomId];
      const idx = room.players.findIndex(p=>p.id===socket.id);
      if (idx!==-1) {
        room.players.splice(idx,1);
        io.to(roomId).emit('roomUpdate', room);
      }
      if (room.players.length===0) delete rooms[roomId];
    }
  });

  function startRound(roomId) {
    const room = rooms[roomId];
    if (!room) return;
    // pick modifier
    const mod = nextModifier();
    room.modifier = mod;
    room.roundIndex += 1;
    // Ensure deck is large enough
    if (room.deck.length < room.players.length*2 + 10) room.deck = room.deck.concat(makeDeck(true));
    // deal
    room.players.forEach(p=>p.hand=[]);
    room.players.forEach(p => {
      const cards = draw(room.deck,2);
      p.hand = cards;
    });
    io.to(roomId).emit('roundStarted', {modifier: room.modifier, roundIndex: room.roundIndex, totalRounds: room.totalRounds, players: room.players.map(pl=>({id:pl.id,name:pl.name}))});
    // wait a bit then resolve (in real game you'd wait for players to confirm)
    setTimeout(()=>resolveRound(roomId), 6000); // 6s per round for prototype
  }

  function resolveRound(roomId) {
    const room = rooms[roomId];
    if (!room) return;
    const evals = room.players.map(p=>({id:p.id, name:p.name, hand:p.hand, result: evaluateHand(p.hand, room.modifier)}));
    // Determine winner by comparing result types and values
    // Ranking: double_joker > pair > sum > high
    const rankValue = {'double_joker':4,'pair':3,'sum':2,'high':1};
    // handle reverse_power
    const reverse = room.modifier && room.modifier.id === 'reverse_power';

    // compute sort key
    evals.forEach(e => {
      e.sortKey = rankValue[e.result.type] * 10000 + e.result.value;
      if (reverse) e.sortKey = -e.sortKey;
    });

    evals.sort((a,b)=>b.sortKey - a.sortKey);
    // check top tie
    const top = evals[0];
    const ties = evals.filter(e=>e.sortKey === top.sortKey);
    let winners = [];
    if (ties.length>1) winners = ties;
    else winners = [top];

    // award points
    const points = (room.modifier && room.modifier.id === 'high_stakes') ? 4 : 2;
    if (winners.length===1) {
      const winner = room.players.find(p=>p.id===winners[0].id);
      if (winner) winner.score += points;
    } else {
      // draw - each gets 1
      winners.forEach(w => {
        const p = room.players.find(pp=>pp.id===w.id);
        if (p) p.score += 1;
      });
    }

    io.to(roomId).emit('roundResolved', {evals, winners: winners.map(w=>({id:w.id,name:w.name})), players: room.players});

    if (room.roundIndex >= room.totalRounds) {
      room.state = 'finished';
      io.to(roomId).emit('gameOver', {players: room.players});
    } else {
      // start next after a short delay
      setTimeout(()=>startRound(roomId), 4000);
    }
  }

});

server.listen(PORT, ()=>console.log('Server listening on', PORT));

/* ---------- client/package.json ---------- */
// client/package.json
{
  "name":"wild-high-client",
  "version":"1.0.0",
  "private":true,
  "scripts":{
    "dev":"vite",
    "build":"vite build",
    "preview":"vite preview"
  },
  "dependencies":{
    "react":"^18.2.0",
    "react-dom":"^18.2.0",
    "socket.io-client":"^4.7.2"
  },
  "devDependencies":{
    "@vitejs/plugin-react":"^4.0.0",
    "vite":"^5.0.0"
  }
}

/* ---------- client/index.html ---------- */
// client/index.html
<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Wild High</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.jsx"></script>
  </body>
</html>

/* ---------- client/src/main.jsx ---------- */
import React from 'react'
import { createRoot } from 'react-dom/client'
import App from './App'
import './styles.css'

createRoot(document.getElementById('root')).render(<App />)

/* ---------- client/src/styles.css ---------- */
body { font-family: Arial, Helvetica, sans-serif; margin:0; padding:0; background:#0f172a; color:#e6eef8 }
.container { max-width:960px; margin:20px auto; padding:20px; background:rgba(255,255,255,0.03); border-radius:8px }
.header { display:flex; justify-content:space-between; align-items:center }
.room { display:flex; gap:8px; align-items:center }
.players { display:flex; gap:8px; margin-top:12px }
.player { padding:8px 12px; background:rgba(255,255,255,0.02); border-radius:6px }
.card { display:inline-block; padding:6px 10px; border-radius:6px; background:#fff; color:#000; font-weight:bold }
.btn { background:#2563eb; color:white; padding:8px 12px; border-radius:6px; cursor:pointer }
.small { font-size:13px }

/* ---------- client/src/App.jsx ---------- */
import React, {useEffect, useState, useRef} from 'react'
import { io } from 'socket.io-client'

const SERVER = import.meta.env.VITE_SERVER_URL || 'http://localhost:4000'

export default function App(){
  const [socket, setSocket] = useState(null)
  const [name, setName] = useState('Player')
  const [roomId, setRoomId] = useState('')
  const [room, setRoom] = useState(null)
  const [log, setLog] = useState([])
  const [status, setStatus] = useState('disconnected')

  useEffect(()=>{
    const s = io(SERVER)
    setSocket(s)
    setStatus('connected')
    s.on('roomUpdate', r=>{ setRoom(r); addLog('roomUpdate') })
    s.on('gameStarted', r=>{ setRoom(r); addLog('Game started'); })
    s.on('roundStarted', data=>{ addLog(`Round ${data.roundIndex} started — Modifier: ${data.modifier.name}`); setRoom(prev=>({...prev, modifier:data.modifier})); })
    s.on('roundResolved', data=>{ addLog('Round resolved'); setRoom(prev=>({...prev, players:data.players})); setRoundResult(data); })
    s.on('gameOver', data=>{ addLog('Game over'); setRoom(prev=>({...prev, state:'finished'})); setGameOver(data.players); })
    return ()=> s.disconnect()
  },[])

  function addLog(t){ setLog(l=>[t,...l].slice(0,30)) }

  function create(){ if(!socket) return; socket.emit('createRoom',{name, maxPlayers:5}, (res)=>{ if(res.ok){ setRoomId(res.roomId); addLog('Room created '+res.roomId) } else addLog('create failed') }) }
  function join(){ if(!socket) return; if(!roomId) return alert('enter room id'); socket.emit('joinRoom',{roomId, name}, (res)=>{ if(res.ok) addLog('joined'); else alert(res.error) }) }
  function start(){ if(!socket || !roomId) return; socket.emit('startGame',{roomId, totalRounds:5}, (res)=>{ if(!res.ok) alert(res.error) }) }
  function leave(){ if(!socket || !roomId) return; socket.emit('leaveRoom',{roomId}, ()=>{ setRoom(null); setRoomId(''); addLog('left room') }) }

  const [lastEval, setLastEval] = useState(null)
  function setRoundResult(data){ setLastEval(data); }
  const [final, setFinal] = useState(null)
  function setGameOver(players){ setFinal(players) }

  return (
    <div className="container">
      <div className="header">
        <h2>Wild High — Multiplayer Prototype</h2>
        <div>
          <input value={name} onChange={e=>setName(e.target.value)} placeholder="Name" />
          <button className="btn" onClick={create} style={{marginLeft:8}}>Create Room</button>
        </div>
      </div>

      <div style={{marginTop:12}}>
        <input placeholder="Room ID" value={roomId} onChange={e=>setRoomId(e.target.value)} />
        <button className="btn" onClick={join} style={{marginLeft:8}}>Join</button>
        <button className="btn" onClick={start} style={{marginLeft:8}}>Start Game (Host)</button>
        <button className="btn" onClick={leave} style={{marginLeft:8}}>Leave</button>
      </div>

      <div style={{marginTop:16}}>
        {room ? (
          <div>
            <div className="room">
              <div>Room: <strong>{room.id}</strong></div>
              <div>State: <strong>{room.state}</strong></div>
              <div>Round: <strong>{room.roundIndex || 0}/{room.totalRounds || 5}</strong></div>
              <div>Modifier: <strong>{room.modifier?.name}</strong></div>
            </div>

            <div className="players">
              {room.players.map(p=> (<div key={p.id} className="player">{p.name} <div className="small">Score: {p.score}</div></div>))}
            </div>

            <div style={{marginTop:12}}>
              <h4>Round result</h4>
              {lastEval ? (
                <div>
                  <div>Winners: {lastEval.winners.map(w=>w.name).join(', ')}</div>
                  <div style={{marginTop:8}}>Hands:</div>
                  <div style={{display:'flex', gap:12, marginTop:8}}>
                    {lastEval.evals.map(e=> (
                      <div key={e.id} style={{background:'#071023',padding:10,borderRadius:8}}>
                        <div style={{fontSize:12}}>{e.name}</div>
                        <div style={{marginTop:6}}>
                          {e.hand.map((c,idx)=> <span key={idx} className="card" style={{marginRight:6}}>{c.suit==='JOK'? 'JOKER' : (c.rank>10? (c.rank===11?'J':c.rank===12?'Q':c.rank===13?'K':'A') : c.rank)+c.suit}</span>)}
                        </div>
                        <div className="small" style={{marginTop:6}}>Result: {e.result.type} ({e.result.value})</div>
                      </div>
                    ))}
                  </div>
                </div>
              ): <div className="small">No rounds yet</div>}
            </div>

            {final && (
              <div style={{marginTop:12}}>
                <h4>Final scores</h4>
                {final.sort((a,b)=>b.score-a.score).map(p=> <div key={p.id}>{p.name}: {p.score}</div>)}
              </div>
            )}

          </div>
        ) : (
          <div className="small">Not in a room — create or join to play.</div>
        )}
      </div>

      <div style={{marginTop:18}}>
        <h4>Activity</h4>
        <div className="small">
          {log.map((l,i)=> <div key={i}>{l}</div>)}
        </div>
      </div>

      <div style={{marginTop:18,fontSize:12}} className="small">Notes: rounds auto-deal and resolve in this prototype. Host should start the game when players are ready. Modifiers are random. Have fun!</div>
    </div>
  )
}

/*
That's the full prototype. Copy each file into the structure described and run:

# from project root
npm install
npm run install:all
npm run dev

Then open http://localhost:5173 in multiple browser windows to test.

If you'd like, I can:
- Add nicer styling and card art
- Add per-round host-chosen modifier selection
- Add persistent rooms / reconnection recovery
- Deploy to a free host (fly.io / railway) and give you a shareable link

Tell me which of the above you'd like next and I will update the code.
*/
