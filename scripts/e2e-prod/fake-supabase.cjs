// Supabase mínimo para scripts/test-e2e-prod.sh (no usar fuera de las pruebas).
// Supabase de pruebas: PostgREST real (con la migración) + un Auth mínimo (sesiones anónimas y por email).
const http = require('http');
const { createHmac, randomUUID } = require('crypto');
const { execFileSync } = require('child_process');
const SECRET = process.env.SECRET, DB = process.env.DB;
const b64 = (v) => (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString('base64url');
const jwt = (claims) => { const h = b64({ alg: 'HS256', typ: 'JWT' }); const b = b64({ role: 'authenticated', aud: 'authenticated', exp: Math.floor(Date.now() / 1000) + 3600, ...claims }); return `${h}.${b}.${b64(createHmac('sha256', SECRET).update(`${h}.${b}`).digest())}`; };
const users = new Map(); // refresh_token → user
function session(user) {
  const refresh = randomUUID(); users.set(refresh, user);
  return { access_token: jwt({ sub: user.id, email: user.email ?? undefined, is_anonymous: user.is_anonymous }), token_type: 'bearer', expires_in: 3600, expires_at: Math.floor(Date.now() / 1000) + 3600, refresh_token: refresh, user };
}
const mkUser = (id, email) => ({ id, aud: 'authenticated', role: 'authenticated', email: email ?? '', is_anonymous: !email, app_metadata: {}, user_metadata: {}, created_at: new Date().toISOString() });
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'access-control-expose-headers': '*' };
http.createServer((req, res) => {
  if (req.method === 'OPTIONS') { res.writeHead(204, cors); return res.end(); }
  const url = new URL(req.url, 'http://x');
  if (url.pathname.startsWith('/auth/v1/')) {
    let body = ''; req.on('data', (c) => (body += c)); req.on('end', () => {
      const send = (code, obj) => { res.writeHead(code, { ...cors, 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      const p = url.pathname.slice(8);
      if (p === '/signup') {
        const u = mkUser(randomUUID(), null);
        execFileSync('psql', ['-q', '-d', DB, '-c', `insert into auth.users (id, is_anonymous) values ('${u.id}', true)`]);
        return send(200, session(u));
      }
      if (p === '/otp') { console.log('OTP pedido', body); return send(200, {}); }
      if (p === '/token' && url.searchParams.get('grant_type') === 'refresh_token') {
        const u = users.get(JSON.parse(body).refresh_token); return u ? send(200, session(u)) : send(400, { error: 'invalid_grant' });
      }
      if (p === '/user') {
        const tok = (req.headers.authorization || '').split('.')[1];
        const c = tok ? JSON.parse(Buffer.from(tok, 'base64url')) : null;
        return c ? send(200, mkUser(c.sub, c.email)) : send(401, {});
      }
      if (p === '/logout') { res.writeHead(204, cors); return res.end(); }
      if (p === '/session-for') { // solo pruebas: sesión de email ya confirmada
        const { id, email } = JSON.parse(body);
        return send(200, session(mkUser(id, email)));
      }
      return send(404, { msg: 'no' });
    });
    return;
  }
  if (!url.pathname.startsWith('/rest/v1')) { res.writeHead(404, cors); return res.end(); }
  const p = http.request({ host: '127.0.0.1', port: 54330, path: req.url.replace(/^\/rest\/v1/, '') || '/', method: req.method, headers: req.headers },
    (r) => { res.writeHead(r.statusCode, { ...r.headers, ...cors }); r.pipe(res); });
  p.on('error', (e) => { res.writeHead(502, cors); res.end(String(e)); });
  req.pipe(p);
}).listen(54331, () => console.log('fake supabase :54331'));
