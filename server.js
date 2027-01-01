const http = require('http'), crypto = require('crypto'), { WebSocketServer } = require('ws');
const web = http.createServer((q, r) => r.end('killa relay is up'));
const wss = new WebSocketServer({ server: web, maxPayload: 2048 });
const rooms = new Map(), banned = new Set();
const admins = (process.env.ADMINS || '').split(',').map(a => a.trim());
const roleOf = u => admins[0] === u && u ? 'OWNER' : u && admins.includes(u) ? 'CO-OWNER' : '';
wss.on('connection', ws => {
  let uid = '', code, id, tries = 0, count = 0, since = Date.now();
  const others = () => [...(rooms.get(code) || [])].filter(([i]) => i !== id).map(([, s]) => s);
  const enter = c => {
    const room = rooms.get(c);
    id = 1; while (room.has(id)) id++;
    code = c; room.set(id, ws);
    ws.uid = uid;
    ws.send(JSON.stringify({ t: 'code', code, you: uid, admin: admins.includes(uid), role: roleOf(uid) }));
    console.log('join', code[0] === 'P' ? code : 'private', 'players', room.size);
  };
  ws.on('message', (data, binary) => {
    if (Date.now() - since > 1000) { since = Date.now(); count = 0; }
    if (++count > 60) return;
    if (binary) {
      const out = Buffer.concat([Buffer.from([id || 0]), data]);
      if (code && code[0] !== 'P') others().forEach(s => s.send(out));
      return;
    }
    let m; try { m = JSON.parse(data); } catch { return; }
    if (!m) return;
    if ((m.t === 'public' || m.t === 'host' || m.t === 'join') && m.key) {
      uid = crypto.createHash('sha256').update(String(m.key)).digest('hex').slice(0, 8);
      if (banned.has(uid)) return ws.close();
    }
    if (m.t === 'kick' && code && admins.includes(uid)) {
      const target = rooms.get(code).get(m.id);
      if (target && !admins.includes(target.uid)) { banned.add(target.uid); target.close(); }
      return;
    }
    if (m.t === 'public' && !code) {
      let n = 1; while (rooms.has('P' + n) && rooms.get('P' + n).size >= 10) n++;
      if (!rooms.has('P' + n)) rooms.set('P' + n, new Map());
      enter('P' + n);
    } else if (m.t === 'host' && !code) {
      const c = String(crypto.randomInt(100000, 1000000));
      if (!rooms.has(c)) { rooms.set(c, new Map()); enter(c); }
    } else if (m.t === 'join' && !code) {
      const room = rooms.get(String(m.code));
      if (room && room.size < 10) enter(String(m.code));
      else { ws.send('{"t":"no"}'); if (++tries > 4) ws.close(); }
    } else if (m.t === 'p' && code && Array.isArray(m.d) && m.d.length === 9) {
      const out = JSON.stringify({ t: 'p', id, d: m.d.map(Number), c: Array.isArray(m.c) ? m.c.slice(0, 4).map(Number) : [], role: roleOf(uid) });
      others().forEach(s => s.send(out));
    }
  });
  ws.on('close', () => {
    const room = rooms.get(code);
    if (!room) return;
    room.delete(id);
    others().forEach(s => s.send(JSON.stringify({ t: 'left', id })));
    if (!room.size) rooms.delete(code);
  });
});
web.listen(process.env.PORT || 10000, '0.0.0.0');
