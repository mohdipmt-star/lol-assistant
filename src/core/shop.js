'use strict';
const { tx, joinList, andJoin } = require('./i18n');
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
  if (e.physical >= 0.65) tags.push({ t: tx('ضرر فيزيائي', 'Physical'), c: 'phys' });
  else if (e.magic >= 0.65) tags.push({ t: tx('ضرر سحري', 'Magic'), c: 'magic' });
  else tags.push({ t: tx('ضرر مختلط', 'Mixed'), c: 'mixed' });
  if (e.crit >= 0.4) tags.push({ t: tx('كريت', 'Crit'), c: 'warn' });
  if (e.healing >= 0.4) tags.push({ t: tx('يعالج', 'Heals'), c: 'heal' });
  if (e.shielding >= 0.5) tags.push({ t: tx('دروع واقية', 'Shields'), c: 'heal' });
  if (e.archetype === 'tank') tags.push({ t: tx('دبابة', 'Tank'), c: 'tank' });
  if (e.burst >= 0.6) tags.push({ t: tx('قاتل', 'Assassin'), c: 'bad' });
  if (e.cc >= 0.7) tags.push({ t: tx('شل حركة', 'CC'), c: 'warn' });
  return tags;
}

const SURVIVE = ['physical', 'magic', 'crit', 'attackSpeed', 'cc', 'burst'];
const KILL = ['healing', 'shielding', 'armorStack', 'mrStack', 'hpStack'];

/** Why an item answers this one enemy, in their name. */
function whyVs(rule, e) {
  const n = e.champion.name;
  switch (rule) {
    case 'healing': return tx(`يقلل علاج ${n} (جروح خطيرة)، فيصير قتله أسهل`, `Cuts ${n}'s healing (Grievous Wounds), easier to kill`);
    case 'shielding': return tx(`يكسر الدروع الواقية اللي تحمي ${n}`, `Breaks the shields protecting ${n}`);
    case 'physical': return tx(`يقلل ضرر ${n} الفيزيائي عليك`, `Reduces ${n}'s physical damage on you`);
    case 'magic': return tx(`يقلل ضرر ${n} السحري عليك`, `Reduces ${n}'s magic damage on you`);
    case 'crit': return tx(`يقلل ضرر ضربات ${n} الحرجة`, `Reduces ${n}'s critical strike damage`);
    case 'attackSpeed': return tx(`يبطئ هجمات ${n} اللي يعتمد عليها`, `Slows ${n}'s attacks`);
    case 'cc': return tx(`يحميك من شل الحركة من ${n}`, `Protects you from ${n}'s crowd control`);
    case 'burst': return tx(`تنجو من ضرر ${n} المفاجئ وما يقتلك بضربة وحدة`, `Survive ${n}'s burst so they can't one-shot you`);
    case 'armorStack': return tx(`يخترق دروع ${n} (${Math.round(e.armor)} دروع من الأغراض)`, `Pierces ${n}'s armor (${Math.round(e.armor)} from items)`);
    case 'mrStack': return tx(`يخترق مقاومة ${n} السحرية (${Math.round(e.mr)} من الأغراض)`, `Pierces ${n}'s magic resist (${Math.round(e.mr)} from items)`);
    case 'hpStack': return tx(`يضرب بنسبة من صحة ${n} العالية`, `Damage based on ${n}'s high health`);
    default: return '';
  }
}

/** What the item does, in one line: stats, then its main effect. */
function doesText(it) {
  const eff = (it.effects || [])[0];
  return [it.statsText, eff ? `${eff.active ? tx('تفعيل', 'Active') : tx('ميزة', 'Passive')} «${eff.name}»: ${eff.text}` : ''].filter(Boolean).join(' — ');
}

