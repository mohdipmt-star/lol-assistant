'use strict';
const { tx, joinList, andJoin } = require('./i18n');
// Reads the enemy team (champions, items, score) and recommends the items
// that answer their threats while still fitting your own champion.
const champs = require('./champs');
const { fit } = require('./profile');

function clamp01(x) { return Math.max(0, Math.min(1, x)); }

function sumStats(dd, itemIds) {
  const s = {};
  let gold = 0;
  for (const id of itemIds) {
    const it = dd.item(id);
    if (!it) continue;
    gold += it.gold;
    for (const [k, v] of Object.entries(it.stats)) s[k] = (s[k] || 0) + v;
  }
  return { stats: s, gold };
}

/**
 * Score each enemy: how dangerous they are and what kind of damage they deal.
 * enemy = { champion, items: [ids], kills, deaths, assists, level, cs }
 */
function analyzeEnemies(dd, enemies, gameMinutes = 0) {
  const avgGold = enemies.reduce((a, e) => a + sumStats(dd, e.items).gold, 0) / Math.max(1, enemies.length);
  return enemies.map((e) => {
    const { stats, gold } = sumStats(dd, e.items);
    const base = champs.adShare(e.champion);
    // Items show what they really build: blend champion type with item damage.
    const adFromItems = (stats.ad || 0) * 1.0 + (stats.lethality || 0) * 2 + (stats.crit || 0) * 0.8 + (stats.as || 0) * 0.3;
    const apFromItems = (stats.ap || 0) * 0.6 + (stats.magicPen || 0) * 2;
    const itemWeight = clamp01((adFromItems + apFromItems) / 120);
    const itemShare = adFromItems + apFromItems > 0 ? adFromItems / (adFromItems + apFromItems) : base;
    const physical = base * (1 - itemWeight * 0.6) + itemShare * itemWeight * 0.6;
    const k = e.kills || 0;
    const d = e.deaths || 0;
    const a = e.assists || 0;
    const fed = clamp01(0.35 + (k * 1.0 + a * 0.3 - d * 0.6) / 12 + (avgGold > 0 ? (gold - avgGold) / (avgGold * 2.5) : 0));
    const arch = champs.archetypeFor(e.champion, e.position);
    return {
      ...e,
      gold,
      stats,
      archetype: arch,
      physical: clamp01(physical),
      magic: clamp01(1 - physical),
      threat: fed,
      healing: clamp01(champs.healing(e.champion) + (stats.lifesteal || 0) / 25 + (stats.omnivamp || 0) / 15 + (stats.hsp || 0) / 20),
      shielding: clamp01(champs.shields(e.champion) + (stats.hsp || 0) / 25),
      cc: champs.cc(e.champion),
      crit: clamp01((stats.crit || 0) / 50),
      attackSpeed: clamp01((stats.as || 0) / 80 + (arch === 'marksman' || arch === 'onhit' ? 0.35 : 0)),
      armor: stats.armor || 0,
      mr: stats.mr || 0,
      hp: stats.hp || 0,
      burst: clamp01((['adassassin', 'apassassin'].includes(arch) ? 0.7 : 0.1) + (stats.lethality || 0) / 60 + (stats.magicPen || 0) / 50),
      gameMinutes,
    };
  });
}

