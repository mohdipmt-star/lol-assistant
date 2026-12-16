'use strict';
// Match statistics: collects ranked games from high-elo players with the Riot
// API and adds them up per patch, champion and role. Also tracks your own games.

const LANES = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'];
const SKILL = { 1: 'Q', 2: 'W', 3: 'E', 4: 'R' };

function patchOf(gameVersion) { return String(gameVersion || '').split('.').slice(0, 2).join('.'); }
function bump(obj, key, win) {
  const v = obj[key] || (obj[key] = [0, 0]);
  v[0] += 1;
  if (win) v[1] += 1;
}
function bayes([g, w], prior = 0.5, k = 8) { return (w + prior * k) / (g + k); }

function emptyEntry() {
  return { games: 0, wins: 0, items: {}, boots: {}, builds: {}, starters: {}, runes: {}, spells: {}, skills: {}, firstSkills: {}, ksBuilds: {}, ksItems: {} };
}

/** Purchases, skill order and starting items of each participant, from a timeline. */
function readTimeline(timeline) {
  const out = {};
  const frames = (timeline && timeline.info && timeline.info.frames) || [];
  for (const f of frames) {
    for (const ev of f.events || []) {
      const pid = ev.participantId;
      if (!pid) continue;
      const p = out[pid] || (out[pid] = { purchases: [], skills: [] });
      if (ev.type === 'ITEM_PURCHASED') p.purchases.push({ id: ev.itemId, t: ev.timestamp });
      else if (ev.type === 'ITEM_UNDO') {
        const i = p.purchases.map((x) => x.id).lastIndexOf(ev.beforeId);
        if (i >= 0) p.purchases.splice(i, 1);
      } else if (ev.type === 'SKILL_LEVEL_UP' && ev.levelUpType !== 'EVOLVE') p.skills.push(SKILL[ev.skillSlot]);
    }
  }
  return out;
}

function skillMaxOrder(seq) {
  const level = { Q: 0, W: 0, E: 0 };
  const maxedAt = {};
  seq.forEach((s, i) => {
    if (!(s in level)) return;
    level[s] += 1;
    if (level[s] === 5 && maxedAt[s] === undefined) maxedAt[s] = i;
  });
  return ['Q', 'W', 'E'].sort((a, b) => {
    const ma = maxedAt[a] ?? 100 - level[a];
    const mb = maxedAt[b] ?? 100 - level[b];
    return ma - mb;
  }).join('>');
}

class StatsDb {
  constructor(store, dd) {
    this.store = store;
    this.dd = dd;
    this.data = store.read('stats.json', { patches: {}, seen: {} });
    this.personal = store.read('personal.json', { champs: {}, seen: [], games: [] });
    this.dirty = 0;
  }

  save(force = false) {
    if (!force && this.dirty < 10) return;
    // Keep only the two newest patches.
    const patches = [...new Set([...Object.keys(this.data.patches), ...Object.keys(this.data.seen)])].sort(comparePatch).reverse();
    for (const p of patches.slice(2)) { delete this.data.patches[p]; delete this.data.seen[p]; }
    this.store.write('stats.json', this.data);
    this.store.write('personal.json', this.personal);
    this.dirty = 0;
  }

  hasSeen(patch, matchId) {
    return !!(this.data.seen[patch] && this.data.seen[patch][matchId]);
  }
  markSeen(patch, matchId) {
    (this.data.seen[patch] || (this.data.seen[patch] = {}))[matchId] = 1;
  }
  seenAnywhere(matchId) {
    return Object.values(this.data.seen).some((s) => s[matchId]);
  }

  patchData(patch) {
    return this.data.patches[patch] || (this.data.patches[patch] = { matches: 0, champs: {}, vs: {}, itemsAll: {} });
  }

