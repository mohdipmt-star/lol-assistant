'use strict';
// In-game shopping view: what to buy in what order, what to swap or sell,
// and the counter items for each enemy one by one.
const counter = require('./counter');
const champs = require('./champs');
const { fit } = require('./profile');

function clamp01(x) { return Math.max(0, Math.min(1, x)); }

/** Gold value of what a player carries (trinkets and potions left out). */
function itemsValue(dd, ids) {
  let v = 0;
  for (const id of ids) {
    const it = dd.items[id] || dd.item(id);
    if (!it || it.kind === 'trinket' || it.kind === 'consumable') continue;
    v += it.gold;
  }
  return v;
}

// How strongly one enemy calls for each kind of answer.
function enemyLevels(e) {
  return {
    healing: e.healing,
    shielding: e.shielding,
    physical: e.physical >= 0.6 ? e.physical * (0.6 + e.threat * 0.6) : 0,
    magic: e.magic >= 0.6 ? e.magic * (0.6 + e.threat * 0.6) : 0,
    crit: e.crit,
    attackSpeed: e.attackSpeed,
    cc: e.cc,
    burst: e.burst * (0.5 + e.threat),
    armorStack: e.armor / 100,
    mrStack: e.mr / 90,
    hpStack: e.hp / 1500 + (e.archetype === 'tank' ? 0.5 : 0),
  };
}

function tagsFor(e) {
  const tags = [];
  if (e.physical >= 0.65) tags.push({ t: 'ضرر فيزيائي', c: 'phys' });
  else if (e.magic >= 0.65) tags.push({ t: 'ضرر سحري', c: 'magic' });
  else tags.push({ t: 'ضرر مختلط', c: 'mixed' });
  if (e.crit >= 0.4) tags.push({ t: 'كريت', c: 'warn' });
  if (e.healing >= 0.4) tags.push({ t: 'يعالج', c: 'heal' });
  if (e.shielding >= 0.5) tags.push({ t: 'دروع واقية', c: 'heal' });
  if (e.archetype === 'tank') tags.push({ t: 'دبابة', c: 'tank' });
  if (e.burst >= 0.6) tags.push({ t: 'قاتل', c: 'bad' });
  if (e.cc >= 0.7) tags.push({ t: 'شل حركة', c: 'warn' });
  return tags;
}

/** The two best answers to one enemy, for your champion. */
function countersForEnemy(dd, me, e, owned, n = 2) {
  const levels = enemyLevels(e);
  const myDamage = me.damage;
  const ownedPassives = new Set();
  for (const id of owned) { const it = dd.item(id); if (it) it.passives.forEach((p) => ownedPassives.add(p)); }
  const scored = [];
  for (const it of dd.legendaries()) {
    if (owned.has(it.id) || it.passives.some((p) => ownedPassives.has(p))) continue;
    if (counter.wrongDamage(it, myDamage)) continue;
    const f = fit(it, me.weights);
    if (f < 0.25) continue;
    let score = 0;
    const why = [];
    for (const rule of counter.RULES) {
      if (rule.forDamage && rule.forDamage !== myDamage) continue;
      const level = clamp01(levels[rule.id] || 0);
      if (level < 0.25) continue;
      const m = rule.match(it, me);
      if (m <= 0) continue;
      score += level * Math.min(1.4, m) * (0.1 + 0.9 * Math.pow(f, 1.4)) * counter.styleFactor(me.style, rule.id);
      why.push(rule.label);
    }
    if (score > 0.12) scored.push({ id: it.id, name: it.name, image: it.image, score, why });
  }
  scored.sort((a, b) => b.score - a.score);
  const picked = [];
  const used = new Set();
  for (const s of scored) {
    const it = dd.items[s.id];
    if (it.passives.some((p) => used.has(p))) continue;
    it.passives.forEach((p) => used.add(p));
    picked.push(s);
    if (picked.length >= n) break;
  }
  return picked;
}

/** One card per enemy: who they are, how strong vs you, and what answers them. */
function enemyCards(dd, me, analyzed, myValue, myLevel, owned) {
  return analyzed.map((e) => {
    const value = itemsValue(dd, e.items);
    const diff = myValue - value;
    let status;
    if (diff >= 800 && myLevel >= (e.level || 0)) status = { t: 'أقوى منه: اضغط عليه', c: 'good' };
    else if (diff <= -1200 || (e.level || 0) >= myLevel + 2) status = { t: 'أقوى منك: لا تقاتله لحالك', c: 'bad' };
    else status = { t: 'متقاربين: انتبه', c: 'mid' };
    return {
      champion: { key: e.champion.key, name: e.champion.name, image: e.champion.image },
      level: e.level || 0,
      kda: `${e.kills}/${e.deaths}/${e.assists}`,
      items: e.items.map((id) => dd.item(id)).filter((it) => it && it.kind !== 'trinket').map((it) => ({ id: it.id, name: it.name, image: it.image })),
      value, diff, status,
      threat: Math.round(e.threat * 100),
      tags: tagsFor(e),
      counters: countersForEnemy(dd, me, e, owned),
    };
  }).sort((a, b) => b.threat - a.threat);
}