/** Team-wide threat levels, 0..1 each, weighted by how fed each enemy is. */
function teamThreats(analyzed) {
  const wsum = analyzed.reduce((a, e) => a + 0.5 + e.threat, 0) || 1;
  const w = (f) => analyzed.reduce((a, e) => a + (0.5 + e.threat) * f(e), 0) / wsum;
  const physical = w((e) => e.physical);
  const tanks = analyzed.filter((e) => e.archetype === 'tank' || e.armor + e.mr > 120 || e.hp > 1200).length;
  return {
    physical,
    magic: 1 - physical,
    healing: clamp01(analyzed.reduce((a, e) => a + e.healing * (0.5 + e.threat), 0) / 2.2),
    shielding: clamp01(analyzed.reduce((a, e) => a + e.shielding * (0.5 + e.threat), 0) / 2.2),
    cc: clamp01(analyzed.reduce((a, e) => a + e.cc, 0) / 3.2),
    crit: clamp01(analyzed.reduce((a, e) => a + e.crit * (0.5 + e.threat), 0) / 1.2),
    attackSpeed: clamp01(analyzed.reduce((a, e) => a + e.attackSpeed * (0.5 + e.threat), 0) / 1.6),
    armorStack: clamp01(analyzed.reduce((a, e) => a + e.armor, 0) / 300 + tanks * 0.12),
    mrStack: clamp01(analyzed.reduce((a, e) => a + e.mr, 0) / 260 + tanks * 0.12),
    hpStack: clamp01(analyzed.reduce((a, e) => a + e.hp, 0) / 3500 + tanks * 0.15),
    burst: clamp01(analyzed.reduce((a, e) => a + e.burst * (0.4 + e.threat), 0) / 1.6),
    tanks,
  };
}

// Each threat: which item behaviour answers it, and the Arabic reason.
const RULES = [
  {
    id: 'healing', get label() { return tx('علاج قوي عند الأعداء', 'Heavy enemy healing'); },
    match: (it) => (it.flags.antiheal ? 1 : 0),
    reason: (names) => tx(`يقلل العلاج على ${names} (جروح خطيرة)`, `Cuts healing on ${names} (Grievous Wounds)`),
    who: (e) => e.healing,
    min: 0.25,
  },
  {
    id: 'shielding', get label() { return tx('دروع واقية كثيرة', 'Many shields'); },
    match: (it) => (it.flags.shieldReaver ? 1 : 0),
    reason: (names) => tx(`يكسر الدروع الواقية عند ${names}`, `Breaks the shields of ${names}`),
    who: (e) => e.shielding,
    min: 0.35,
  },
  {
    id: 'physical', get label() { return tx('ضرر فيزيائي عالي', 'High physical damage'); },
    match: (it) => clamp01((it.stats.armor || 0) / 55) + (it.flags.antiCrit ? 0.2 : 0) + (it.flags.antiAS ? 0.2 : 0),
    reason: (names) => tx(`يعطيك دروع ضد الضرر الفيزيائي من ${names}`, `Armor against the physical damage of ${names}`),
    who: (e) => e.physical * (0.5 + e.threat),
    min: 0.55,
    scale: (t) => (t - 0.5) * 2,
  },
  {
    id: 'magic', get label() { return tx('ضرر سحري عالي', 'High magic damage'); },
    match: (it) => clamp01((it.stats.mr || 0) / 50) + (it.flags.magicShield ? 0.25 : 0) + (it.flags.spellShield ? 0.2 : 0),
    reason: (names) => tx(`يعطيك مقاومة سحرية ضد ${names}`, `Magic resist against ${names}`),
    who: (e) => e.magic * (0.5 + e.threat),
    min: 0.55,
    scale: (t) => (t - 0.5) * 2,
  },
  {
    id: 'crit', get label() { return tx('ضربات حرجة', 'Critical strikes'); },
    match: (it) => (it.flags.antiCrit ? 1 : 0),
    reason: (names) => tx(`يقلل ضرر الضربات الحرجة من ${names}`, `Reduces critical strike damage from ${names}`),
    who: (e) => e.crit,
    min: 0.35,
  },
  {
    id: 'attackSpeed', get label() { return tx('سرعة هجوم عالية', 'High attack speed'); },
    match: (it) => (it.flags.antiAS ? 1 : 0) + ((it.flags.antiheal && (it.stats.armor || 0) > 0) ? 0.5 : 0),
    reason: (names) => tx(`يبطئ هجمات ${names}`, `Slows the attacks of ${names}`),
    who: (e) => e.attackSpeed,
    min: 0.45,
  },
  {
    id: 'cc', get label() { return tx('شل حركة كثير', 'Lots of crowd control'); },
    match: (it, me) => (it.flags.cleanse && champs.isSquishy(me.archetype) ? 1 : 0) + clamp01((it.stats.tenacity || 0) / 30),
    reason: (names) => tx(`يقلل أو يفك شل الحركة من ${names}`, `Reduces or removes crowd control from ${names}`),
    who: (e) => e.cc,
    min: 0.5,
  },
  {
    id: 'burst', get label() { return tx('ضرر مفاجئ (قتلة)', 'Burst damage (assassins)'); },
    match: (it) => (it.flags.stasis ? 1 : 0) + (it.flags.lifeline ? 0.7 : 0) + (it.flags.spellShield ? 0.6 : 0),
    reason: (names) => tx(`ينقذك من الضرر المفاجئ من ${names}`, `Saves you from the burst of ${names}`),
    who: (e) => e.burst * (0.5 + e.threat),
    min: 0.4,
  },
  {
    id: 'armorStack', get label() { return tx('دروع عالية عندهم', 'They stack armor'); },
    forDamage: 'physical',
    match: (it) => clamp01((it.stats.armorPenPct || 0) / 30) + (it.flags.armorShred ? 0.8 : 0) + clamp01((it.stats.lethality || 0) / 25) * 0.4,
    reason: (names) => tx(`يخترق دروع ${names}`, `Pierces the armor of ${names}`),
    who: (e) => e.armor / 100,
    min: 0.35,
  },
  {
    id: 'mrStack', get label() { return tx('مقاومة سحرية عالية عندهم', 'They stack magic resist'); },
    forDamage: 'magic',
    match: (it) => clamp01((it.stats.magicPenPct || 0) / 30) + (it.flags.mrShred ? 0.8 : 0) + clamp01((it.stats.magicPen || 0) / 18) * 0.4,
    reason: (names) => tx(`يخترق المقاومة السحرية عند ${names}`, `Pierces the magic resist of ${names}`),
    who: (e) => e.mr / 90,
    min: 0.35,
  },
  {
    id: 'hpStack', get label() { return tx('صحة عالية (دبابات)', 'High health (tanks)'); },
    match: (it) => (it.flags.maxHpDamage ? 1 : 0),
    reason: (names) => tx(`ضرر حسب صحة الأعداء ضد ${names}`, `Damage based on enemy health, vs ${names}`),
    who: (e) => e.hp / 1500 + (e.archetype === 'tank' ? 0.5 : 0),
    min: 0.4,
  },
];

