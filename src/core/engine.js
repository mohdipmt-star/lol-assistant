'use strict';
const { tx, joinList, andJoin, bi, setLang } = require('./i18n');
// Ties everything together: watches the client and the game, works out builds
// and counters, and sends one state object to the window.
const { EventEmitter } = require('events');
const { DataDragon } = require('./ddragon');
const { Lcu } = require('./lcu');
const live = require('./liveclient');
const { RiotApi, PLATFORM_NAMES } = require('./riotapi');
const { StatsDb, Crawler } = require('./stats');
const { allStyles, purchasePlan, purchaseOrder, STYLES, STYLE_INFO } = require('./build');
const { nextSkill, skillPath } = require('./skills');
const { Alerts } = require('./alerts');
const counter = require('./counter');
const shop = require('./shop');
const champs = require('./champs');
const { weightsFor } = require('./profile');

const DEFAULT_SETTINGS = {
  apiKey: '',
  platform: 'me1',
  platforms: ['me1', 'euw1', 'kr'],
  collectStats: true,
  autoAccept: false,
  autoRunes: true,
  autoItemSet: true,
  autoSpells: false,
  installPath: '',
  alwaysOnTop: true,
  opacity: 0.95,
  compact: false,
  clickThrough: false,
  playstyle: 'balanced',
  lang: 'ar',
  statsAram: true,
  overlay: true,
  overlaySkill: true,
  overlayAlerts: true,
  overlayPanel: true,
  alertSound: true,
  overlayScale: 1,
  overlayPos: { skill: { x: 41, y: 80 }, alerts: { x: 2, y: 14 }, panel: { x: 2, y: 42 } },
};

const CLIENT_REGIONS = {
  EUW: 'euw1', EUNE: 'eun1', NA: 'na1', KR: 'kr', ME1: 'me1', ME: 'me1', TR: 'tr1', BR: 'br1',
  LA1: 'la1', LA2: 'la2', LAN: 'la1', LAS: 'la2', OC1: 'oc1', OCE: 'oc1', RU: 'ru', JP: 'jp1',
  SG2: 'sg2', TW2: 'tw2', VN2: 'vn2', PH2: 'ph2', TH2: 'th2',
};

const ROLE_NAMES = bi({ TOP: ['توب', 'Top'], JUNGLE: ['جنقل', 'Jungle'], MIDDLE: ['ميد', 'Mid'], BOTTOM: ['بوت', 'Bot'], UTILITY: ['سبورت', 'Support'], ARAM: ['ARAM', 'ARAM'] });

class Engine extends EventEmitter {
  constructor(store) {
    super();
    this.store = store;
    this.settings = { ...DEFAULT_SETTINGS, ...store.read('settings.json', {}) };
    this.history = store.read('history.json', []);
    this.logs = [];
    this.dd = new DataDragon(store, (m) => this.log(m));
    this.lcu = new Lcu({ getInstallPath: () => this.settings.installPath, log: (m) => this.log(m) });
    this.api = new RiotApi(() => this.settings.apiKey);
    this.state = {
      status: 'starting', error: null, patch: null,
      client: { connected: false, phase: 'None', summoner: null },
      champSelect: null, build: null, game: null, lastGame: null, mode: 'sr',
      crawler: null, stats: null,
    };
    this.importedFor = null;
    this.gameRecord = null;
    this.alerts = new Alerts();
    this.lastLive = 0;
    this.mode = 'sr';
    setLang(this.settings.lang);
  }

  /** Switch the shop and statistics between Summoner's Rift and ARAM. */
  setMode(mode) {
    mode = mode === 'aram' ? 'aram' : 'sr';
    if (this.mode === mode) return false;
    this.mode = mode;
    this.dd.setMode(mode);
    this.state.mode = mode;
    this.log('mode ' + mode);
    return true;
  }

  log(msg) {
    const line = `${new Date().toLocaleTimeString()} ${msg}`;
    this.logs.push(line);
    if (this.logs.length > 200) this.logs.shift();
  }

