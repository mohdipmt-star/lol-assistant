'use strict';
// Tests without the game: real patch data from fixtures, a fake League client
// and a fake in-game API. Run: npm test
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const loadDD = require('./load');
const { recommend, nextPurchase } = require('../src/core/counter');
const { bestBuild } = require('../src/core/build');
const { StatsDb, skillMaxOrder } = require('../src/core/stats');
const { Store } = require('../src/core/store');
const champs = require('../src/core/champs');
const { weightsFor } = require('../src/core/profile');
const { newer } = require('../src/core/updater');

let failures = 0;
async function test(name, fn) {
  try { await fn(); console.log('✔', name); } catch (e) { failures += 1; console.log('✘', name, '\n  ', e.stack); }
}

const dd = loadDD();
const C = (id) => dd.championsById[id.toLowerCase()];
const byName = (en) => Object.values(dd.items).find((i) => i.nameEn === en).id;
function rec(me, role, enemies, items = []) {
  const ch = C(me);
  const arch = champs.archetypeFor(ch, role);
  return recommend(dd, { champion: ch, archetype: arch, weights: weightsFor(arch), items }, enemies.map(([id, it, k = 0, d = 0]) => ({ champion: C(id), items: it, kills: k, deaths: d })));
}
const names = (r) => r.items.map((i) => dd.items[i.id].nameEn);

