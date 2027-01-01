// ETERNAL DEFENSE 서버: 정적 파일 + 방 코드 멀티플레이(WebSocket) + 랭킹 API
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const PORT = process.env.PORT || 3000;
const RF = path.join(__dirname, 'rank.json');
let rank = []; try { rank = JSON.parse(fs.readFileSync(RF, 'utf8')); } catch {}
const saveRank = () => fs.writeFile(RF, JSON.stringify(rank), () => {});
const CORS = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'content-type' };

const srv = http.createServer((q, r) => {
  if (q.method === 'OPTIONS') { r.writeHead(204, CORS); return r.end(); }
  if (q.url.startsWith('/api/rank')) {
    if (q.method === 'POST') {
      let b = ''; q.on('data', c => { b += c; if (b.length > 2000) q.destroy(); });
      q.on('end', () => {
        try {
          const d = JSON.parse(b), s = Math.max(0, Math.min(1e7, +d.score | 0));
          const n = String(d.name || '용사').slice(0, 12);
          const i = rank.findIndex(x => x.name === n);
          if (i < 0) rank.push({ name: n, score: s, wave: +d.wave | 0, coop: !!d.coop });
          else if (s > rank[i].score) rank[i] = { name: n, score: s, wave: +d.wave | 0, coop: !!d.coop };
          rank.sort((a, c) => c.score - a.score); rank = rank.slice(0, 100); saveRank();
        } catch {}
        r.writeHead(200, CORS); r.end('{}');
      });
      return;
    }
    r.writeHead(200, { ...CORS, 'Content-Type': 'application/json' });
    return r.end(JSON.stringify(rank.slice(0, 20)));
  }
  if (q.url === '/health') { r.writeHead(200); return r.end('ok'); }
  fs.readFile(path.join(__dirname, 'public', 'index.html'), (e, d) => {
    if (e) { r.writeHead(404); return r.end('index.html not found'); }
    r.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); r.end(d);
  });
});

// ---- 방 관리 ----
const rooms = new Map(); let uid = 1;
const wss = new WebSocketServer({ server: srv });
const send = (w, o) => { if (w.readyState === 1) w.send(JSON.stringify(o)); };
const list = R => [...R.m.values()].map(c => ({ id: c.id, name: c.name }));
const pushRoom = R => R.m.forEach(c => send(c, { t: 'room', code: R.code, id: c.id, host: c.id === R.host, pl: list(R) }));

wss.on('connection', ws => {
  ws.id = 'p' + uid++; ws.alive = true; ws.room = null;
  ws.on('pong', () => ws.alive = true);
  ws.on('message', raw => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (m.t === 'create') {
      let code; do { code = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(code));
      ws.name = String(m.name || '용사').slice(0, 12);
      const R = { code, host: ws.id, m: new Map([[ws.id, ws]]) }; rooms.set(code, R); ws.room = R; pushRoom(R);
    } else if (m.t === 'join') {
      const R = rooms.get(String(m.code));
      if (!R) return send(ws, { t: 'err', msg: '방을 찾을 수 없습니다' });
      if (R.m.size >= 4) return send(ws, { t: 'err', msg: '방이 가득 찼습니다(최대 4명)' });
      if (R.locked) return send(ws, { t: 'err', msg: '이미 게임이 시작되었습니다' });
      ws.name = String(m.name || '용사').slice(0, 12); R.m.set(ws.id, ws); ws.room = R; pushRoom(R);
    } else if (m.t === 'lock' && ws.room && ws.room.host === ws.id) {
      ws.room.locked = !!m.v;
    } else if (m.t === 'bc' && ws.room && ws.room.host === ws.id) {       // 방장 → 모두
      ws.room.m.forEach(c => c !== ws && send(c, { t: 'm', d: m.d }));
    } else if (m.t === 'up' && ws.room) {                                  // 참가자 → 방장
      const h = ws.room.m.get(ws.room.host); if (h) send(h, { t: 'm', d: m.d, from: ws.id });
    }
  });
  ws.on('close', () => {
    const R = ws.room; if (!R) return;
    R.m.delete(ws.id);
    if (R.host === ws.id || R.m.size === 0) {
      R.m.forEach(c => { send(c, { t: 'closed' }); c.room = null; }); rooms.delete(R.code);
    } else pushRoom(R);
  });
});
setInterval(() => wss.clients.forEach(w => { if (!w.alive) return w.terminate(); w.alive = false; w.ping(); }), 30000);
srv.listen(PORT, () => console.log('ETERNAL DEFENSE on :' + PORT));