  async start() {
    try {
      await this.dd.load();
      this.dd.setLang(this.settings.lang);
      this.state.patch = this.dd.version;
      this.state.status = 'ready';
    } catch (e) {
      this.state.status = 'error';
      this.state.error = e.message;
      this.emitState();
      setTimeout(() => this.start(), 30000);
      return;
    }
    this.db = new StatsDb(this.store, this.dd);
    this.crawler = new Crawler(this.api, this.db, {
      getSettings: () => this.settings,
      getPatch: () => this.dd.patch,
      log: (m) => this.log(m),
      onUpdate: () => this.throttledEmit(),
    });
    if (this.settings.collectStats) this.crawler.start();
    this.emitState();
    this.tick();
    // A new patch brings new items and numbers: check for it regularly.
    this.patchTimer = setInterval(() => this.refreshData().catch(() => {}), 30 * 60 * 1000);
  }

  async refreshData() {
    const before = this.dd.version;
    await this.dd.load();
    this.state.patch = this.dd.version;
    if (before !== this.dd.version) {
      this.log(`new patch ${this.dd.version}`);
      this.state.build = null;
      this.importedFor = null;
    }
    this.emitState();
    return { before, after: this.dd.version, changed: before !== this.dd.version };
  }

  async tick() {
    try {
      await this.pollClient();
      await this.pollGame();
    } catch (e) {
      this.log('tick: ' + e.message);
    }
    this.emitState();
    const inGame = this.state.game && this.state.game.active;
    setTimeout(() => this.tick(), inGame ? 1500 : 2000);
  }

  async pollClient() {
    const was = this.state.client.connected;
    const ok = await this.lcu.connect();
    this.state.client.connected = ok;
    if (!ok) { this.state.client.phase = 'None'; return; }
    if (!was) {
      const s = await this.lcu.summoner().catch(() => null);
      this.state.client.summoner = s && { name: s.gameName || s.displayName, tag: s.tagLine, puuid: s.puuid, id: s.summonerId, level: s.summonerLevel, icon: s.profileIconId };
      const region = await this.lcu.region().catch(() => null);
      const platform = region && CLIENT_REGIONS[String(region.region || '').toUpperCase()];
      if (platform && !this.settings.platformLocked) {
        this.settings.platform = platform;
        if (!this.settings.platforms.includes(platform)) this.settings.platforms.unshift(platform);
        this.saveSettings();
      }
      if (s && s.puuid && this.crawler) this.crawler.setPersonal(s.puuid);
      this.log('client connected');
    }
    const phase = await this.lcu.phase().catch(() => 'None');
    const prev = this.state.client.phase;
    this.state.client.phase = phase;
    if (phase === 'ReadyCheck' && this.settings.autoAccept) await this.lcu.acceptReadyCheck().catch(() => {});
    if (['Lobby', 'Matchmaking', 'ReadyCheck', 'ChampSelect', 'InProgress', 'GameStart'].includes(phase) && phase !== prev) {
      this.setMode(await this.lcu.gameMode().catch(() => this.mode));
    }
    if (phase === 'ChampSelect') await this.handleChampSelect();
    else if (prev === 'ChampSelect') this.state.champSelect = null;
    if (phase === 'EndOfGame' && this.gameRecord) await this.finishGame();
  }