/** Best answers to one enemy, split in two: to survive them, and to kill them. */
function countersForEnemy(dd, me, e, owned, n = 2) {
  const levels = enemyLevels(e);
  const myDamage = me.damage;
  const ownedPassives = new Set();
  for (const id of owned) { const it = dd.item(id); if (it) it.passives.forEach((p) => ownedPassives.add(p)); }
  const groups = { survive: [], kill: [] };
  for (const it of dd.legendaries()) {
    if (owned.has(it.id) || it.passives.some((p) => ownedPassives.has(p))) continue;
    if (counter.wrongDamage(it, myDamage)) continue;
    const f = fit(it, me.weights);
    if (f < 0.25) continue;
    for (const [group, ids] of [['survive', SURVIVE], ['kill', KILL]]) {
      let score = 0;
      let best = null;
      for (const rule of counter.RULES) {
        if (!ids.includes(rule.id)) continue;
        if (rule.forDamage && rule.forDamage !== myDamage) continue;
        const level = clamp01(levels[rule.id] || 0);
        if (level < 0.25) continue;
        const m = rule.match(it, me);
        if (m <= 0) continue;
        const sc = level * Math.min(1.4, m) * (0.1 + 0.9 * Math.pow(f, 1.4)) * counter.styleFactor(me.style, rule.id);
        score += sc;
        if (!best || sc > best.sc) best = { sc, rule: rule.id };
      }
      if (score > 0.12) groups[group].push({ id: it.id, name: it.name, image: it.image, gold: it.gold, score, why: whyVs(best.rule, e), does: doesText(it) });
    }
  }
  const pick = (list) => {
    list.sort((a, b) => b.score - a.score);
    const out = [];
    const used = new Set();
    for (const x of list) {
      const it = dd.items[x.id];
      if (it.passives.some((p) => used.has(p))) continue;
      it.passives.forEach((p) => used.add(p));
      out.push(x);
      if (out.length >= n) break;
    }
    return out;
  };
  const survive = pick(groups.survive);
  const kill = pick(groups.kill.filter((x) => !survive.some((y) => y.id === x.id)));
  return { survive, kill };
}

/** What makes an enemy's item dangerous, as short labels. */
function itemDanger(it) {
  const s = it.stats || {};
  const f = it.flags || {};
  const out = [];
  if (f.stasis) out.push(tx('يوقف الزمن (ما ينضرب)', 'Stasis (untargetable)'));
  if (f.spellShield) out.push(tx('يصد أول مهارة', 'Blocks a spell'));
  if (f.lifeline) out.push(tx('ينقذه وقت الخطر', 'Lifeline when low'));
  if (f.cleanse) out.push(tx('يفك شل الحركة', 'Removes CC'));
  if ((s.lifesteal || 0) + (s.omnivamp || 0) > 0) out.push(tx('يعالج من الضرر', 'Heals from damage'));
  if (s.hsp) out.push(tx('يقوي العلاج والدروع', 'Stronger heals/shields'));
  if (f.antiheal) out.push(tx('جروح خطيرة', 'Grievous Wounds'));
  if (s.lethality) out.push(tx('قتل سريع (اختراق)', 'Burst (lethality)'));
  if (s.armorPenPct) out.push(tx('اختراق دروع', 'Armor pen'));
  if (s.magicPen || s.magicPenPct) out.push(tx('اختراق سحري', 'Magic pen'));
  if (f.maxHpDamage) out.push(tx('ضرر بنسبة الصحة', '%HP damage'));
  if ((s.crit || 0) >= 20) out.push(tx('كريت', 'Crit'));
  if ((s.ap || 0) >= 80) out.push(tx('ضرر سحري عالي', 'High AP'));
  if ((s.armor || 0) >= 40) out.push(tx('دروع', 'Armor'));
  if ((s.mr || 0) >= 40) out.push(tx('مقاومة سحرية', 'Magic resist'));
  if ((s.hp || 0) >= 350) out.push(tx('صحة عالية', 'High health'));
  if ((s.as || 0) >= 35) out.push(tx('سرعة هجوم', 'Attack speed'));
  return out.slice(0, 2);
}