(async () => {
  await test('item data is read from the patch', () => {
    const ie = dd.items[byName('Infinity Edge')];
    assert.equal(ie.kind, 'legendary');
    assert.equal(ie.stats.ad, 75);
    assert.equal(ie.stats.crit, 25);
    assert.ok(dd.items[byName('Mortal Reminder')].flags.antiheal);
    assert.ok(dd.items[byName("Randuin's Omen")].flags.antiCrit);
    assert.ok(dd.isBoots(byName("Mercury's Treads")));
    assert.ok(/[؀-ۿ]/.test(ie.name), 'Arabic item name');
    assert.ok(dd.legendaries().length > 80);
  });

  await test('marksman vs healing and burst gets anti-heal and survival', () => {
    const n = names(rec('Jinx', 'BOTTOM', [['Soraka', []], ['Zed', [6692, 3142], 7, 1], ['Aatrox', [6610], 3, 2], ['Lulu', []], ['Caitlyn', [3031]]]));
    assert.ok(n.includes('Mortal Reminder'), n.join());
    assert.ok(n.includes('Guardian Angel') || n.includes('Immortal Shieldbow'), n.join());
    assert.ok(!n.some((x) => ['Morellonomicon', 'Thornmail'].includes(x)), 'no AP or tank items for Jinx');
  });

  await test('tank vs crit attackers gets Randuin and Frozen Heart', () => {
    const n = names(rec('Malphite', 'TOP', [['Yasuo', [3031, 3046], 5, 1], ['Jinx', [3031], 3, 1], ['Talon', []], ['Thresh', []], ['Garen', []]]));
    assert.equal(n[0], "Randuin's Omen");
    assert.ok(n.includes('Frozen Heart'));
  });

  await test('mage vs healers gets Morellonomicon, never AD items', () => {
    const r = rec('Ahri', 'MIDDLE', [['Leona', []], ['Vladimir', [4633], 5, 1], ['Darius', [3078]], ['Malphite', [3075]], ['Kaisa', []]]);
    const n = names(r);
    assert.equal(n[0], 'Morellonomicon');
    for (const id of r.items.map((i) => i.id)) assert.ok(!(dd.items[id].stats.ad && !dd.items[id].stats.ap), 'AD item for Ahri');
    assert.equal(dd.items[r.boots.id].nameEn, "Mercury's Treads");
  });

  await test('owned items and unique passives are not recommended twice', () => {
    const r = rec('Jinx', 'BOTTOM', [['Soraka', []], ['Zed', [6692], 7, 1], ['Aatrox', []], ['Lulu', []], ['Caitlyn', []]], [byName('Mortal Reminder'), byName('Guardian Angel')]);
    const n = names(r);
    assert.ok(!n.includes('Mortal Reminder') && !n.includes('Guardian Angel'));
    assert.ok(!n.includes("Lord Dominik's Regards"), 'Last Whisper items do not stack');
  });

  await test('next purchase uses owned components and your gold', () => {
    const ie = byName('Infinity Edge');
    const full = nextPurchase(dd, ie, [], 5000);
    assert.ok(full.complete);
    const part = nextPurchase(dd, ie, [1038], 1400);
    assert.ok(!part.complete && part.buyNow && part.buyNow.cost <= 1400);
    assert.ok(part.cost < dd.items[ie].gold, 'B.F. Sword counts toward the price');
  });

  await test('fallback build works for every champion', () => {
    for (const c of Object.values(dd.champions)) {
      const b = bestBuild(dd, c, null);
      assert.equal(b.core.length, 3, c.id);
      assert.ok(b.boots, c.id + ' boots');
      assert.ok(b.runes && b.runes.perks.length === 6, c.id + ' runes');
      assert.ok(b.starter.items.length, c.id + ' starter');
    }
  });

  await test('skill order is read from level-ups', () => {
    assert.equal(skillMaxOrder('QWEQQRQQWRWWWEEREE'.split('')), 'Q>W>E');
  });

  await test('match statistics produce a real build', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-'));
    const db = new StatsDb(new Store(dir), dd);
    const ie = byName('Infinity Edge'); const rfc = byName('Rapid Firecannon'); const ldr = byName("Lord Dominik's Regards");
    const yt = byName('Yun Tal Wildarrows'); const bers = byName("Berserker's Greaves");
    for (let m = 0; m < 40; m++) {
      const participants = [];
      for (let i = 1; i <= 10; i++) {
        const isJinx = i === 1;
        participants.push({
          participantId: i, puuid: `p${i}`, teamId: i <= 5 ? 100 : 200, win: i <= 5 ? m % 3 !== 0 : m % 3 === 0,
          championId: isJinx ? C('Jinx').key : C(['Garen', 'Ahri', 'LeeSin', 'Thresh', 'Zed', 'Lux', 'Vi', 'Caitlyn', 'Leona'][i - 2]).key,
          teamPosition: isJinx ? 'BOTTOM' : 'TOP',
          item0: yt, item1: ie, item2: rfc, item3: m % 2 ? ldr : 0, item4: bers, item5: 0,
          summoner1Id: 4, summoner2Id: 7,
          perks: { statPerks: { offense: 5005, flex: 5008, defense: 5011 }, styles: [{ style: 8000, selections: [{ perk: 8008 }, { perk: 9111 }, { perk: 9104 }, { perk: 8014 }] }, { style: 8300, selections: [{ perk: 8345 }, { perk: 8347 }] }] },
        });
      }
      const events = [
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: 1055, timestamp: 10000 },
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: 2003, timestamp: 11000 },
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: yt, timestamp: 500000 },
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: ie, timestamp: 900000 },
        { type: 'ITEM_PURCHASED', participantId: 1, itemId: rfc, timestamp: 1200000 },
        ...'QWEQQRQQWRWWWEEREE'.split('').map((s, i) => ({ type: 'SKILL_LEVEL_UP', participantId: 1, skillSlot: { Q: 1, W: 2, E: 3, R: 4 }[s], timestamp: i * 60000 })),
      ];
      db.addMatch({ metadata: { matchId: `ME1_${m}` }, info: { gameVersion: '16.24.700.1', gameDuration: 1800, participants } }, { info: { frames: [{ events }] } }, { personalPuuid: 'p1' });
    }
    db.save(true);
    const s = db.championStats(C('Jinx').key, 'BOTTOM', '16.24');
    assert.equal(s.games, 40);
    assert.deepEqual(s.core.map((c) => c.id), [yt, ie, rfc]);
    assert.equal(s.boots.id, bers);
    assert.deepEqual(s.starter.items, [1055, 2003]);
    assert.equal(s.runes.perks[0], 8008);
    assert.equal(s.skillOrder.max, 'Q>W>E');
    const b = bestBuild(dd, C('Jinx'), 'BOTTOM', { stats: s, personal: db.personalStats(C('Jinx').key) });
    assert.equal(b.confidence, 'low');
    assert.equal(b.core[0].id, yt);
    assert.ok(b.personal && b.personal.games === 40);
    assert.ok(Object.keys(db.itemsVs(C('Zed').key, '16.24')).length > 0, 'items vs Zed');
    assert.ok(!db.addMatch({ metadata: { matchId: 'ME1_0' }, info: { gameVersion: '16.24.1', gameDuration: 1800, participants: [] } }, null), 'duplicate ignored');
  });

  await test('each rune page keeps its own fixed core build', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-'));
    const db = new StatsDb(new Store(dir), dd);
    const A = [byName('Yun Tal Wildarrows'), byName('Infinity Edge'), byName('Rapid Firecannon')];
    const B = [byName('Kraken Slayer'), byName('Runaan\'s Hurricane'), byName('Infinity Edge')];
    const page = (ks, sub) => ({ statPerks: { offense: 5005, flex: 5008, defense: 5011 }, styles: [{ style: 8000, selections: [{ perk: ks }, { perk: 9111 }, { perk: 9104 }, { perk: 8014 }] }, { style: sub, selections: sub === 8300 ? [{ perk: 8345 }, { perk: 8347 }] : [{ perk: 8444 }, { perk: 8451 }] }] });
    for (let m = 0; m < 60; m++) {
      const lt = m % 2 === 0;
      const build = lt ? A : B;
      const participants = Array.from({ length: 10 }, (_, i) => ({
        participantId: i + 1, puuid: 'k' + i, teamId: i < 5 ? 100 : 200, win: i < 5 ? m % 3 !== 0 : m % 3 === 0,
        championId: i === 0 ? C('Jinx').key : C(['Garen', 'Ahri', 'LeeSin', 'Thresh', 'Zed', 'Lux', 'Vi', 'Caitlyn', 'Leona'][i - 1]).key,
        teamPosition: i === 0 ? 'BOTTOM' : 'TOP', item0: build[0], item1: build[1], item2: build[2], item3: 0, item4: 0, item5: 0,
        summoner1Id: 4, summoner2Id: 7, perks: i === 0 ? page(lt ? 8008 : 8021, lt ? 8300 : 8400) : undefined,
      }));
      const events = build.map((id, k) => ({ type: 'ITEM_PURCHASED', participantId: 1, itemId: id, timestamp: 400000 + k * 300000 }));
      db.addMatch({ metadata: { matchId: 'KS' + m }, info: { gameVersion: '16.24.1', gameDuration: 1800, queueId: 420, participants } }, { info: { frames: [{ events }] } });
    }
    const st = db.championStats(C('Jinx').key, 'BOTTOM', '16.24');
    assert.ok(st.keystones['8008'] && st.keystones['8021'], 'builds per keystone');
    const seen = new Set();
    for (const style of ['aggressive', 'balanced', 'defensive']) {
      const b = bestBuild(dd, C('Jinx'), 'BOTTOM', { stats: st, style });
      const ks = b.runes.perks[0].id;
      seen.add(ks);
      assert.deepEqual(b.core.map((i) => i.id), ks === 8008 ? A : B, `${style}: core goes with keystone ${ks}`);
    }
  });

  await test('ARAM uses its own shop, starting gold and spells', () => {
    dd.setMode('aram');
    try {
      const legend = dd.legendaries().map((i) => i.id);
      assert.ok(!legend.includes(3026), 'no Guardian Angel in ARAM');
      assert.ok(legend.includes(3039) || legend.includes(4004), 'ARAM-only items offered');
      for (const name of ['Jinx', 'Darius', 'Lux', 'Soraka', 'Malphite', 'Zed']) {
        for (const style of ['aggressive', 'balanced', 'defensive']) {
          const b = bestBuild(dd, C(name), 'ARAM', { style });
          const gold = b.starter.items.reduce((a, i) => a + dd.items[i.id].gold, 0);
          assert.ok(gold <= 1400 && gold >= 900, `${name} ${style} starter ${gold}`);
          for (const it of [...b.core, ...b.situational, b.boots].filter(Boolean)) assert.ok(dd.items[it.id].aram, `${name}: ${it.name} not in ARAM`);
          for (const sp of b.spells.ids) assert.ok(dd.spells[sp].aram, `${name}: spell ${sp}`);
        }
      }
      assert.ok(bestBuild(dd, C('Darius'), 'ARAM').spells.ids.includes(32), 'Mark for melee');
    } finally { dd.setMode('sr'); }
    assert.ok(dd.legendaries().some((i) => i.id === 3026), 'Guardian Angel back on the Rift');
  });

  await test('ARAM statistics are kept apart from ranked', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-'));
    const db = new StatsDb(new Store(dir), dd);
    const mk = (id, queueId, mapId) => ({ metadata: { matchId: id }, info: { gameVersion: '16.24.1', gameDuration: 1000, queueId, mapId, participants: Array.from({ length: 10 }, (_, i) => ({
      participantId: i + 1, puuid: 'q' + i, teamId: i < 5 ? 100 : 200, win: i < 5, championId: i === 0 ? C('Jinx').key : C(['Garen', 'Ahri', 'LeeSin', 'Thresh', 'Zed', 'Lux', 'Vi', 'Caitlyn', 'Leona'][i - 1]).key,
      teamPosition: queueId === 450 ? '' : 'BOTTOM', item0: byName('Infinity Edge'), summoner1Id: 4, summoner2Id: 32 })) } });
    for (let m = 0; m < 20; m++) db.addMatch(mk('A' + m, 450, 12), null);
    db.addMatch(mk('R1', 420, 11), null);
    assert.equal(db.championStats(C('Jinx').key, 'ARAM', '16.24').games, 20);
    assert.equal(db.championStats(C('Jinx').key, 'BOTTOM', '16.24').games, 1);
    assert.equal(db.championStats(C('Jinx').key, null, '16.24').games, 1, 'any-role ranked excludes ARAM');
    assert.equal(db.summary('16.24').aramMatches, 20);
  });

  await test('every style has a valid, different build', () => {
    const { allStyles, validRunes } = require('../src/core/build');
    for (const c of Object.values(dd.champions)) {
      const b = allStyles(dd, c, null);
      for (const st of ['aggressive', 'balanced', 'defensive']) assert.ok(validRunes(dd, b[st].runes.raw), c.id + ' ' + st);
    }
    const d = allStyles(dd, C('Darius'), 'TOP');
    assert.notDeepEqual(d.aggressive.core.map((i) => i.id), d.defensive.core.map((i) => i.id));
  });

  await test('skill order from level 1 to 18', () => {
    const { nextSkill } = require('../src/core/skills');
    const lv = { Q: 0, W: 0, E: 0, R: 0 };
    let seq = '';
    for (let L = 1; L <= 18; L++) { const n = nextSkill({ max: 'Q>E>W', first: ['Q', 'E', 'W'] }, lv, L); seq += n.key; lv[n.key] += 1; }
    assert.equal(seq, 'QEWQQRQEQEREEWWRWW');
  });

  await test('updater compares versions', () => {
    assert.ok(newer('v1.2.0', '1.1.9'));
    assert.ok(!newer('1.0.0', '1.0.0'));
  });

  await test('end to end: champion select, runes import, live game, post-game summary', async () => {
    const { mockLcu, mockLive, gameData } = require('./mock');
    const { Engine } = require('../src/core/engine');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-e2e-'));
    const store = new Store(dir);
    // Data Dragon cache = fixtures, so no download is needed.
    const f = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
    store.write('ddragon-cache.json', { version: dd.version, itemEn: f('item_en_US.json'), itemAr: f('item_ar_AE.json'), champEn: f('champ_en_US.json'), champAr: f('champ_ar_AE.json'), runesEn: f('runes_en_US.json'), runesAr: f('runes_ar_AE.json'), summEn: f('summ_en_US.json'), summAr: f('summ_ar_AE.json') });
    const lcuState = {
      phase: 'ChampSelect',
      session: { localPlayerCellId: 0, myTeam: [{ cellId: 0, championId: C('Jinx').key, assignedPosition: 'bottom' }, { cellId: 1, championId: C('Thresh').key }], theirTeam: [{ championId: C('Soraka').key }, { championId: C('Zed').key }, { championId: 0 }] },
    };
    const lcu = mockLcu(lcuState);
    await new Promise((r) => lcu.server.listen(0, '127.0.0.1', r));
    const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-lock-'));
    fs.writeFileSync(path.join(lockDir, 'lockfile'), `LeagueClient:1:${lcu.server.address().port}:secret:https`);
    store.write('settings.json', { installPath: lockDir, collectStats: false, apiKey: '', lang: process.env.TEST_LANG || 'ar' });
    const game = { data: null };
    const liveSrv = mockLive(game);
    await new Promise((r) => liveSrv.listen(2999, '127.0.0.1', r));

    const engine = new Engine(store);
    engine.dd.load = async function () { this._build(store.read('ddragon-cache.json')); };
    const states = [];
    engine.on('state', (s) => states.push(JSON.parse(JSON.stringify(s))));
    await engine.start();
    await wait(1500);
    let s = engine.publicState();
    assert.ok(s.client.connected, 'client connected');
    assert.equal(s.settings.platform, 'me1');
    assert.equal(s.champSelect.roleName, 'بوت');
    assert.equal(s.build.champion.id, 'Jinx');
    assert.equal(s.build.runes.source, 'riot', 'Riot recommended runes used');
    assert.ok(s.champSelect.enemyAnalysis.healing > 0);
    const posted = lcu.calls.find((c) => c.method === 'POST' && c.url === '/lol-perks/v1/pages');
    assert.ok(posted, 'runes imported automatically');
    assert.equal(posted.body.selectedPerkIds.length, 9);
    assert.ok(lcu.calls.find((c) => c.method === 'PUT' && c.url.startsWith('/lol-item-sets/')), 'item set written');

    // The match starts.
    lcuState.phase = 'InProgress';
    game.data = gameData(1400, [1055, 1038]);
    await wait(2500);
    s = engine.publicState();
    assert.ok(s.game && s.game.active, 'live game read');
    assert.equal(s.game.mostDangerous.champion.id, 'Zed');
    assert.ok(s.game.counters.length >= 2, 'counters');
    assert.ok(s.game.next && s.game.next.purchase, 'next purchase');
    assert.ok(s.game.threats.some((t) => t.id === 'healing'));
    // Level 11 with Q4 W2 E2 R1: two points waiting, the ultimate comes first.
    assert.equal(s.game.skill.key, 'R');
    assert.equal(s.game.skill.pointsLeft, 2);
    const crit = s.game.counters.filter((c) => c.critical);
    assert.ok(crit.length && crit[0].against.length, 'a very important item with the champions it counters');

    // Zed finishes an item and reaches level 16: alerts.
    const zed = game.data.allPlayers.find((p) => p.rawChampionName.endsWith('Zed'));
    zed.items.push({ itemID: byName('Edge of Night'), slot: 3 });
    zed.level = 16;
    await wait(2000);
    const keys = engine.alerts.all().map((a) => a.key);
    assert.ok(keys.some((k) => k.startsWith('eitem:')), 'enemy item alert ' + keys);
    assert.ok(keys.some((k) => k.startsWith('elvl:')), 'enemy level alert');
    assert.ok(engine.overlayState().active, 'overlay active in game');

    // Style switch re-imports runes in champion select and changes the build.
    const before = engine.publicState().build.runes.perks[0].id;
    await engine.setStyle('defensive');
    assert.equal(engine.publicState().build.style, 'defensive');
    assert.notEqual(engine.publicState().build.runes.perks[0].id, before);
    await engine.setStyle('balanced');

    // Each enemy: what to buy to survive them and to kill them, with what the item does.
    const zedCard = s.game.enemyCards.find((e) => e.champion.key === C('Zed').key);
    assert.ok(zedCard.counters.survive.length, 'survive Zed');
    assert.ok(zedCard.counters.survive[0].why.includes(C('Zed').name) && zedCard.counters.survive[0].does, 'explained');
    const sorakaCard = s.game.enemyCards.find((e) => e.champion.key === C('Soraka').key);
    assert.ok(sorakaCard.counters.kill.some((c) => engine.dd.items[c.id].flags.antiheal), 'anti-heal to kill Soraka');
    assert.ok(s.game.situational.every((x) => x.does), 'situational items say what they do');
    assert.ok(s.game.core.length === 4 && s.game.core.some((c) => c.next), 'fixed core with next step');

    // In game you play Fleet Footwork: the core is rebuilt once for those runes.
    game.data = gameData(1400, [1055, 1038], 950, 'CLASSIC', 8021);
    await wait(2500);
    s = engine.publicState();
    assert.equal(s.build.runes.perks[0].id, 8021, 'build follows the live runes');
    assert.ok(s.build.customRunes);

    // Later: you bought an anti-heal item; the game ends.
    game.data = gameData(300, [byName('Mortal Reminder'), 3006], 1500);
    await wait(2000);
    lcuState.phase = 'EndOfGame';
    game.data = null;
    await wait(2500);
    s = engine.publicState();
    assert.ok(s.lastGame, 'post-game summary');
    assert.equal(s.lastGame.win, true);
    assert.ok(s.lastGame.suggested.length > 0);
    assert.ok(store.read('history.json').length === 1);
    if (process.env.DUMP_STATES) {
      const pick = (f) => states.filter(f).pop();
      fs.writeFileSync(process.env.DUMP_STATES, JSON.stringify({
        select: pick((x) => x.champSelect), game: pick((x) => x.game && x.game.active), end: s, history: store.read('history.json'),
        champions: engine.championList(),
      }));
    }
    console.log('   counters in game:', states.filter((x) => x.game && x.game.active).pop().game.counters.map((c) => c.name).join('، '));
    lcu.server.close();
    liveSrv.close();
  });

  await test('end to end: ARAM champion select with bench, ARAM item set and game', async () => {
    const { mockLcu, mockLive, gameData } = require('./mock');
    const { Engine } = require('../src/core/engine');
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-aram-'));
    const store = new Store(dir);
    const f = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
    store.write('ddragon-cache.json', { version: dd.version, itemEn: f('item_en_US.json'), itemAr: f('item_ar_AE.json'), champEn: f('champ_en_US.json'), champAr: f('champ_ar_AE.json'), runesEn: f('runes_en_US.json'), runesAr: f('runes_ar_AE.json'), summEn: f('summ_en_US.json'), summAr: f('summ_ar_AE.json') });
    const lcuState = {
      phase: 'ChampSelect', mode: 'aram',
      session: { localPlayerCellId: 0, benchEnabled: true, benchChampions: [{ championId: C('Malphite').key }, { championId: C('Lux').key }],
        myTeam: [{ cellId: 0, championId: C('Jinx').key, assignedPosition: '' }, { cellId: 1, championId: C('Darius').key }, { cellId: 2, championId: C('Zed').key }, { cellId: 3, championId: C('Caitlyn').key }],
        theirTeam: [{ championId: C('Soraka').key }, { championId: C('Ahri').key }] },
    };
    const lcu = mockLcu(lcuState);
    await new Promise((r) => lcu.server.listen(0, '127.0.0.1', r));
    const lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lol-lock-'));
    fs.writeFileSync(path.join(lockDir, 'lockfile'), `LeagueClient:1:${lcu.server.address().port}:secret:https`);
    store.write('settings.json', { installPath: lockDir, collectStats: false, apiKey: '', lang: process.env.TEST_LANG || 'ar' });
    const game = { data: null };
    const liveSrv = mockLive(game);
    await new Promise((r) => liveSrv.listen(2999, '127.0.0.1', r));
    const engine = new Engine(store);
    engine.dd.load = async function () { this._build(store.read('ddragon-cache.json')); };
    await engine.start();
    await wait(1500);
    let s = engine.publicState();
    assert.equal(s.mode, 'aram');
    assert.equal(s.build.role, 'ARAM');
    assert.equal(s.champSelect.bench.length, 3);
    assert.ok(s.champSelect.bench.find((c) => c.best), 'best bench pick');
    assert.equal(s.champSelect.bench.find((c) => c.best).id, 'Malphite', 'team without a tank wants Malphite');
    const put = lcu.calls.filter((c) => c.method === 'PUT' && c.url.startsWith('/lol-item-sets/')).pop();
    assert.deepEqual(put.body.itemSets[0].associatedMaps, [12], 'ARAM item set');
    const selectState = JSON.parse(JSON.stringify(s));
    lcuState.phase = 'InProgress';
    game.data = gameData(1400, [1055], 600, 'ARAM');
    await wait(2500);
    s = engine.publicState();
    assert.ok(s.game && s.game.active);
    for (const c of s.game.counters) assert.ok(engine.dd.items[c.id].aram, c.name + ' in ARAM shop');
    assert.ok(!s.game.priority.some((p) => p.id === 3026), 'no Guardian Angel');
    if (process.env.DUMP_ARAM) fs.writeFileSync(process.env.DUMP_ARAM, JSON.stringify({ select: selectState, game: s }));
    lcu.server.close();
    liveSrv.close();
    await wait(200);
  });

  console.log(failures ? `\n${failures} failed` : '\nall tests passed');
  process.exit(failures ? 1 : 0);
})();

function wait(ms) { return new Promise((r) => setTimeout(r, ms)); }