  async handleChampSelect() {
    const s = await this.lcu.champSelect();
    if (!s) return;
    const meCell = (s.myTeam || []).find((p) => p.cellId === s.localPlayerCellId);
    if (!meCell) return;
    const champKey = meCell.championId || meCell.championPickIntent;
    const aram = this.mode === 'aram';
    const role = aram ? 'ARAM' : (meCell.assignedPosition || '').toUpperCase() || null;
    const enemies = (s.theirTeam || []).map((p) => p.championId).filter(Boolean).map((k) => this.dd.champion(k)).filter(Boolean);
    const allies = (s.myTeam || []).filter((p) => p !== meCell).map((p) => p.championId || p.championPickIntent).filter(Boolean).map((k) => this.dd.champion(k)).filter(Boolean);
    const locked = !!meCell.championId;
    this.state.champSelect = {
      role, roleName: ROLE_NAMES[role] || tx('غير محدد', 'Any'), locked,
      allies: allies.map(champView),
      enemies: enemies.map(champView),
      enemyAnalysis: enemies.length ? this.compAnalysis(enemies) : null,
      allyAnalysis: this.compAnalysis([...allies, ...(this.dd.champion(champKey || 0) ? [this.dd.champion(champKey)] : [])].filter(Boolean)),
      mode: this.mode,
      bench: aram ? this.benchView(s, champKey, allies) : null,
    };
    if (!champKey) return;
    const champion = this.dd.champion(champKey);
    if (!champion) return;
    // Your own rune page in the client (not one we put there): the build follows it.
    const page = await this.lcu.currentRunePage().catch(() => null);
    if (page && !page.ours && this.lastClientPage !== page.keystone && this.builds) {
      const offered = Object.values(this.builds).some((b) => b.runes && b.runes.perks[0] && b.runes.perks[0].id === page.keystone);
      this.customRunes = offered ? null : page;
    }
    if (page && !page.ours) this.lastClientPage = page.keystone;
    const custom = this.customRunes && !this.customRunes.ours ? this.customRunes : null;
    const key = `${champKey}:${role}:${custom ? custom.keystone : ''}`;
    if (!this.state.build || this.state.build.key !== key || this.forceRebuild) {
      this.forceRebuild = false;
      const riotRunes = await this.lcu.recommendedRunes(champKey, role).catch(() => null);
      this.state.build = this.makeBuild(champion, role, riotRunes, custom);
      this.state.build.key = key;
      for (const b of Object.values(this.builds)) b.key = key;
    }
    // The pre-game counter picks depend on the enemy picks seen so far.
    if (enemies.length) {
      const rec = this.counterFor(champion, role, enemies.map((c) => ({ champion: c, items: [] })), [], 0);
      this.state.champSelect.counters = rec.items.slice(0, 4);
      // Situational items after the fixed core, for the enemies picked so far.
      this.state.champSelect.situational = shop.situational(this.dd, this.planOf(this.state.build), rec, [], 0, rec.enemies, 5);
    }
    if (locked && this.importedFor !== key) {
      this.importedFor = key;
      await this.autoImport().catch((e) => this.log('import: ' + e.message));
    }
  }

  /** ARAM: the champions on the bench (and yours), best first, so you know what to swap to. */
  benchView(s, myKey, allies) {
    const keys = (s.benchChampions || []).map((b) => b.championId).filter(Boolean);
    if (myKey) keys.unshift(myKey);
    const total = this.db ? this.db.summary(this.dd.patch).aramMatches : 0;
    const rows = [...new Set(keys)].map((k) => {
      const c = this.dd.champion(k);
      if (!c) return null;
      const st = this.db ? this.db.championStats(c.key, 'ARAM', this.dd.patch) : null;
      const wr = st && st.games >= 15 ? st.winRate : null;
      // No statistics yet: judge from what the team lacks.
      const arch = champs.archetypeFor(c, 'ARAM');
      const fit = this.teamNeed(allies, arch);
      return { ...champView(c), mine: c.key === Number(myKey), winRate: wr, games: st ? st.games : 0, pickRate: st && total ? st.games / total : null, archetype: champs.ARCHETYPES[arch].label, need: fit.text, score: (wr !== null ? wr : 0.5) + fit.bonus };
    }).filter(Boolean);
    rows.sort((a, b) => b.score - a.score);
    if (rows.length) rows[0].best = true;
    return rows;
  }

  teamNeed(allies, arch) {
    const archs = allies.map((c) => champs.archetypeFor(c, 'ARAM'));
    const has = (...a) => archs.some((x) => a.includes(x));
    const ad = allies.filter((c) => champs.adShare(c) >= 0.5).length;
    if (arch === 'tank' && !has('tank')) return { bonus: 0.04, text: tx('فريقك ما فيه دبابة', 'Your team has no tank') };
    if (['enchanter', 'apsupport'].includes(arch) && !has('enchanter', 'apsupport')) return { bonus: 0.02, text: tx('فريقك ما فيه داعم', 'Your team has no support') };
    if (['mage', 'battlemage', 'apassassin'].includes(arch) && ad >= 3) return { bonus: 0.03, text: tx('فريقك ضرره فيزيائي: يحتاج ضرر سحري', 'Team is all physical: needs magic damage') };
    if (['marksman', 'fighter', 'adassassin', 'onhit'].includes(arch) && allies.length - ad >= 3) return { bonus: 0.03, text: tx('فريقك ضرره سحري: يحتاج ضرر فيزيائي', 'Team is all magic: needs physical damage') };
    if (arch === 'mage' && !has('mage')) return { bonus: 0.01, text: tx('ضرر من بعيد مفيد في ARAM', 'Ranged damage is strong in ARAM') };
    return { bonus: 0, text: '' };
  }