/** One card per enemy: who they are, how strong vs you, and what answers them. */
function enemyCards(dd, me, analyzed, myValue, myLevel, owned) {
  return analyzed.map((e) => {
    const value = itemsValue(dd, e.items);
    const diff = myValue - value;
    let status;
    if (diff >= 800 && myLevel >= (e.level || 0)) status = { t: tx('أقوى منه: اضغط عليه', 'Stronger: pressure them'), c: 'good' };
    else if (diff <= -1200 || (e.level || 0) >= myLevel + 2) status = { t: tx('أقوى منك: لا تقاتله لحالك', 'Stronger than you: don\'t fight alone'), c: 'bad' };
    else status = { t: tx('متقاربين: انتبه', 'Even: careful'), c: 'mid' };
    return {
      champion: { key: e.champion.key, name: e.champion.name, image: e.champion.image },
      level: e.level || 0,
      kda: `${e.kills}/${e.deaths}/${e.assists}`,
      items: e.items.map((id) => dd.item(id)).filter((it) => it && it.kind !== 'trinket' && it.kind !== 'consumable').map((it) => ({ id: it.id, name: it.name, image: it.image, danger: itemDanger(it), does: doesText(it) })),
      value, diff, status,
      threat: Math.round(e.threat * 100),
      tags: tagsFor(e),
      counters: countersForEnemy(dd, me, e, owned),
    };
  }).sort((a, b) => b.threat - a.threat);
}

/** A finished item, as the window shows it, with what it costs you now. */
function entry(dd, id, ownedList, gold, extra = {}) {
  const it = dd.item(id);
  if (!it) return null;
  const p = counter.nextPurchase(dd, id, ownedList, gold);
  return {
    id: it.id, name: it.name, image: it.image, gold: it.gold,
    does: doesText(it),
    cost: p ? p.cost : it.gold,
    affordable: !!(p && p.complete),
    missing: p && !p.complete ? p.remaining : 0,
    buyNow: p && !p.complete ? p.buyNow : null,
    ...extra,
  };
}

/**
 * The champion's core build, always in the same order: first item, boots, second, third.
 * It never changes during the game; enemies only decide the situational items after it.
 */
function coreSteps(dd, plan, ownedList, gold) {
  const owned = new Set(ownedList.map((i) => dd.canonicalId(i)));
  const hasBoots = [...owned].some((id) => dd.isBoots(id));
  const order = [];
  if (plan.core[0]) order.push({ id: plan.core[0], slot: tx('أول غرض أساسي', 'First core item') });
  if (plan.boots) order.push({ id: plan.boots, slot: tx('الحذاء', 'Boots'), boots: true });
  plan.core.slice(1).forEach((id, i) => order.push({ id, slot: i === 0 ? tx('ثاني غرض أساسي', 'Second core item') : tx('ثالث غرض أساسي', 'Third core item') }));
  let nextFound = false;
  return order.map((o) => {
    const done = o.boots ? hasBoots : owned.has(o.id);
    const e = entry(dd, o.id, ownedList, gold, { slot: o.slot, done, boots: !!o.boots });
    if (!e) return null;
    if (!done && !nextFound) { e.next = true; nextFound = true; }
    return e;
  }).filter(Boolean);
}

/**
 * Situational items for this game: what the champion usually builds after the core,
 * ranked by how much it answers these enemies.
 * popular: [{ id, pickRate }] from the build (most played first).
 */
function situational(dd, plan, rec, ownedList, gold, analyzed, limit = 5) {
  const owned = new Set(ownedList.map((i) => dd.canonicalId(i)));
  const core = new Set(plan.core);
  const byName = Object.fromEntries(analyzed.map((e) => [e.champion.name, e]));
  const vs = (names) => (names || []).map((n) => byName[n]).filter(Boolean).map((e) => ({ name: e.champion.name, image: e.champion.image, kda: e.kills === undefined ? '' : `${e.kills}/${e.deaths}/${e.assists}` }));
  const pool = new Map();
  plan.situational.forEach((id, i) => {
    if (core.has(id) || owned.has(id)) return;
    // Items players really build on the champion get a head start, the most played the most.
    pool.set(id, { id, score: 0.3 - i * 0.03, popular: true, reasons: [], against: [], critical: false, important: false });
  });
  for (const c of rec.items) {
    if (core.has(c.id) || owned.has(c.id)) continue;
    const p = pool.get(c.id) || { id: c.id, score: 0, popular: false, reasons: [], against: [], critical: false, important: false };
    p.score += c.score;
    p.reasons = c.reasons;
    p.against = c.against;
    p.critical = c.critical;
    p.important = c.important;
    p.threats = c.threats || [];
    pool.set(c.id, p);
  }
  const ranked = [...pool.values()].sort((a, b) => b.score - a.score);
  // Two items sharing a unique passive can not both be built.
  const used = new Set();
  const out = [];
  for (const r of ranked) {
    const it = dd.item(r.id);
    if (!it || !dd.isLegendary(r.id)) continue;
    if (it.passives.some((x) => used.has(x))) continue;
    it.passives.forEach((x) => used.add(x));
    const tag = r.critical ? { t: tx('مهم جدًا', 'Very important'), c: 'crit' } : r.important ? { t: tx('مهم', 'Important'), c: 'imp' } : r.popular ? { t: plan.statsBased ? tx('يبنونه على البطل', 'Popular on champion') : tx('يناسب البطل', 'Fits champion'), c: 'low' } : { t: tx('مفيد', 'Useful'), c: 'low' };
    const reason = r.reasons[0] || (plan.statsBased ? tx('من الأغراض اللي يبنيها اللاعبين على البطل بعد البِلد الأساسي', 'Built by players on this champion after the core') : tx('يناسب البطل بعد البِلد الأساسي', 'Fits the champion after the core'));
    out.push(entry(dd, r.id, ownedList, gold, { tag, reason, reasons: r.reasons, threats: r.threats || [], popular: r.popular, against: vs(r.against), critical: r.critical, important: r.important }));
    if (out.length >= limit) break;
  }
  return out.filter(Boolean);
}

