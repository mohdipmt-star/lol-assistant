'use strict';
// League client (LCU) API: champion select, runes, item sets, ready check.
// The client publishes its port and password on the local machine only.
const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');
const { request } = require('./http');

const LOCKFILE_PATHS = [
  'C:\\Riot Games\\League of Legends\\lockfile',
  'D:\\Riot Games\\League of Legends\\lockfile',
  'E:\\Riot Games\\League of Legends\\lockfile',
  'C:\\Program Files\\Riot Games\\League of Legends\\lockfile',
  'C:\\Program Files (x86)\\Riot Games\\League of Legends\\lockfile',
  '/Applications/League of Legends.app/Contents/LoL/lockfile',
];

function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { windowsHide: true, timeout: 8000, maxBuffer: 4 * 1024 * 1024 }, (err, stdout) => resolve(err ? '' : String(stdout)));
  });
}

async function fromProcess() {
  let out = '';
  if (process.platform === 'win32') {
    out = await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
      "Get-CimInstance Win32_Process -Filter \"Name='LeagueClientUx.exe'\" | Select-Object -ExpandProperty CommandLine"]);
  } else if (process.platform === 'darwin') {
    out = await run('/bin/ps', ['-A', '-o', 'args']);
    out = out.split('\n').filter((l) => l.includes('LeagueClientUx')).join('\n');
  }
  const port = /--app-port=["']?(\d+)/.exec(out);
  const token = /--remoting-auth-token=["']?([\w-]+)/.exec(out);
  if (port && token) return { port: Number(port[1]), password: token[1] };
  return null;
}

function fromLockfile(extra) {
  const candidates = [...(extra ? [path.join(extra, 'lockfile'), extra] : []), ...LOCKFILE_PATHS];
  for (const f of candidates) {
    try {
      const [, , port, password, protocol] = fs.readFileSync(f, 'utf8').split(':');
      if (port && password) return { port: Number(port), password, protocol };
    } catch (_) { /* not there */ }
  }
  return null;
}

class Lcu {
  constructor({ getInstallPath = () => '', log = () => {} } = {}) {
    this.getInstallPath = getInstallPath;
    this.log = log;
    this.creds = null;
  }

  async connect() {
    if (this.creds) {
      const ok = await this.raw('GET', '/lol-gameflow/v1/gameflow-phase').then((r) => r.status === 200).catch(() => false);
      if (ok) return true;
      this.creds = null;
    }
    const c = (await fromProcess()) || fromLockfile(this.getInstallPath());
    if (!c) return false;
    this.creds = c;
    const ok = await this.raw('GET', '/lol-gameflow/v1/gameflow-phase').then((r) => r.status === 200).catch(() => false);
    if (!ok) this.creds = null;
    return ok;
  }

  get connected() { return !!this.creds; }

  raw(method, p, body) {
    if (!this.creds) return Promise.reject(new Error('client not connected'));
    const auth = Buffer.from(`riot:${this.creds.password}`).toString('base64');
    return request(`https://127.0.0.1:${this.creds.port}${p}`, { method, body, headers: { Authorization: `Basic ${auth}` }, local: true, timeout: 8000 });
  }

  async get(p) {
    const r = await this.raw('GET', p);
    if (r.status === 404) return null;
    if (r.status >= 400) throw new Error(`LCU ${r.status} ${p}`);
    return r.json;
  }
  async send(method, p, body) {
    const r = await this.raw(method, p, body);
    if (r.status >= 400) throw new Error(`LCU ${method} ${p} → ${r.status} ${r.text.slice(0, 200)}`);
    return r.json;
  }

  phase() { return this.get('/lol-gameflow/v1/gameflow-phase'); }
  /** 'aram' or 'sr' for the lobby / game being played (queue 450 or map 12 is ARAM). */
  async gameMode() {
    const s = await this.get('/lol-gameflow/v1/session').catch(() => null);
    const gd = s && s.gameData;
    const q = gd && gd.queue;
    const map = s && s.map;
    if ((q && (q.gameMode === 'ARAM' || q.id === 450)) || (map && map.id === 12)) return 'aram';
    return 'sr';
  }
  summoner() { return this.get('/lol-summoner/v1/current-summoner'); }
  champSelect() { return this.get('/lol-champ-select/v1/session'); }
  region() { return this.get('/riotclient/region-locale'); }
  acceptReadyCheck() { return this.send('POST', '/lol-matchmaking/v1/ready-check/accept'); }
  endOfGame() { return this.get('/lol-end-of-game/v1/eog-stats-block'); }

  /** Riot's own recommended rune pages for a champion and position. */
  async recommendedRunes(championId, position) {
    const aram = position === 'ARAM';
    const pos = aram ? 'none' : (position || 'NONE').toLowerCase();
    // ARAM has its own recommended pages (map 12).
    const pages = await this.get(`/lol-perks/v1/recommended-pages/champion/${championId}/position/${pos}/map/${aram ? 12 : 11}`).catch(() => null);
    const page = Array.isArray(pages) ? pages[0] : null;
    if (!page) return null;
    const perks = (page.perks || []).map((p) => (typeof p === 'object' ? p.id : p));
    const main = perks.filter((id) => id < 5000 || id > 5999);
    const shards = perks.filter((id) => id >= 5000 && id <= 5999);
    return {
      primary: page.primaryPerkStyleId || page.primaryRecommendationAttribute,
      sub: page.secondaryPerkStyleId,
      perks: main.slice(0, 6),
      shards: shards.slice(0, 3),
    };
  }

  /** The rune page selected in the client right now. */
  async currentRunePage() {
    const pg = await this.get('/lol-perks/v1/currentpage').catch(() => null);
    if (!pg || !pg.selectedPerkIds || !pg.selectedPerkIds.length) return null;
    const ids = pg.selectedPerkIds;
    return {
      name: pg.name || '', ours: String(pg.name || '').startsWith('مساعد LoL'),
      primary: pg.primaryStyleId, sub: pg.subStyleId,
      perks: ids.filter((id) => id < 5000 || id > 5999).slice(0, 6),
      shards: ids.filter((id) => id >= 5000 && id <= 5999).slice(0, 3),
      keystone: ids[0],
    };
  }

  /** Replace our rune page (or the current editable one) with this page. */
  async setRunes(page, name) {
    const pages = (await this.get('/lol-perks/v1/pages')) || [];
    const ours = pages.find((p) => p.isEditable && String(p.name).startsWith('مساعد LoL'));
    const current = pages.find((p) => p.isEditable && p.current);
    const target = ours || current || pages.find((p) => p.isEditable);
    if (target) await this.send('DELETE', `/lol-perks/v1/pages/${target.id}`).catch(() => {});
    const shards = page.shards && page.shards.length === 3 ? page.shards : [5008, 5008, 5011];
    await this.send('POST', '/lol-perks/v1/pages', {
      name: `مساعد LoL ${name}`.slice(0, 40),
      primaryStyleId: page.primary,
      subStyleId: page.sub,
      selectedPerkIds: [...page.perks, ...shards],
      current: true,
    });
  }

  /** Put summoner spells into champion select. */
  setSpells(spell1Id, spell2Id) {
    return this.send('PATCH', '/lol-champ-select/v1/session/my-selection', { spell1Id, spell2Id });
  }

  /** Write the build as an item set, so it shows in the in-game shop. */
  async setItemSet(summonerId, championKey, title, blocks, mapId = 11) {
    const p = `/lol-item-sets/v1/item-sets/${summonerId}/sets`;
    const current = (await this.get(p)) || { itemSets: [] };
    const others = (current.itemSets || []).filter((s) => !String(s.title).startsWith('مساعد LoL'));
    const set = {
      title: `مساعد LoL - ${title}`.slice(0, 60),
      associatedChampions: [championKey],
      associatedMaps: [mapId],
      blocks: blocks.map((b) => ({ type: b.type, items: b.items.map((id) => ({ id: String(id), count: 1 })) })),
      map: 'any', mode: 'any', type: 'custom', sortrank: 0, startedFrom: 'blank',
      uid: `lol-assistant-${championKey}`,
      preferredItemSlots: [],
    };
    await this.send('PUT', p, { ...current, itemSets: [set, ...others] });
  }
}

module.exports = { Lcu };