  compAnalysis(enemies) {
    const analyzed = counter.analyzeEnemies(this.dd, enemies.map((c) => ({ champion: c, items: [] })));
    const t = counter.teamThreats(analyzed);
    return {
      physical: Math.round(t.physical * 100),
      magic: Math.round(t.magic * 100),
      healing: Math.round(t.healing * 100),
      shielding: Math.round(t.shielding * 100),
      cc: Math.round(t.cc * 100),
      tanks: t.tanks,
      assassins: analyzed.filter((e) => ['adassassin', 'apassassin'].includes(e.archetype)).map((e) => e.champion.name),
    };
  }

  /** Builds for all three styles; the chosen style is the active build. */
  makeBuild(champion, role, riotRunes, customRunes = null) {
    const stats = this.db ? this.db.championStats(champion.key, role, this.dd.patch) : null;
    const personal = this.db ? this.db.personalStats(champion.key, this.mode) : null;
    if (stats && this.db) {
      const sum = this.db.summary(this.dd.patch);
      const total = role === 'ARAM' ? sum.aramMatches : sum.matches;
      if (total) stats.pickRate = Math.min(1, stats.games / total);
    }
    const builds = allStyles(this.dd, champion, role, { stats, personal, riotRunes, customRunes });
    for (const b of Object.values(builds)) {
      b.key = `${champion.key}:${role}`;
      b.mode = this.mode;
      b.skillPath = skillPath(b.skillOrder);
      b.customRunes = !!customRunes;
      b.roleName = ROLE_NAMES[role] || '';
      b.plan = purchasePlan(b);
      b.purchaseOrder = purchaseOrder(this.dd, b);
      b.pickRate = stats && stats.pickRate;
      b.runeOptions = null;
    }
    // The keystone of each style, as cards to pick from.
    const opts = Object.entries(builds).map(([k, b]) => b.runes && { style: k, styleName: STYLES[k], keystone: b.runes.perks[0], source: b.runes.source, winRate: b.runes.winRate });
    for (const b of Object.values(builds)) b.runeOptions = opts.filter(Boolean);
    this.builds = builds;
    return builds[this.resolveStyle()] || builds.balanced;
  }

  /** 'auto' picks a style from the enemy team, and in game from the gold difference. */
  resolveStyle() {
    const chosen = this.settings.playstyle;
    if (chosen !== 'auto') { this.autoReason = null; return STYLES[chosen] ? chosen : 'balanced'; }
    const g = this.state.game;
    if (g && g.active && g.teamGold) {
      if (g.teamGold.diff <= -2500) { this.autoReason = tx('فريقك متأخر بالذهب: دفاعي', 'Your team is behind in gold: defensive'); return 'defensive'; }
      if (g.teamGold.diff >= 2500) { this.autoReason = tx('فريقك متقدم بالذهب: هجومي', 'Your team is ahead in gold: aggressive'); return 'aggressive'; }
    }
    const a = this.state.champSelect && this.state.champSelect.enemyAnalysis;
    if (a) {
      if (a.assassins.length >= 2 || a.cc >= 70) { this.autoReason = tx('العدو فيه قتلة أو شل حركة كثير: دفاعي', 'Enemy has assassins or lots of CC: defensive'); return 'defensive'; }
      if (a.healing >= 55 || a.tanks === 0) { this.autoReason = tx('العدو هش أو يعتمد على العلاج: هجومي', 'Enemy is squishy or relies on healing: aggressive'); return 'aggressive'; }
    }
    this.autoReason = tx('ما فيه سبب للتغيير: الأشهر', 'No reason to change: standard');
    return 'balanced';
  }

  /** Switch between aggressive / balanced / defensive. */
  async setStyle(style) {
    if (!STYLES[style] && style !== 'auto') throw new Error(tx('أسلوب غير معروف', 'Unknown style'));
    this.settings.playstyle = style;
    this.saveSettings();
    // Choosing a style here means using its runes again, not your own page.
    if (this.customRunes && this.state.build && this.state.build.customRunes) {
      this.customRunes = null;
      this.lastClientPage = null;
      this.state.build.key = '';
    }
    if (this.builds) this.state.build = this.builds[this.resolveStyle()];
    // Already locked in champion select: put the new runes and items in right away.
    if (this.state.client.phase === 'ChampSelect' && this.state.champSelect && this.state.champSelect.locked) {
      await this.autoImport().catch((e) => this.log('import: ' + e.message));
    }
    this.emitState();
    return style;
  }