/**
 * Before the core is done, a very important answer is bought as its cheap part only
 * (e.g. Executioner's Calling for anti-heal), and finished after the core.
 */
function rushComponent(dd, me, sit, coreDone, ownedList) {
  if (coreDone) return null;
  const owned = new Set(ownedList.map((i) => dd.canonicalId(i)));
  for (const s of sit) {
    if (!s.critical) continue;
    const rec = counter.RULE_BY_ID;
    const full = dd.item(s.id);
    // Only answers that work from their part alone: anti-heal, shield breaking, cleanse.
    const threats = (s.threats || []).filter((t) => RUSHABLE.includes(t) && rec[t]);
    const parts = (full ? full.from : []).map((id) => dd.items[id]).filter((it) => it && it.gold <= 1300 && !owned.has(it.id));
    let best = null;
    for (const part of parts) {
      const m = threats.reduce((a, t) => Math.max(a, rec[t].match(part, me) || 0), 0);
      if (m > 0 && (!best || part.gold < best.gold)) best = part;
    }
    if (best) return { id: best.id, name: best.name, image: best.image, gold: best.gold, forItem: { id: full.id, name: full.name, image: full.image }, against: s.against, reason: s.reason };
  }
  return null;
}

const RUSHABLE = ['healing', 'shielding', 'cc'];

/** One shopping order: the core first, then the situational items. */
function buyPriority(core, sit, limit = 6) {
  const list = [];
  for (const c of core) if (!c.done) list.push({ ...c, tag: { t: c.slot, c: c.boots ? 'boots' : 'core' }, reason: c.boots ? tx('من البِلد الأساسي', 'Part of the core build') : tx('البِلد الأساسي للبطل: لا تغيّره', 'Champion\'s core build: keep it'), against: [] });
  for (const s of sit) list.push(s);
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
    if (starter) out.push({ sell: { id: starter.id, name: starter.name, image: starter.image }, buy: null, reason: tx('مخزونك ممتلئ: بيع غرض البداية وافسح مكان لغرض أقوى', 'Inventory full: sell the starter item to make room') });
  }
  // Six finished items late in the game: trade the weakest for a very important counter.
  const legendaries = real.filter((id) => dd.isLegendary(id));
  const crit = rec.items.find((c) => c.critical);
  if (legendaries.length >= 6 && crit && gameMinutes >= 25) {
    const weakest = legendaries.map((id) => ({ it: dd.item(id), f: fit(dd.item(id), weights) })).sort((a, b) => a.f - b.f)[0];
    if (weakest) out.push({ sell: { id: weakest.it.id, name: weakest.it.name, image: weakest.it.image }, buy: { id: crit.id, name: crit.name, image: crit.image }, reason: tx(`${crit.name} مهم جدًا ضد ${joinList(crit.against)}`, `${crit.name} is very important vs ${joinList(crit.against)}`) });
  }
  return out;
}

module.exports = { itemDanger, doesText, SURVIVE, KILL, itemsValue, enemyCards, buyPriority, coreSteps, situational, rushComponent, swaps, countersForEnemy, tagsFor };