const CRITICAL_SCORE = 0.75;
const IMPORTANT_SCORE = 0.45;

// Threats you answer by hitting harder vs threats you answer by surviving.
const OFFENSIVE_RULES = new Set(['healing', 'shielding', 'armorStack', 'mrStack', 'hpStack']);
function styleFactor(style, ruleId) {
  if (!style || style === 'balanced') return 1;
  const offensive = OFFENSIVE_RULES.has(ruleId);
  if (style === 'aggressive') return offensive ? 1.2 : 0.75;
  return offensive ? 0.85 : 1.3;
}

// An attack-damage item on a magic champion (or the reverse) is never the answer.
function wrongDamage(it, myDamage) {
  const ad = (it.stats.ad || 0) + (it.stats.lethality || 0) + (it.stats.crit || 0);
  const ap = it.stats.ap || 0;
  if (myDamage === 'magic' && ad > 0 && ap === 0) return true;
  if (myDamage === 'physical' && ap > 0 && ad === 0 && !it.stats.as) return true;
  return false;
}

const RULE_BY_ID = Object.fromEntries(RULES.map((r) => [r.id, r]));

function topNames(analyzed, who, n = 2) {
  return analyzed
    .map((e) => ({ e, v: who(e) }))
    .filter((x) => x.v > 0.15)
    .sort((a, b) => b.v - a.v)
    .slice(0, n)
    .map((x) => x.e.champion.name);
}