  async autoImport() {
    const b = this.state.build;
    if (!b) return;
    // Never overwrite a rune page you picked yourself.
    if (this.settings.autoRunes && b.runes && !b.customRunes) await this.importRunes();
    if (this.settings.autoItemSet) await this.importItemSet();
    if (this.settings.autoSpells && b.spells && b.spells.ids.length === 2) await this.lcu.setSpells(b.spells.ids[0], b.spells.ids[1]).catch(() => {});
  }

  async importRunes() {
    const b = this.state.build;
    if (!b || !b.runes) throw new Error(tx('لا توجد رونات', 'No runes'));
    await this.lcu.setRunes(b.runes.raw, b.champion.name);
    this.log('runes imported');
    return true;
  }

  async importItemSet() {
    const b = this.state.build;
    const s = this.state.client.summoner;
    if (!b || !s) throw new Error(tx('العميل غير متصل', 'Client not connected'));
    const blocks = [
      { type: tx('البداية', 'Starting items'), items: b.starter.items.map((i) => i.id) },
      { type: tx('البناء الأساسي بالترتيب', 'Core build in order'), items: [b.boots && b.boots.id, ...b.core.map((i) => i.id)].filter(Boolean) },
      { type: tx('أغراض حسب الحاجة', 'Situational items'), items: b.situational.map((i) => i.id) },
    ];
    await this.lcu.setItemSet(s.id, b.champion.key, b.champion.name + (b.role === 'ARAM' ? ' ARAM' : ''), blocks, b.role === 'ARAM' ? 12 : 11);
    this.log('item set imported');
    return true;
  }

  async setSpells() {
    const b = this.state.build;
    if (!b || !b.spells) throw new Error(tx('لا توجد تعويذات', 'No summoner spells'));
    await this.lcu.setSpells(b.spells.ids[0], b.spells.ids[1]);
    return true;
  }

  evidenceFor(enemies) {
    if (!this.db) return null;
    const top = enemies.slice().sort((a, b) => (b.kills - b.deaths) - (a.kills - a.deaths)).slice(0, 3);
    const tables = top.map((e) => ({ name: e.champion.name, vs: this.db.itemsVs(e.champion.key, this.dd.patch, this.mode) }));
    return (itemId) => {
      let bonus = 0;
      let text = null;
      for (const t of tables) {
        const v = t.vs[itemId];
        if (v && v.delta > 0.01) {
          bonus += Math.min(0.25, v.delta * 4);
          if (!text) text = tx(`إحصائيًا يرفع الفوز ${(v.delta * 100).toFixed(1)}% ضد ${t.name}`, `Stats: +${(v.delta * 100).toFixed(1)}% win rate vs ${t.name}`);
        }
      }
      return bonus ? { bonus, text } : null;
    };
  }

  meFor(champion, role, myItems = []) {
    const arch = champs.archetypeFor(champion, role);
    const b = this.state.build;
    const weights = b && b.champion.key === champion.key ? b.weights : weightsFor(arch);
    return {
      champion, archetype: arch, weights, items: myItems, style: this.resolveStyle(),
      damage: champs.adShare(champion) >= 0.5 ? 'physical' : 'magic',
    };
  }

  counterFor(champion, role, enemies, myItems, minutes) {
    return counter.recommend(this.dd, this.meFor(champion, role, myItems), enemies, { gameMinutes: minutes, evidence: this.evidenceFor(enemies) });
  }