  /** Add one match (and its timeline) to the statistics. */
  addMatch(match, timeline, { personalPuuid } = {}) {
    const info = match.info;
    const patch = patchOf(info.gameVersion);
    const matchId = match.metadata.matchId;
    if (this.hasSeen(patch, matchId)) return false;
    this.markSeen(patch, matchId);
    const aram = isAram(info);
    if (info.gameDuration < (aram ? 600 : 900)) return false; // remakes and early surrenders tell nothing
    const pd = this.patchData(patch);
    if (aram) pd.aramMatches = (pd.aramMatches || 0) + 1;
    else pd.matches += 1;
    const vsTable = aram ? (pd.vsAram || (pd.vsAram = {})) : pd.vs;
    const allTable = aram ? (pd.itemsAllAram || (pd.itemsAllAram = {})) : pd.itemsAll;
    const tl = readTimeline(timeline);

    for (const p of info.participants) {
      const entry = this.entryFor(pd, p.championId, aram ? 'ARAM' : p.teamPosition);
      this.addParticipant(entry, p, tl[p.participantId]);
      const enemies = info.participants.filter((x) => x.teamId !== p.teamId);
      const legendaries = this.finalLegendaries(p);
      for (const id of legendaries) bump(allTable, id, p.win);
      for (const e of enemies) {
        const vs = vsTable[e.championId] || (vsTable[e.championId] = {});
        for (const id of legendaries) bump(vs, id, p.win);
      }
    }
    if (personalPuuid) {
      const me = info.participants.find((p) => p.puuid === personalPuuid);
      if (me) this.addPersonal(match, me, tl[me.participantId]);
    }
    this.dirty += 1;
    this.save();
    return true;
  }

  addPersonal(match, me, tl) {
    if (this.personal.seen.includes(match.metadata.matchId)) return;
    this.personal.seen.push(match.metadata.matchId);
    if (this.personal.seen.length > 400) this.personal.seen.shift();
    const table = isAram(match.info) ? (this.personal.aram || (this.personal.aram = {})) : this.personal.champs;
    const c = table[me.championId] || (table[me.championId] = emptyEntry());
    this.addParticipant(c, me, tl);
    this.dirty += 1;
  }

  entryFor(pd, championId, position) {
    const c = pd.champs[championId] || (pd.champs[championId] = {});
    const role = position === 'ARAM' || LANES.includes(position) ? position : 'ANY';
    return c[role] || (c[role] = emptyEntry());
  }

  finalLegendaries(p) {
    const ids = [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5].filter(Boolean).map((i) => this.dd.canonicalId(i));
    return [...new Set(ids.filter((i) => this.dd.isLegendary(i)))];
  }

  addParticipant(entry, p, tl) {
    const win = !!p.win;
    // The build that goes with the rune page: keyed by its keystone.
    const ks = p.perks && p.perks.styles && p.perks.styles[0] && p.perks.styles[0].selections[0] ? p.perks.styles[0].selections[0].perk : null;
    entry.ksBuilds = entry.ksBuilds || {};
    entry.ksItems = entry.ksItems || {};
    entry.games += 1;
    if (win) entry.wins += 1;
    const finals = [p.item0, p.item1, p.item2, p.item3, p.item4, p.item5].filter(Boolean).map((i) => this.dd.canonicalId(i));
    for (const id of new Set(finals)) {
      if (this.dd.isLegendary(id)) { bump(entry.items, id, win); if (ks) bump(entry.ksItems, `${ks}|${id}`, win); }
      else if (this.dd.isBoots(id)) bump(entry.boots, id, win);
    }
    if (tl) {
      const order = [];
      for (const pu of tl.purchases) {
        const id = this.dd.canonicalId(pu.id);
        if (this.dd.isLegendary(id) && !order.includes(id)) order.push(id);
      }
      if (order.length >= 3) {
        bump(entry.builds, order.slice(0, 3).join('-'), win);
        if (ks) bump(entry.ksBuilds, `${ks}|${order.slice(0, 3).join('-')}`, win);
      }
      const start = tl.purchases.filter((x) => x.t < 60000).map((x) => x.id).sort((a, b) => a - b);
      if (start.length) bump(entry.starters, start.join(','), win);
      if (tl.skills.length >= 9) {
        bump(entry.skills, skillMaxOrder(tl.skills), win);
        bump(entry.firstSkills, tl.skills.slice(0, 3).join(''), win);
      }
    }
    const perks = p.perks;
    if (perks && perks.styles && perks.styles.length === 2) {
      const prim = perks.styles[0];
      const sub = perks.styles[1];
      const sel = prim.selections.map((s) => s.perk).concat(sub.selections.map((s) => s.perk));
      const sp = perks.statPerks || {};
      const key = `${prim.style}|${sub.style}|${sel.join(',')}|${[sp.offense, sp.flex, sp.defense].join(',')}`;
      bump(entry.runes, key, win);
    }
    const spells = [p.summoner1Id, p.summoner2Id].sort((a, b) => a - b).join(',');
    bump(entry.spells, spells, win);
  }