/**
 * Ordered shopping list mixing the build and the counters, with priority labels.
 * plan: { core: [ids], boots: id|null, situational: [ids] }
 */
function buyPriority(dd, plan, rec, ownedList, gold, analyzed, limit = 6) {
  const owned = new Set(ownedList.map((i) => dd.canonicalId(i)));
  const hasBoots = [...owned].some((id) => dd.isBoots(id));
  const legendaryCount = [...owned].filter((id) => dd.isLegendary(id)).length;
  const byName = Object.fromEntries(analyzed.map((e) => [e.champion.name, e]));
  const list = [];
  const add = (id, tag, reason, extra = {}) => {
    if (!id || owned.has(id) || list.some((x) => x.id === id)) return;
    const it = dd.item(id);
    if (!it) return;
    const p = counter.nextPurchase(dd, id, ownedList, gold);
    list.push({
      id, name: it.name, image: it.image, tag, reason,
      cost: p ? p.cost : it.gold,
      affordable: !!(p && p.complete),
      missing: p && !p.complete ? p.remaining : 0,
      buyNow: p && !p.complete ? p.buyNow : null,
      ...extra,
    });
  };
  const counterEntry = (c) => ({
    against: (c.against || []).map((n) => byName[n]).filter(Boolean).map((e) => ({ name: e.champion.name, image: e.champion.image, kda: `${e.kills}/${e.deaths}/${e.assists}` })),
  });

  const coreLeft = plan.core.filter((id) => !owned.has(id));
  const critical = rec.items.filter((c) => c.critical);
  const important = rec.items.filter((c) => c.important && !c.critical);
  const optional = rec.items.filter((c) => !c.important);

  if (legendaryCount < 6) {
    if (coreLeft[0]) add(coreLeft[0], { t: plan.core.indexOf(coreLeft[0]) === 0 ? 'أول غرض أساسي' : 'الغرض الأساسي التالي', c: 'core' }, 'من أول 3 أغراض أساسية للبطل');
    for (const c of critical) add(c.id, { t: 'مهم جدًا', c: 'crit' }, c.reasons[0], counterEntry(c));
    if (!hasBoots) {
      const b = rec.boots ? rec.boots.id : plan.boots;
      add(b, { t: 'الحذاء', c: 'mid' }, rec.boots ? rec.boots.reason : 'الحذاء');
    }
    for (const id of coreLeft.slice(1)) add(id, { t: 'أساسي', c: 'mid' }, 'من أول 3 أغراض أساسية للبطل');
    for (const c of important) add(c.id, { t: 'مهم', c: 'imp' }, c.reasons[0], counterEntry(c));
    for (const id of plan.situational) add(id, { t: 'من البِلد', c: 'low' }, 'من الأغراض اللي يبنيها اللاعبين على البطل');
    for (const c of optional) add(c.id, { t: 'إذا احتجت', c: 'low' }, c.reasons[0], counterEntry(c));
  } else {
    for (const c of critical.concat(important)) add(c.id, { t: c.critical ? 'مهم جدًا' : 'مهم', c: c.critical ? 'crit' : 'imp' }, c.reasons[0], counterEntry(c));
  }
  return list.slice(0, limit);
}

/** Items to sell or replace, or nothing when the inventory is right. */
function swaps(dd, rec, ownedList, weights, gameMinutes) {
  const out = [];
  const owned = ownedList.map(Number);
  const real = owned.filter((id) => { const it = dd.items[id]; return it && it.kind !== 'trinket'; });
  if (rec.boots && rec.boots.replaces) {
    const old = dd.item(rec.boots.replaces);
    out.push({ sell: { id: old.id, name: old.name, image: old.image }, buy: { id: rec.boots.id, name: rec.boots.name, image: rec.boots.image }, reason: rec.boots.reason });
  }
  // Full inventory: starter items make room first.
  if (real.length >= 6) {
    const starter = real.map((id) => dd.items[id]).find((it) => it.kind === 'starter');
    if (starter) out.push({ sell: { id: starter.id, name: starter.name, image: starter.image }, buy: null, reason: 'مخزونك ممتلئ: بيع غرض البداية وافسح مكان لغرض أقوى' });
  }
  // Six finished items late in the game: trade the weakest for a very important counter.
  const legendaries = real.filter((id) => dd.isLegendary(id));
  const crit = rec.items.find((c) => c.critical);
  if (legendaries.length >= 6 && crit && gameMinutes >= 25) {
    const weakest = legendaries.map((id) => ({ it: dd.item(id), f: fit(dd.item(id), weights) })).sort((a, b) => a.f - b.f)[0];
    if (weakest) out.push({ sell: { id: weakest.it.id, name: weakest.it.name, image: weakest.it.image }, buy: { id: crit.id, name: crit.name, image: crit.image }, reason: `${crit.name} مهم جدًا ضد ${crit.against.join('، ')}` });
  }
  return out;
}

module.exports = { itemsValue, enemyCards, buyPriority, swaps, countersForEnemy, tagsFor };