  async pollGame() {
    const phase = this.state.client.phase;
    // Without the client we still try the game (e.g. client closed or not found).
    if (this.state.client.connected && !['InProgress', 'Reconnect', 'GameStart'].includes(phase)) {
      if (this.state.game && this.state.game.active) this.endLive();
      return;
    }
    const data = await live.allGameData();
    if (!data) {
      if (this.state.game && this.state.game.active && Date.now() - this.lastLive > 8000) this.endLive();
      return;
    }
    this.lastLive = Date.now();
    const g = live.parse(this.dd, data);
    if (!g.me || !g.me.champion) return;
    const modeChanged = this.setMode(g.gameMode === 'ARAM' ? 'aram' : 'sr');
    const role = this.mode === 'aram' ? 'ARAM' : g.me.position || (this.state.build && this.state.build.role) || null;
    // In game the real rune page is known: the core build is fixed to it for the whole game.
    const liveKs = g.runes && g.runes.keystone;
    const buildKs = this.state.build && this.state.build.runes && this.state.build.runes.perks[0] && this.state.build.runes.perks[0].id;
    const runesDiffer = liveKs && buildKs !== liveKs && !this.liveRunesUsed;
    if (this.forceRebuild || modeChanged || runesDiffer || !this.state.build || this.state.build.champion.key !== g.me.champion.key || this.state.build.mode !== this.mode) {
      const keepStats = this.state.build && this.state.build.champion.key === g.me.champion.key;
      this.state.build = this.makeBuild(g.me.champion, role, null, liveKs && (runesDiffer || !keepStats) ? g.runes : null);
      if (liveKs) this.liveRunesUsed = true;
      this.forceRebuild = false;
    }
    const minutes = g.gameTime / 60;
    // Auto style can change during the game as the gold difference moves.
    if (this.builds) {
      const st = this.resolveStyle();
      if (this.state.build && this.state.build.style !== st && this.builds[st]) this.state.build = this.builds[st];
    }
    const rec = this.counterFor(g.me.champion, role, g.enemies, g.me.items, minutes);
    const shopState = this.shopView(g, rec, role, minutes);
    const next = this.nextTarget(shopState);
    const purchase = next ? counter.nextPurchase(this.dd, next.id, g.me.items, g.gold) : null;
    const levels = { Q: g.abilities.Q.level, W: g.abilities.W.level, E: g.abilities.E.level, R: g.abilities.R.level };
    const order = this.state.build && this.state.build.skillOrder;
    const ns = nextSkill(order, levels, g.level);
    const skill = ns && { ...ns, name: g.abilities[ns.key].name, generic: !!(order && order.generic), levels };
    this.alerts.update(this, g, rec, next && { ...next, purchase }, skill, shopState);
    this.state.game = {
      skill,
      alerts: this.alerts.recent(),
      style: this.resolveStyle(),
      autoReason: this.autoReason,
      active: true,
      time: g.gameTime,
      gold: g.gold,
      level: g.level,
      mode: g.gameMode,
      me: { champion: champView(g.me.champion), items: g.me.items.map((id) => this.itemView(id)).filter(Boolean), kills: g.me.kills, deaths: g.me.deaths, assists: g.me.assists, cs: g.me.cs },
      threats: rec.activeThreats.map((t) => ({ ...t, level: Math.round(t.level * 100) })),
      damageSplit: { physical: Math.round(rec.threats.physical * 100), magic: Math.round(rec.threats.magic * 100) },
      counters: rec.items,
      boots: rec.boots,
      next: next && { ...next, purchase },
      mostDangerous: rec.mostDangerous && enemyView(this, rec.mostDangerous),
      ...shopState,
      enemies: rec.enemies.map((e) => enemyView(this, e)),
    };
    this.recordGame(g, rec);
  }

  /** Shopping list, swaps, team gold and one card per enemy. */
  shopView(g, rec, role, minutes) {
    const dd = this.dd;
    const me = this.meFor(g.me.champion, role, g.me.items);
    const b = this.state.build;
    const myValue = shop.itemsValue(dd, g.me.items);
    const team = myValue + g.allies.reduce((a, p) => a + shop.itemsValue(dd, p.items), 0);
    const enemy = g.enemies.reduce((a, p) => a + shop.itemsValue(dd, p.items), 0);
    const owned = new Set(g.me.items.map((i) => dd.canonicalId(i)));
    const plan = this.planOf(b);
    const core = shop.coreSteps(dd, plan, g.me.items, g.gold);
    const coreDone = core.every((c) => c.done);
    const sit = shop.situational(dd, plan, rec, g.me.items, g.gold, rec.enemies);
    return {
      teamGold: { team, enemy, diff: team - enemy },
      enemyCards: shop.enemyCards(dd, me, rec.enemies, myValue, g.level, owned),
      core, coreDone,
      situational: sit,
      rush: shop.rushComponent(dd, me, sit, coreDone, g.me.items),
      priority: shop.buyPriority(core, sit),
      swaps: shop.swaps(dd, rec, g.me.items, me.weights, minutes),
    };
  }

