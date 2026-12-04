const loopbacks = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

// The Finder preview can read a public competition on the user's own computer.
// Only the preview page on this loopback origin can initiate a read.
export function localFixtureHandler({ host, port, makePacket }) {
  let reading = false;
  return async function localFixtures(req, res, path) {
    if (!path.startsWith('/local-fixtures/')) return false;
    const reply = (code, data) => {
      res.writeHead(code, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin' });
      res.end(JSON.stringify(data));
    };
    const peer = req.socket.remoteAddress, authority = req.headers.host;
    const localAuthority = ['127.0.0.1','localhost','[::1]'].some(name => authority === name + ':' + port);
    if (!loopbacks.has(host) || !loopbacks.has(peer) || !localAuthority || req.method !== 'GET' ||
        req.headers['sec-fetch-site'] !== 'same-origin' ||
        (req.headers.origin && req.headers.origin !== 'http://' + authority)) {
      reply(403, {error:'Open the local KinDay preview on this computer.'}); return true;
    }
    const match = /^\/local-fixtures\/handbollplay\/([a-z0-9_-]{1,100})\/([a-z0-9_-]{1,100})$/i.exec(path);
    if (!match) { reply(404, {error:'Unknown public competition.'}); return true; }
    if (reading) { reply(429, {error:'A fixture list is already loading.'}); return true; }
    reading = true;
    try {
      const source = new URL('/' + match[1] + '/games/event/' + match[2], 'https://handbollplay.se');
      const packet = await makePacket(source.href);
      const body = JSON.stringify(packet);
      if (Buffer.byteLength(body) > 16_000_000) throw Error('This competition is too large. Download a file for a single team.');
      res.writeHead(200, { 'Content-Type':'application/json; charset=utf-8', 'Cache-Control':'no-store',
        'X-Content-Type-Options':'nosniff', 'Cross-Origin-Resource-Policy':'same-origin' });
      res.end(body);
    } catch (error) {
      reply(502, {error:error.message || 'The organiser could not provide this schedule.'});
    } finally { reading = false; }
    return true;
  };
}