  /** Merge entries for a champion (current patch first, previous patch if too few games). */
  merged(championKey, role, patch) {
    const patches = Object.keys(this.data.patches).sort(comparePatch).reverse();
    const ordered = patches.includes(patch) ? [patch, ...patches.filter((p) => p !== patch)] : patches;
    const out = emptyEntry();
    let used = null;
    for (const p of ordered) {
      const champ = this.data.patches[p].champs[championKey];
      if (!champ) continue;
      // ARAM and Summoner's Rift are never mixed.
      const entries = role === 'ARAM' ? (champ.ARAM ? [champ.ARAM] : [])
        : role && champ[role] ? [champ[role]] : Object.entries(champ).filter(([r]) => r !== 'ARAM').map(([, e]) => e);
      if (!entries.length) continue;
      for (const e of entries) mergeInto(out, e);
      used = used ? `${used} + ${p}` : p;
      if (out.games >= 80) break;
    }
    return used ? { ...out, patch: used } : null;
  }

  /** Statistics summary used by the build engine. */
  championStats(championKey, role, patch) {
    const e = this.merged(championKey, role, patch);
    if (!e || !e.games) return null;
    return summarize(e, this.dd);
  }

  personalStats(championKey, mode = 'sr') {
    const e = (mode === 'aram' ? this.personal.aram || {} : this.personal.champs)[championKey];
    if (!e || !e.games) return null;
    return summarize(e, this.dd);
  }

  /** Win rate of each item when facing a champion, compared with the item overall. */
  itemsVs(enemyKey, patch, mode = 'sr') {
    const pd = this.data.patches[patch] || this.data.patches[Object.keys(this.data.patches).sort(comparePatch).pop()];
    const vs = pd && (mode === 'aram' ? pd.vsAram || {} : pd.vs);
    if (!pd || !vs[enemyKey]) return {};
    const allTable = mode === 'aram' ? pd.itemsAllAram || {} : pd.itemsAll;
    const out = {};
    for (const [id, gw] of Object.entries(vs[enemyKey])) {
      const all = allTable[id];
      if (!all || gw[0] < 20) continue;
      out[id] = { games: gw[0], winRate: gw[1] / gw[0], delta: bayes(gw, all[1] / all[0], 20) - all[1] / all[0] };
    }
    return out;
  }

  summary(patch) {
    const pd = this.data.patches[patch];
    return {
      patch,
      matches: pd ? pd.matches : 0,
      aramMatches: pd ? pd.aramMatches || 0 : 0,
      champions: pd ? Object.keys(pd.champs).length : 0,
      allPatches: Object.fromEntries(Object.entries(this.data.patches).map(([p, d]) => [p, d.matches + (d.aramMatches || 0)])),
      personalGames: [...Object.values(this.personal.champs), ...Object.values(this.personal.aram || {})].reduce((a, c) => a + c.games, 0),
    };
  }
}

function mergeInto(out, e) {
  out.games += e.games;
  out.wins += e.wins;
  for (const k of ['items', 'boots', 'builds', 'starters', 'runes', 'spells', 'skills', 'firstSkills', 'ksBuilds', 'ksItems']) {
    for (const [key, [g, w]] of Object.entries(e[k] || {})) {
      const v = out[k][key] || (out[k][key] = [0, 0]);
      v[0] += g;
      v[1] += w;
    }
  }
}

/** Most picked option, unless a nearly as popular one clearly wins more. */
function bestOf(table, minShare = 0.35) {
  const rows = Object.entries(table).sort((a, b) => b[1][0] - a[1][0]);
  if (!rows.length) return null;
  const top = rows[0][1][0];
  const contenders = rows.filter(([, v]) => v[0] >= top * minShare);
  contenders.sort((a, b) => bayes(b[1]) - bayes(a[1]));
  const [key, v] = contenders[0];
  return { key, games: v[0], winRate: v[1] / v[0] };
}

/** Options sorted by games played, with win rates. */
function topList(table, n, map) {
  return Object.entries(table)
    .sort((a, b) => b[1][0] - a[1][0])
    .slice(0, n)
    .map(([key, v]) => ({ ...map(key), games: v[0], winRate: v[1] / v[0] }));
}