  planOf(b) {
    return {
      core: b ? b.core.map((i) => i.id) : [],
      boots: b && b.boots ? b.boots.id : null,
      situational: b ? b.situational.map((i) => i.id) : [],
      statsBased: !!(b && b.stats && b.stats.games >= 15),
    };
  }

  /** Next item to aim for: the core build in its order, then the best situational item. */
  nextTarget(sh) {
    const c = sh.core.find((x) => !x.done);
    if (c) return { id: c.id, name: c.name, image: c.image, why: tx(`${c.slot} من البِلد الأساسي`, `${c.slot} of the core build`) };
    const s = sh.situational[0];
    if (s) return { id: s.id, name: s.name, image: s.image, why: s.reason };
    return null;
  }

  itemView(id) {
    const it = this.dd.item(id);
    return it ? { id: it.id, name: it.name, image: it.image, kind: it.kind } : null;
  }

  // Post-game summary: what was suggested, when, and what you bought.
  recordGame(g, rec) {
    if (!this.gameRecord) {
      this.gameRecord = {
        start: Date.now(), champion: champView(g.me.champion), role: g.me.position,
        suggested: {}, bought: {}, final: [], enemies: g.enemies.map((e) => champView(e.champion)), kda: null,
      };
    }
    const r = this.gameRecord;
    const t = Math.round(g.gameTime);
    for (const c of rec.items.slice(0, 3)) if (!r.suggested[c.id]) r.suggested[c.id] = { t, name: c.name, image: c.image, reason: c.reasons[0] };
    for (const id of g.me.items) {
      const cid = this.dd.canonicalId(id);
      if (!r.bought[cid] && (this.dd.isLegendary(cid) || this.dd.isBoots(cid))) {
        const it = this.dd.item(cid);
        r.bought[cid] = { t, name: it.name, image: it.image };
      }
    }
    r.final = g.me.items;
    r.kda = { k: g.me.kills, d: g.me.deaths, a: g.me.assists, cs: g.me.cs };
    r.duration = t;
  }

  endLive() {
    if (this.state.game) this.state.game.active = false;
    this.liveRunesUsed = false;
    this.customRunes = null;
    this.lastClientPage = null;
    this.alerts.reset();
    if (this.gameRecord && !this.state.client.connected) this.finishGame().catch(() => {});
  }

  async finishGame() {
    const r = this.gameRecord;
    if (!r) return;
    this.gameRecord = null;
    let win = null;
    const eog = await this.lcu.endOfGame().catch(() => null);
    if (eog && eog.teams) {
      const myTeam = eog.teams.find((t) => t.isPlayerTeam);
      if (myTeam) win = !!myTeam.isWinningTeam;
    }
    const suggestedIds = Object.keys(r.suggested).map(Number);
    const boughtIds = Object.keys(r.bought).map(Number);
    const followed = suggestedIds.filter((id) => boughtIds.includes(id));
    const summary = {
      id: r.start, date: new Date(r.start).toISOString(), champion: r.champion, role: r.role, win,
      duration: r.duration, kda: r.kda, enemies: r.enemies,
      suggested: suggestedIds.map((id) => ({ id, ...r.suggested[id], boughtAt: r.bought[id] ? r.bought[id].t : null })),
      bought: boughtIds.map((id) => ({ id, ...r.bought[id], wasSuggested: suggestedIds.includes(id) })),
      followRate: suggestedIds.length ? Math.round((followed.length / suggestedIds.length) * 100) : null,
      tips: [],
    };
    for (const s of summary.suggested) {
      if (s.boughtAt === null) summary.tips.push(tx(`ما اشتريت ${s.name} مع أنه انقترح بالدقيقة ${Math.floor(s.t / 60)}: ${s.reason}`, `You did not buy ${s.name}, suggested at minute ${Math.floor(s.t / 60)}: ${s.reason}`));
      else if (s.boughtAt - s.t > 480) summary.tips.push(tx(`اشتريت ${s.name} متأخر ${Math.round((s.boughtAt - s.t) / 60)} دقائق بعد الاقتراح`, `You bought ${s.name} ${Math.round((s.boughtAt - s.t) / 60)} minutes after it was suggested`));
    }
    this.history.unshift(summary);
    this.history = this.history.slice(0, 50);
    this.store.write('history.json', this.history);
    this.state.lastGame = summary;
    this.emitState();
  }