/**
 * Recommend counter items.
 * me = { champion, archetype, weights, items: [owned ids], gold, damage: 'physical'|'magic' }
 */
function recommend(dd, me, enemies, { gameMinutes = 0, limit = 6, evidence = null } = {}) {
  const analyzed = analyzeEnemies(dd, enemies, gameMinutes);
  const threats = teamThreats(analyzed);
  const owned = new Set(me.items.map((i) => dd.canonicalId(i)));
  const ownedPassives = new Set();
  let ownsArmorPenPct = false;
  let ownsMagicPenPct = false;
  for (const id of owned) {
    const it = dd.item(id);
    if (!it) continue;
    it.passives.forEach((p) => ownedPassives.add(p));
    if (it.stats.armorPenPct) ownsArmorPenPct = true;
    if (it.stats.magicPenPct) ownsMagicPenPct = true;
  }
  const myDamage = me.damage || (champs.adShare(me.champion) >= 0.5 ? 'physical' : 'magic');
  const slotsLeft = Math.max(0, 6 - [...owned].filter((id) => dd.isLegendary(id)).length);

  const candidates = dd.legendaries().filter((it) => {
    if (owned.has(it.id)) return false;
    if (it.passives.some((p) => ownedPassives.has(p))) return false; // unique passives do not stack
    if (it.stats.armorPenPct && ownsArmorPenPct) return false;
    if (it.stats.magicPenPct && ownsMagicPenPct) return false;
    return true;
  });

  const scored = new Map();
  const active = [];
  for (const rule of RULES) {
    if (rule.forDamage && rule.forDamage !== myDamage) continue;
    let level = threats[rule.id];
    if (rule.scale) level = rule.scale(level);
    level = clamp01(level);
    if (level < rule.min * (rule.scale ? 0.4 : 1)) continue;
    const names = topNames(analyzed, rule.who);
    active.push({ id: rule.id, label: rule.label, level, champions: names });
    for (const it of candidates) {
      const m = rule.match(it, me);
      if (m <= 0) continue;
      if (wrongDamage(it, myDamage)) continue;
      const f = fit(it, me.weights);
      if (f < 0.25) continue; // the item's stats are wasted on you
      const score = level * Math.min(1.4, m) * (0.1 + 0.9 * Math.pow(f, 1.4)) * styleFactor(me.style, rule.id);
      const prev = scored.get(it.id);
      const entry = prev || { item: it, score: 0, reasons: [], threats: [], fit: f, against: new Set() };
      names.forEach((n) => entry.against.add(n));
      entry.score += score;
      entry.reasons.push(rule.reason(andJoin(names) || tx('الأعداء', 'the enemies')));
      entry.threats.push(rule.id);
      scored.set(it.id, entry);
    }
  }

  // Real match statistics: items that win more than usual against these enemies.
  if (evidence) {
    for (const entry of scored.values()) {
      const ev = evidence(entry.item.id);
      if (!ev) continue;
      entry.score += ev.bonus;
      if (ev.text) entry.reasons.push(ev.text);
    }
  }

  // Do not recommend two items that share a unique passive.
  const ranked = [...scored.values()].sort((a, b) => b.score - a.score);
  const picked = [];
  const usedPassives = new Set();
  let pen = { armor: false, magic: false };
  for (const r of ranked) {
    if (r.score < 0.15) continue;
    if (r.item.passives.some((p) => usedPassives.has(p))) continue;
    if (r.item.stats.armorPenPct && pen.armor) continue;
    if (r.item.stats.magicPenPct && pen.magic) continue;
    picked.push(r);
    r.item.passives.forEach((p) => usedPassives.add(p));
    if (r.item.stats.armorPenPct) pen.armor = true;
    if (r.item.stats.magicPenPct) pen.magic = true;
    if (picked.length >= limit) break;
  }

  return {
    threats,
    activeThreats: active.sort((a, b) => b.level - a.level),
    enemies: analyzed.sort((a, b) => b.threat - a.threat),
    mostDangerous: analyzed.slice().sort((a, b) => b.threat - a.threat)[0] || null,
    items: picked.map((r) => ({
      id: r.item.id, name: r.item.name, image: r.item.image, gold: r.item.gold,
      score: Math.round(r.score * 100) / 100, fit: Math.round(r.fit * 100),
      reasons: [...new Set(r.reasons)], threats: r.threats,
      against: [...r.against],
      // "Very important": a strong answer to a real threat, worth changing your build for.
      critical: r.score >= CRITICAL_SCORE,
      important: r.score >= IMPORTANT_SCORE,
    })),
    boots: recommendBoots(dd, threats, me, owned),
    slotsLeft,
  };
}