/** For each keystone: the builds and items of the players who used it. */
function keystoneTables(e, games) {
  const out = {};
  for (const [key, v] of Object.entries(e.ksBuilds || {})) {
    const [ks, b] = key.split('|');
    const t = out[ks] || (out[ks] = { builds: [], items: [] });
    t.builds.push({ ids: b.split('-').map(Number), games: v[0], winRate: v[1] / v[0] });
  }
  for (const [key, v] of Object.entries(e.ksItems || {})) {
    const [ks, id] = key.split('|');
    const t = out[ks] || (out[ks] = { builds: [], items: [] });
    t.items.push({ id: Number(id), games: v[0], winRate: v[1] / v[0], pickRate: v[0] / games });
  }
  for (const t of Object.values(out)) {
    t.builds.sort((a, b) => b.games - a.games).splice(8);
    t.items.sort((a, b) => b.games - a.games).splice(12);
  }
  return out;
}

function parseRuneKey(key) {
  const [primary, sub, perks, shards] = key.split('|');
  return { primary: Number(primary), sub: Number(sub), perks: perks.split(',').map(Number), shards: shards.split(',').map(Number).filter(Boolean) };
}

function summarize(e, dd) {
  const games = e.games;
  const items = Object.entries(e.items)
    .map(([id, v]) => ({ id: Number(id), games: v[0], pickRate: v[0] / games, winRate: v[1] / v[0], score: bayes(v) }))
    .filter((i) => dd.items[i.id])
    .sort((a, b) => b.pickRate - a.pickRate);
  const build = bestOf(e.builds, 0.5);
  let core = [];
  let coreBuild = null;
  if (build && build.games >= 3) {
    core = build.key.split('-').map(Number).map((id) => items.find((i) => i.id === id) || { id });
    coreBuild = { games: build.games, winRate: build.winRate, pickRate: build.games / games };
  } else {
    core = items.slice(0, 3);
  }
  const boots = bestOf(e.boots);
  const starter = bestOf(e.starters);
  const runes = bestOf(e.runes, 0.3);
  const spells = bestOf(e.spells);
  const skill = bestOf(e.skills);
  const first = bestOf(e.firstSkills);
  let runePage = null;
  if (runes) {
    const [primary, sub, perks, shards] = runes.key.split('|');
    runePage = {
      primary: Number(primary), sub: Number(sub),
      perks: perks.split(',').map(Number), shards: shards.split(',').map(Number).filter(Boolean),
      winRate: runes.winRate, games: runes.games,
    };
  }
  return {
    games,
    winRate: e.wins / games,
    patch: e.patch,
    builds: topList(e.builds, 8, (k) => ({ ids: k.split('-').map(Number) })),
    keystones: keystoneTables(e, games),
    bootsList: topList(e.boots, 5, (k) => ({ id: Number(k) })),
    starters: topList(e.starters, 5, (k) => ({ items: k.split(',').map(Number) })),
    runePages: topList(e.runes, 8, parseRuneKey),
    spellsList: topList(e.spells, 4, (k) => ({ ids: k.split(',').map(Number) })),
    core: core.map((c) => ({ id: c.id, winRate: c.winRate, pickRate: c.pickRate })),
    coreBuild,
    items,
    boots: boots && { id: Number(boots.key), winRate: boots.winRate, pickRate: boots.games / games },
    starter: starter && { items: starter.key.split(',').map(Number), winRate: starter.winRate },
    runes: runePage,
    spells: spells && { ids: spells.key.split(',').map(Number), winRate: spells.winRate },
    skillOrder: skill && { max: skill.key, first: first ? first.key.split('') : null, winRate: skill.winRate },
  };
}

function comparePatch(a, b) {
  const [a1, a2] = a.split('.').map(Number);
  const [b1, b2] = b.split('.').map(Number);
  return a1 - b1 || a2 - b2;
}

/**
 * Background collector: walks high-elo ladders and pulls their recent ranked
 * games within the API key's rate limit.
 */
class Crawler {
  constructor(api, db, { getSettings, getPatch, log = () => {}, onUpdate = () => {} }) {
    this.api = api;
    this.db = db;
    this.getSettings = getSettings;
    this.getPatch = getPatch;
    this.log = log;
    this.onUpdate = onUpdate;
    this.running = false;
    this.status = { state: 'stopped', processed: 0, lastError: null, queue: 0 };
    this.players = [];
    this.personalPuuid = null;
  }

  setPersonal(puuid) { this.personalPuuid = puuid; }