  saveSettings() { this.store.write('settings.json', this.settings); }

  updateSettings(patch) {
    const before = { ...this.settings };
    Object.assign(this.settings, patch);
    if (patch.platform) this.settings.platformLocked = true;
    if (patch.lang && patch.lang !== before.lang) this.changeLang(patch.lang);
    this.saveSettings();
    if (this.crawler) {
      if (!this.settings.collectStats) this.crawler.stop();
      else if (patch.apiKey !== undefined || patch.collectStats || (patch.platforms && String(patch.platforms) !== String(before.platforms))) {
        this.crawler.players = [];
        this.crawler.start();
      }
    }
    this.emitState();
    return this.settings;
  }

  /** Arabic / English: names, reasons and builds are made again in the new language. */
  changeLang(lang) {
    setLang(lang);
    this.dd.setLang(lang);
    const b = this.state.build;
    const busy = this.state.client.phase === 'ChampSelect' || (this.state.game && this.state.game.active);
    if (b && !busy) this.state.build = this.makeBuild(this.dd.champion(b.champion.key), b.role, null, null);
    else this.forceRebuild = true;
  }

  throttledEmit() {
    if (this._emitTimer) return;
    this._emitTimer = setTimeout(() => { this._emitTimer = null; this.emitState(); }, 1000);
  }

  overlayState() {
    const g = this.state.game;
    const s = this.settings;
    return {
      active: !!(g && g.active),
      settings: { overlaySkill: s.overlaySkill, overlayAlerts: s.overlayAlerts, overlayPanel: s.overlayPanel, alertSound: s.alertSound, overlayPos: s.overlayPos, overlayScale: s.overlayScale },
      skill: g && g.active ? g.skill : null,
      alerts: g && g.active ? this.alerts.recent(9000) : [],
      next: g && g.active ? g.next : null,
      gold: g && g.active ? g.gold : 0,
      critical: g && g.active ? g.counters.filter((c) => c.important).slice(0, 3) : [],
      style: STYLES[s.playstyle],
      lang: s.lang === 'en' ? 'en' : 'ar',
    };
  }

  emitState() {
    this.emit('overlay', this.overlayState());
    if (this.crawler) {
      this.state.crawler = { ...this.crawler.status, keyError: this.api.keyError };
      this.state.stats = this.db.summary(this.dd.patch);
    }
    this.emit('state', this.publicState());
  }

  publicState() {
    const s = { ...this.state };
    if (s.build) { const { weights, ...rest } = s.build; s.build = rest; }
    if (this.builds) {
      s.styles = Object.fromEntries(Object.entries(this.builds).map(([k, b]) => {
        const { weights, ...rest } = b;
        return [k, rest];
      }));
    }
    s.styleNames = { ...STYLES };
    s.styleInfo = { ...STYLE_INFO };
    s.styleChoice = this.settings.playstyle;
    s.autoReason = this.autoReason || null;
    return {
      ...s,
      settings: { ...this.settings, apiKey: this.settings.apiKey ? '••••' + this.settings.apiKey.slice(-4) : '' },
      hasKey: !!this.settings.apiKey,
      platforms: PLATFORM_NAMES,
    };
  }

  /** Build for any champion, chosen by hand in the window. */
  lookup(championKey, role) {
    const c = this.dd.champion(championKey);
    if (!c) return null;
    // Looking up an ARAM build outside a game switches the shop to ARAM, and back.
    if (!(this.state.game && this.state.game.active) && this.state.client.phase !== 'ChampSelect') this.setMode(role === 'ARAM' ? 'aram' : 'sr');
    this.state.build = this.makeBuild(c, role || null, null);
    this.emitState();
    return true;
  }

  championList() {
    return Object.values(this.dd.champions).map(champView).sort((a, b) => a.name.localeCompare(b.name, 'ar'));
  }
}

function champView(c) { return c && { key: c.key, id: c.id, name: c.name, image: c.image }; }
function enemyView(engine, e) {
  return {
    champion: champView(e.champion), kills: e.kills, deaths: e.deaths, assists: e.assists,
    threat: Math.round(e.threat * 100), physical: Math.round(e.physical * 100), archetype: champs.ARCHETYPES[e.archetype].label,
    items: e.items.map((id) => engine.itemView(id)).filter(Boolean),
  };
}

module.exports = { Engine, DEFAULT_SETTINGS };
