'use strict';
// Small HTTPS helper. The League client and the in-game API serve self-signed
// certificates on 127.0.0.1, so only those local calls skip verification.
const https = require('https');

const localAgent = new https.Agent({ rejectUnauthorized: false, keepAlive: true });
const remoteAgent = new https.Agent({ keepAlive: true });

function request(url, { method = 'GET', headers = {}, body, timeout = 15000, local = false } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(url);
    const isLocal = local || u.hostname === '127.0.0.1' || u.hostname === 'localhost';
    const data = body === undefined ? undefined : (typeof body === 'string' ? body : JSON.stringify(body));
    const req = https.request({
      method,
      hostname: u.hostname,
      port: u.port || 443,
      path: u.pathname + u.search,
      agent: isLocal ? localAgent : remoteAgent,
      headers: {
        Accept: 'application/json',
        ...(data !== undefined ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(data) } : {}),
        ...headers,
      },
      timeout,
    }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = text ? JSON.parse(text) : null; } catch (_) { /* not json */ }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    if (data !== undefined) req.write(data);
    req.end();
  });
}

async function getJson(url, opts) {
  const r = await request(url, opts);
  if (r.status < 200 || r.status >= 300) {
    const e = new Error(`HTTP ${r.status} for ${url}`);
    e.status = r.status;
    e.response = r;
    throw e;
  }
  return r.json;
}

module.exports = { request, getJson };
