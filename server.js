const WebSocket = require('ws');
const http = require('http');
const fs = require('fs');
const path = require('path');

const server = http.createServer((req, res) => {
  let filePath = path.join(__dirname, 'index.html');
  if (req.url !== '/' && req.url !== '/index.html') {
    res.writeHead(404); res.end('Not Found'); return;
  }
  fs.readFile(filePath, (err, data) => {
    if (err) { res.writeHead(500); res.end('Error'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache, no-store, must-revalidate', 'Pragma': 'no-cache', 'Expires': '0' });
    res.end(data);
  });
});

const wss = new WebSocket.Server({ server });
const rooms = {};
const playerRoom = new Map();

function randCode() { return String(Math.floor(1000 + Math.random() * 9000)); }

function broadcast(room, msg) {
  if (!rooms[room]) return;
  const data = JSON.stringify(msg);
  rooms[room].players.forEach(p => { if (p.ws.readyState === WebSocket.OPEN) p.ws.send(data); });
}

wss.on('connection', (ws) => {
  ws.on('message', (raw) => {
    let msg; try { msg = JSON.parse(raw); } catch (e) { return; }
    switch (msg.type) {
      case 'create': {
        const code = randCode();
        const myRole = msg.role || 'dad'; // 'dad' = 老爸白方, 'son' = 承哲黑方
        const myColor = myRole === 'dad' ? 'white' : 'black';
        rooms[code] = { players: [{ ws, color: myColor }], board: null, turn: 'white', roles: { [myColor]: myRole } };
        playerRoom.set(ws, code);
        ws.send(JSON.stringify({ type: 'created', room: code, color: myColor, role: myRole }));
        break;
      }
      case 'join': {
        const code = msg.room;
        if (!rooms[code]) { ws.send(JSON.stringify({ type: 'error', msg: '房间不存在' })); return; }
        if (rooms[code].players.length >= 2) { ws.send(JSON.stringify({ type: 'error', msg: '房间已满' })); return; }
        const myColor = rooms[code].players[0].color === 'white' ? 'black' : 'white';
        const myRole = myColor === 'white' ? 'dad' : 'son';
        rooms[code].players.push({ ws, color: myColor });
        rooms[code].roles = rooms[code].roles || {};
        rooms[code].roles[myColor] = myRole;
        playerRoom.set(ws, code);
        ws.send(JSON.stringify({ type: 'joined', room: code, color: myColor, role: myRole }));
        broadcast(code, { type: 'opponent_joined' });
        break;
      }
      case 'move': {
        const code = playerRoom.get(ws);
        if (!code || !rooms[code]) return;
        rooms[code].players.forEach(p => {
          if (p.ws !== ws && p.ws.readyState === WebSocket.OPEN)
            p.ws.send(JSON.stringify({ type: 'opponent_move', board: msg.board, turn: msg.turn, from: msg.from, to: msg.to }));
        });
        break;
      }
      case 'game_over': {
        const code = playerRoom.get(ws);
        if (!code) return;
        broadcast(code, { type: 'game_over', result: msg.result, winner: msg.winner });
        break;
      }
      case 'rematch': {
        const code = playerRoom.get(ws);
        if (!code) return;
        rooms[code].board = null; rooms[code].turn = 'white';
        broadcast(code, { type: 'rematch' });
        break;
      }
    }
  });
  ws.on('close', () => {
    const code = playerRoom.get(ws);
    if (code && rooms[code]) {
      rooms[code].players.forEach(p => { if (p.ws !== ws && p.ws.readyState === WebSocket.OPEN) p.ws.send(JSON.stringify({ type: 'opponent_left' })); });
      playerRoom.delete(ws);
      const alive = rooms[code].players.some(p => p.ws.readyState === WebSocket.OPEN);
      if (!alive) setTimeout(() => { if (rooms[code] && rooms[code].players.every(p => p.ws.readyState !== WebSocket.OPEN)) delete rooms[code]; }, 30000);
    }
  });
});

const PORT = process.env.PORT || 3599;
server.listen(PORT, () => console.log(`♟ 服务已启动 :${PORT}`));