function recommendBoots(dd, threats, me, owned) {
  const ownedBoots = [...owned].find((id) => dd.isBoots(id));
  const arch = me.archetype;
  const isTanky = ['tank', 'fighter', 'battlemage'].includes(arch);
  const byName = (en) => dd.boots().find((b) => b.nameEn === en);
  let pick = null;
  let reason = '';
  if (threats.cc > 0.55 || threats.magic > 0.62) {
    pick = byName("Mercury's Treads");
    reason = threats.cc > 0.55 ? tx('الأعداء عندهم شل حركة كثير', 'The enemies have lots of crowd control') : tx('أغلب ضرر الأعداء سحري', 'Most enemy damage is magic');
  } else if (threats.physical > 0.62 && threats.attackSpeed > 0.4) {
    pick = byName('Plated Steelcaps');
    reason = tx('الأعداء يعتمدون على الهجمات العادية', 'The enemies rely on basic attacks');
  }
  if (!pick) return null;
  if (!isTanky && arch !== 'enchanter' && pick.nameEn === 'Plated Steelcaps' && threats.physical < 0.72) return null;
  if (ownedBoots && dd.canonicalId(ownedBoots) === pick.id) return null;
  return { id: pick.id, name: pick.name, image: pick.image, reason, replaces: ownedBoots || null };
}

/**
 * What to buy right now with the gold you have, toward a target item.
 * Owned components count toward the recipe.
 */
function nextPurchase(dd, targetId, ownedIds, gold) {
  const pool = ownedIds.map(Number).slice();
  const target = dd.item(targetId);
  if (!target) return null;
  // Cost to finish an item, using owned components where possible.
  function costToBuild(id) {
    const i = pool.indexOf(id);
    if (i >= 0) { pool.splice(i, 1); return { cost: 0, missing: [] }; }
    const it = dd.items[id];
    if (!it) return { cost: 0, missing: [] };
    let cost = it.base;
    const missing = [];
    for (const c of it.from) {
      const sub = costToBuild(c);
      cost += sub.cost;
      if (sub.cost > 0) missing.push({ id: c, cost: sub.cost, missing: sub.missing });
    }
    return { cost, missing };
  }
  const full = costToBuild(target.id);
  if (gold >= full.cost) return { id: target.id, name: target.name, image: target.image, cost: full.cost, complete: true, remaining: 0 };
  // Otherwise the most expensive missing component you can afford.
  const options = [];
  (function walk(list) {
    for (const m of list) {
      options.push(m);
      walk(m.missing);
    }
  })(full.missing);
  const affordable = options.filter((o) => o.cost <= gold).sort((a, b) => b.cost - a.cost)[0];
  if (!affordable) return { id: target.id, name: target.name, image: target.image, cost: full.cost, complete: false, remaining: full.cost - gold, buyNow: null };
  const c = dd.items[affordable.id];
  return {
    id: target.id, name: target.name, image: target.image, cost: full.cost, complete: false,
    remaining: full.cost - gold,
    buyNow: { id: c.id, name: c.name, image: c.image, cost: affordable.cost },
  };
}

module.exports = { RULES, wrongDamage, styleFactor, CRITICAL_SCORE, recommend, analyzeEnemies, teamThreats, nextPurchase, RULE_BY_ID };