  start() {
    if (this.running) return;
    this.running = true;
    this.loop().catch((e) => { this.status.lastError = e.message; this.running = false; this.status.state = 'stopped'; this.onUpdate(); });
  }
  stop() { this.running = false; this.status.state = 'stopped'; this.onUpdate(); }

  async loop() {
    while (this.running) {
      const s = this.getSettings();
      if (!s.apiKey) { this.status.state = 'no-key'; this.onUpdate(); await sleep(5000); continue; }
      try {
        if (this.personalPuuid) await this.crawlPersonal(s.platform);
        if (!this.players.length) await this.loadPlayers(s.platforms || [s.platform]);
        const next = this.players.shift();
        if (!next) { await sleep(10000); continue; }
        this.status.state = 'running';
        this.status.queue = this.players.length;
        await this.crawlPlayer(next.platform, next.puuid);
      } catch (e) {
        this.status.lastError = e.message;
        this.log('crawler: ' + e.message);
        this.onUpdate();
        if (e.code === 'BAD_KEY' || e.code === 'NO_KEY') { this.status.state = 'bad-key'; await sleep(30000); } else await sleep(5000);
      }
    }
  }

  async loadPlayers(platforms) {
    const list = [];
    for (const platform of platforms) {
      for (const tier of ['challenger', 'grandmaster', 'master']) {
        try {
          const league = await this.api.league(platform, tier);
          for (const entry of league.entries || []) if (entry.puuid) list.push({ platform, puuid: entry.puuid });
        } catch (e) {
          if (e.code === 'BAD_KEY' || e.code === 'NO_KEY') throw e;
          this.log(`league ${platform} ${tier}: ${e.message}`);
        }
        if (list.length > 1500) break;
      }
    }
    // Shuffle so every region and tier is sampled evenly.
    for (let i = list.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [list[i], list[j]] = [list[j], list[i]];
    }
    this.players = list;
    this.log(`crawler: ${list.length} high-elo players queued`);
  }

  async crawlPlayer(platform, puuid, count = 10) {
    const since = Date.now() - 14 * 24 * 3600 * 1000;
    const ids = await this.api.matchIds(platform, puuid, { count, startTime: since });
    // ARAM games of the same players too (queue 450).
    if (this.getSettings().statsAram !== false) {
      const aram = await this.api.matchIds(platform, puuid, { count: 5, queue: 450, startTime: since }).catch(() => []);
      ids.push(...aram);
    }
    for (const id of ids) {
      if (!this.running) return;
      if (this.db.seenAnywhere(id)) continue;
      const match = await this.api.match(platform, id);
      const patch = patchOf(match.info.gameVersion);
      const current = this.getPatch();
      if (current && patch !== current && !this.isPreviousPatch(patch, current)) {
        this.db.markSeen(patch, id); // too old to describe today's game
        continue;
      }
      const timeline = await this.api.timeline(platform, id);
      if (this.db.addMatch(match, timeline, { personalPuuid: this.personalPuuid })) {
        this.status.processed += 1;
        this.onUpdate();
      }
    }
  }

  isPreviousPatch(patch, current) {
    const [c1, c2] = current.split('.').map(Number);
    const [p1, p2] = patch.split('.').map(Number);
    return (p1 === c1 && p2 === c2 - 1) || (p1 === c1 - 1 && c2 === 1);
  }

  async crawlPersonal(platform) {
    if (this._personalDone === this.personalPuuid) return;
    this._personalDone = this.personalPuuid;
    this.status.state = 'personal';
    this.onUpdate();
    const ids = await this.api.matchIds(platform, this.personalPuuid, { count: 40, queue: 420 });
    ids.push(...await this.api.matchIds(platform, this.personalPuuid, { count: 30, queue: 450 }).catch(() => []));
    for (const id of ids) {
      if (!this.running) return;
      if (this.db.personal.seen.includes(id)) continue;
      const match = await this.api.match(platform, id);
      const timeline = await this.api.timeline(platform, id);
      const me = match.info.participants.find((p) => p.puuid === this.personalPuuid);
      if (me) this.db.addPersonal(match, me, readTimeline(timeline)[me.participantId]);
      if (!this.db.hasSeen(patchOf(match.info.gameVersion), id)) this.db.addMatch(match, timeline, {});
    }
    this.db.save(true);
  }
}

function isAram(info) { return info.queueId === 450 || info.gameMode === 'ARAM' || info.mapId === 12; }

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

module.exports = { StatsDb, Crawler, readTimeline, skillMaxOrder, patchOf, comparePatch, summarize };
