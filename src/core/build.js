'use strict';
const { tx, joinList, andJoin, bi } = require('./i18n');
// Best build for a champion, merged from every source we have:
//   1. real high-elo match statistics (Riot API, current patch)
//   2. your own games on the champion
//   3. Riot's official rune recommendation (from the League client)
//   4. a build worked out from the champion's class and the item stats (always available)
const champs = require('./champs');
const { weightsFor, weightsFromItems, blendWeights, fit } = require('./profile');

const STYLES = bi({ aggressive: ['هجومي', 'Aggressive'], balanced: ['افتراضي', 'Standard'], defensive: ['دفاعي', 'Defensive'] });
const STYLE_INFO = bi({
  auto: ['البرنامج يختار الأسلوب حسب فريق العدو وحالة المباراة', 'Picks the style from the enemy team and the game state'],
  balanced: ['الأشهر عند لاعبي الرانكات العالية: الأكثر استخدامًا والأكثر فوزًا', 'Most played by high-elo players: most used and most winning'],
  aggressive: ['لما تكون متقدم أو الخصم ضعيف: ضرر أعلى ورونات تبدأ القتال', 'When ahead or the enemy is weak: more damage, runes that start fights'],
  defensive: ['لما تكون متأخر أو الخصم يقتلك بسرعة: تبي تعيش وتقاتل أطول', 'When behind or bursted fast: survive and fight longer'],
});

// Starting items per archetype and style.
const STARTERS = {
  marksman:   { aggressive: [1055, 2003], balanced: [1055, 2003], defensive: [1055, 2003] },
  onhit:      { aggressive: [1055, 2003], balanced: [1055, 2003], defensive: [1054, 2003] },
  adassassin: { aggressive: [1055, 2003], balanced: [1055, 2003], defensive: [1054, 2003] },
  fighter:    { aggressive: [1055, 2003], balanced: [1055, 2003], defensive: [1054, 2003] },
  apassassin: { aggressive: [1056, 2003, 2003], balanced: [1056, 2003, 2003], defensive: [1054, 2003] },
  mage:       { aggressive: [1056, 2003, 2003], balanced: [1056, 2003, 2003], defensive: [1056, 2003, 2003] },
  battlemage: { aggressive: [1056, 2003, 2003], balanced: [1056, 2003, 2003], defensive: [1054, 2003] },
  tank:       { aggressive: [1054, 2003], balanced: [1054, 2003], defensive: [1054, 2003] },
  enchanter:  { aggressive: [3865, 2003, 2003], balanced: [3865, 2003, 2003], defensive: [3865, 2003, 2003] },
  apsupport:  { aggressive: [3865, 2003, 2003], balanced: [3865, 2003, 2003], defensive: [3865, 2003, 2003] },
};
const JUNGLE_STARTER = [1101, 2003];

const BOOTS = {
  marksman: "Berserker's Greaves", onhit: "Berserker's Greaves", adassassin: 'Ionian Boots of Lucidity',
  apassassin: "Sorcerer's Shoes", mage: "Sorcerer's Shoes", battlemage: "Mercury's Treads",
  fighter: 'Plated Steelcaps', tank: 'Plated Steelcaps', enchanter: 'Ionian Boots of Lucidity',
  apsupport: "Sorcerer's Shoes",
};

// Rune pages per archetype and style (checked against the live rune tree).
// perks: 4 from the primary tree (keystone first), then 2 from the secondary tree.
const R = (primary, sub, perks, shards) => ({ primary, sub, perks, shards });
const RUNES = {
  marksman: {
    aggressive: R(8000, 8100, [8008, 9111, 9104, 8017, 8139, 8135], [5005, 5008, 5011]),
    balanced:   R(8000, 8300, [8008, 9111, 9104, 8014, 8345, 8347], [5005, 5008, 5011]),
    defensive:  R(8000, 8400, [8021, 9111, 9103, 8299, 8473, 8242], [5005, 5001, 5013]),
  },
  onhit: {
    aggressive: R(8000, 8100, [8008, 9111, 9104, 8017, 8139, 8106], [5005, 5008, 5011]),
    balanced:   R(8000, 8200, [8008, 9111, 9104, 8299, 8226, 8236], [5005, 5008, 5011]),
    defensive:  R(8000, 8400, [8021, 9111, 9103, 8299, 8444, 8242], [5005, 5001, 5013]),
  },
  adassassin: {
    aggressive: R(8100, 8000, [8112, 8143, 8140, 8106, 9111, 8014], [5008, 5008, 5011]),
    balanced:   R(8100, 8300, [8112, 8139, 8140, 8106, 8345, 8347], [5008, 5008, 5011]),
    defensive:  R(8100, 8400, [8112, 8139, 8140, 8106, 8473, 8242], [5008, 5001, 5013]),
  },
  apassassin: {
    aggressive: R(8100, 8200, [8112, 8143, 8140, 8106, 8226, 8237], [5008, 5008, 5011]),
    balanced:   R(8100, 8300, [8112, 8139, 8140, 8106, 8345, 8347], [5008, 5008, 5011]),
    defensive:  R(8200, 8400, [8229, 8226, 8210, 8237, 8473, 8242], [5008, 5001, 5013]),
  },
  mage: {
    aggressive: R(8200, 8100, [8229, 8226, 8210, 8237, 8139, 8106], [5008, 5008, 5011]),
    balanced:   R(8200, 8300, [8229, 8226, 8210, 8237, 8345, 8347], [5008, 5008, 5011]),
    defensive:  R(8200, 8400, [8229, 8226, 8210, 8236, 8473, 8242], [5007, 5001, 5013]),
  },
  battlemage: {
    aggressive: R(8000, 8100, [8010, 9111, 9105, 8299, 8139, 8106], [5008, 5008, 5011]),
    balanced:   R(8000, 8400, [8010, 9111, 9105, 8299, 8473, 8242], [5008, 5008, 5011]),
    defensive:  R(8400, 8000, [8437, 8446, 8429, 8451, 9111, 9105], [5008, 5001, 5013]),
  },
  fighter: {
    aggressive: R(8000, 8100, [8010, 9111, 9104, 8299, 8139, 8106], [5008, 5008, 5011]),
    balanced:   R(8000, 8400, [8010, 9111, 9104, 8299, 8444, 8242], [5008, 5008, 5011]),
    defensive:  R(8400, 8000, [8437, 8446, 8429, 8451, 9111, 9104], [5008, 5001, 5013]),
  },
  tank: {
    aggressive: R(8400, 8300, [8439, 8401, 8473, 8242, 8304, 8347], [5008, 5011, 5011]),
    balanced:   R(8400, 8300, [8437, 8446, 8429, 8451, 8345, 8347], [5008, 5001, 5011]),
    defensive:  R(8400, 8300, [8437, 8463, 8429, 8453, 8345, 8347], [5007, 5001, 5013]),
  },
  enchanter: {
    aggressive: R(8200, 8300, [8229, 8226, 8210, 8237, 8345, 8347], [5008, 5008, 5011]),
    balanced:   R(8200, 8300, [8214, 8226, 8210, 8236, 8345, 8347], [5008, 5008, 5011]),
    defensive:  R(8400, 8200, [8465, 8463, 8473, 8453, 8226, 8210], [5007, 5001, 5013]),
  },
  apsupport: {
    aggressive: R(8100, 8200, [8112, 8126, 8140, 8106, 8226, 8237], [5008, 5008, 5011]),
    balanced:   R(8200, 8300, [8229, 8226, 8210, 8237, 8345, 8347], [5008, 5008, 5011]),
    defensive:  R(8200, 8400, [8214, 8226, 8210, 8236, 8473, 8242], [5007, 5001, 5013]),
  },
};

// Keystones that start fights vs keystones that survive them.
const AGGRESSIVE_KEYS = new Set([8005, 8008, 8010, 8112, 8128, 9923, 8229, 8230, 8992, 8369]);
const DEFENSIVE_KEYS = new Set([8437, 8439, 8465, 8021, 8214, 8351]);
const AGGRESSIVE_SUBS = new Set([8100, 8000, 8200]);
const DEFENSIVE_SUBS = new Set([8400, 8300]);

const DAMAGE_STATS = ['ad', 'ap', 'as', 'crit', 'critDmg', 'lethality', 'armorPenPct', 'magicPen', 'magicPenPct'];
const DEFENSE_STATS = ['hp', 'armor', 'mr', 'tenacity', 'hpRegen'];

/** Shift stat weights toward damage (aggressive) or survival (defensive). */
function styleWeights(weights, style) {
  if (style === 'balanced') return weights;
  const w = { ...weights };
  for (const k of DAMAGE_STATS) if (w[k]) w[k] *= style === 'aggressive' ? 1.35 : 0.8;
  for (const k of DEFENSE_STATS) {
    if (style === 'aggressive') w[k] = (w[k] || 0) * 0.45;
    else w[k] = Math.min(1.1, (w[k] || 0) * 1.25 + 0.25);
  }
  return w;
}

/** 0..1: how much of an item's stats are damage. */
function offenseOf(dd, ids) {
  const { STAT_GOLD } = require('./profile');
  let dmg = 0;
  let all = 0;
  for (const id of ids) {
    const it = dd.item(id);
    if (!it) continue;
    for (const [k, v] of Object.entries(it.stats)) {
      if (!STAT_GOLD[k]) continue;
      all += v * STAT_GOLD[k];
      if (DAMAGE_STATS.includes(k)) dmg += v * STAT_GOLD[k];
    }
  }
  return all ? dmg / all : 0.5;
}

function runeStyleScore(page) {
  let s = 0;
  if (AGGRESSIVE_KEYS.has(page.perks[0])) s += 1;
  if (DEFENSIVE_KEYS.has(page.perks[0])) s -= 1;
  if (AGGRESSIVE_SUBS.has(page.sub)) s += 0.4;
  if (DEFENSIVE_SUBS.has(page.sub)) s -= 0.4;
  return s;
}

const SHARD_NAMES = bi({
  5008: ['قوة تكيفية', 'Adaptive Force'], 5005: ['سرعة هجوم', 'Attack Speed'], 5007: ['تسارع المهارات', 'Ability Haste'], 5010: ['سرعة حركة', 'Move Speed'],
  5001: ['صحة متزايدة', 'Health Scaling'], 5011: ['صحة', 'Health'], 5013: ['صلابة ومقاومة إبطاء', 'Tenacity and Slow Resist'],
});

const SPELLS = { flash: 4, ignite: 14, tp: 12, heal: 7, exhaust: 3, smite: 11, barrier: 21, cleanse: 1, ghost: 6, mark: 32, clarity: 13 };

/** ARAM: Mark (snowball) for those who jump in, sustain spells for the back line. */
function aramSpells(arch, style) {
  const melee = ['tank', 'fighter', 'adassassin', 'onhit'].includes(arch);
  if (melee) return style === 'defensive' ? [SPELLS.flash, SPELLS.mark] : style === 'aggressive' ? [SPELLS.mark, SPELLS.ignite] : [SPELLS.flash, SPELLS.mark];
  if (arch === 'apassassin') return [SPELLS.flash, style === 'defensive' ? SPELLS.barrier : SPELLS.ignite];
  if (arch === 'marksman') return [SPELLS.flash, style === 'aggressive' ? SPELLS.ignite : SPELLS.heal];
  if (['enchanter', 'apsupport'].includes(arch)) return [SPELLS.flash, style === 'aggressive' ? SPELLS.ignite : style === 'defensive' ? SPELLS.heal : SPELLS.exhaust];
  return [SPELLS.flash, style === 'aggressive' ? SPELLS.ignite : style === 'defensive' ? SPELLS.barrier : SPELLS.clarity];
}

const ARAM_GOLD = 1400;
/** ARAM starts with 1400 gold and no lane items: parts of the first item, then boots and potions. */
function aramStarter(dd, firstItem) {
  const out = [];
  let gold = ARAM_GOLD;
  const it = dd.items[firstItem];
  const parts = it ? it.from.map((id) => dd.items[id]).filter(Boolean).sort((a, b) => b.gold - a.gold) : [];
  for (const p of parts) if (p.gold <= gold - 50) { out.push(p.id); gold -= p.gold; }
  if (!out.length && parts.length) {
    // Parts too expensive: buy their own parts.
    for (const p of parts) for (const c of p.from.map((id) => dd.items[id]).filter(Boolean)) if (c.gold <= gold - 50) { out.push(c.id); gold -= c.gold; }
  }
  if (gold >= 350 && dd.items[1001]) { out.push(1001); gold -= dd.items[1001].gold; }
  while (gold >= 50 && out.filter((x) => x === 2003).length < 3 && dd.items[2003]) { out.push(2003); gold -= 50; }
  return out;
}

function defaultSpells(arch, role, style = 'balanced') {
  if (role === 'ARAM') return aramSpells(arch, style);
  if (role === 'JUNGLE') return [SPELLS.flash, SPELLS.smite];
  if (role === 'BOTTOM') return [SPELLS.flash, style === 'aggressive' ? SPELLS.ignite : style === 'defensive' ? SPELLS.barrier : SPELLS.heal];
  if (role === 'UTILITY') {
    if (style === 'aggressive') return [SPELLS.flash, SPELLS.ignite];
    return [SPELLS.flash, ['tank', 'enchanter'].includes(arch) || style === 'defensive' ? SPELLS.exhaust : SPELLS.ignite];
  }
  if (role === 'TOP') return [SPELLS.flash, style === 'aggressive' ? SPELLS.ignite : SPELLS.tp];
  if (style === 'aggressive') return [SPELLS.flash, SPELLS.ignite];
  if (style === 'defensive') return [SPELLS.flash, ['adassassin', 'apassassin'].includes(arch) ? SPELLS.barrier : SPELLS.tp];
  return [SPELLS.flash, ['adassassin', 'apassassin'].includes(arch) ? SPELLS.ignite : SPELLS.tp];
}

// What each keystone wants from items: added on top of the champion type,
// so the core build fits both the champion and the runes you chose.
const KEYSTONE_TILT = {
  8005: { ad: 0.2, as: 0.25, crit: 0.2, lethality: 0.1 },                         // Press the Attack
  8008: { as: 0.45, ad: 0.1, crit: 0.2, critDmg: 0.1, hp: 0.1 },                  // Lethal Tempo
  8021: { crit: 0.3, as: 0.2, lifesteal: 0.35, ms: 0.2, msPct: 0.2 },             // Fleet Footwork
  8010: { ad: 0.2, hp: 0.3, haste: 0.2, omnivamp: 0.35, lifesteal: 0.2 },         // Conqueror
  8112: { lethality: 0.45, ad: 0.2, ap: 0.2, magicPen: 0.35, haste: 0.1 },        // Electrocute
  8128: { lethality: 0.35, ap: 0.25, magicPen: 0.25 },                            // Dark Harvest
  9923: { as: 0.25, lethality: 0.25, ad: 0.2 },                                   // Hail of Blades
  8214: { ap: 0.2, haste: 0.3, hsp: 0.35, mana: 0.2, manaRegen: 0.2 },            // Summon Aery
  8229: { ap: 0.3, haste: 0.45, magicPen: 0.2, mana: 0.1 },                       // Arcane Comet
  8230: { haste: 0.45, ms: 0.2, msPct: 0.2, hp: 0.1 },                            // Phase Rush
  8437: { hp: 0.55, armor: 0.2, mr: 0.2, haste: 0.1 },                            // Grasp of the Undying
  8439: { armor: 0.45, mr: 0.45, hp: 0.3 },                                       // Aftershock
  8465: { hsp: 0.35, armor: 0.2, mr: 0.2, haste: 0.3 },                           // Guardian
  8351: { hp: 0.2, haste: 0.25 },                                                 // Glacial Augment
  8360: { haste: 0.3 },                                                           // Unsealed Spellbook
  8369: { crit: 0.2, ap: 0.1, lethality: 0.1 },                                   // First Strike
};

function keystoneWeights(w, keystone) {
  const t = KEYSTONE_TILT[keystone];
  if (!t) return w;
  const out = { ...w };
  // Stats the champion barely uses get only half the push.
  for (const [k, v] of Object.entries(t)) out[k] = Math.min(1, (out[k] || 0) + v * ((out[k] || 0) >= 0.2 ? 1 : 0.5));
  return out;
}

// Generic skill order used until match statistics exist for the champion.
const DEFAULT_SKILLS = { max: 'Q>E>W', first: ['Q', 'W', 'E'], generic: true };

/** Choose items one at a time, each the best fit not clashing with those already chosen. */
function pickItems(dd, weights, count, { exclude = [], damage, filter = null } = {}) {
  const chosen = [];
  const passives = new Set();
  const flags = { armorPenPct: false, magicPenPct: false };
  const pool = dd.legendaries().filter((it) => !exclude.includes(it.id) && (!filter || filter(it)));
  while (chosen.length < count) {
    let best = null;
    for (const it of pool) {
      if (chosen.includes(it)) continue;
      if (it.passives.some((p) => passives.has(p))) continue;
      if (it.stats.armorPenPct && flags.armorPenPct) continue;
      if (it.stats.magicPenPct && flags.magicPenPct) continue;
      if (damage === 'magic' && (it.stats.ad || it.stats.lethality) && !it.stats.ap) continue;
      if (damage === 'physical' && it.stats.ap && !it.stats.ad && !it.stats.as) continue;
      // Value per gold: items that pack more wanted stats rank higher.
      const score = fit(it, weights) * (0.75 + Math.min(0.4, it.gold / 10000));
      if (!best || score > best.score) best = { it, score };
    }
    if (!best) break;
    chosen.push(best.it);
    best.it.passives.forEach((p) => passives.add(p));
    if (best.it.stats.armorPenPct) flags.armorPenPct = true;
    if (best.it.stats.magicPenPct) flags.magicPenPct = true;
  }
  return chosen.map((i) => i.id);
}

/** A rune page is valid if every rune exists and sits in the right tree and row. */
function validRunes(dd, page) {
  if (!page) return null;
  const perks = page.perks || [];
  if (perks.length !== 6 || !dd.runeStyles[page.primary] || !dd.runeStyles[page.sub] || page.primary === page.sub) return null;
  for (let i = 0; i < 4; i++) {
    const r = dd.runes[perks[i]];
    if (!r || r.style !== page.primary || r.slot !== i) return null;
  }
  const a = dd.runes[perks[4]];
  const b = dd.runes[perks[5]];
  if (!a || !b || a.style !== page.sub || b.style !== page.sub || a.slot === 0 || b.slot === 0 || a.slot === b.slot) return null;
  return { ...page, perks: perks.slice() };
}

const SHARD_ROWS = [[5008, 5005, 5007], [5008, 5010, 5001], [5011, 5013, 5001]];
const SHARD_ICONS = {
  5008: 'StatModsAdaptiveForceIcon', 5005: 'StatModsAttackSpeedIcon', 5007: 'StatModsCDRScalingIcon',
  5010: 'StatModsMovementSpeedIcon', 5001: 'StatModsHealthScalingIcon', 5011: 'StatModsHealthPlusIcon', 5013: 'StatModsTenacityIcon',
};
const shardIcon = (id) => `https://ddragon.leagueoflegends.com/cdn/img/perk-images/StatMods/${SHARD_ICONS[id]}.png`;

/** Every rune of both trees, with the chosen ones marked, to draw the page like the client does. */
function runeTree(dd, page) {
  const styles = Object.values(dd.runeStyles).map((st) => ({ id: st.id, name: st.name, icon: st.icon }));
  const row = (ids) => ids.map((id) => ({ id, name: dd.runes[id].name, icon: dd.runes[id].icon, on: page.perks.includes(id) }));
  return {
    styles,
    primary: dd.runeStyles[page.primary].slots.map(row),
    sub: dd.runeStyles[page.sub].slots.slice(1).map(row),
    shards: SHARD_ROWS.map((r, i) => r.map((id) => ({ id, name: SHARD_NAMES[id], icon: shardIcon(id), on: (page.shards || [])[i] === id }))),
  };
}

function describeRunes(dd, page) {
  if (!page) return null;
  return {
    tree: runeTree(dd, page),
    primary: dd.runeStyles[page.primary] && { id: page.primary, name: dd.runeStyles[page.primary].name, icon: dd.runeStyles[page.primary].icon },
    sub: dd.runeStyles[page.sub] && { id: page.sub, name: dd.runeStyles[page.sub].name, icon: dd.runeStyles[page.sub].icon },
    perks: page.perks.map((p) => dd.runes[p] && { id: p, name: dd.runes[p].name, icon: dd.runes[p].icon }).filter(Boolean),
    shards: (page.shards || []).map((s) => ({ id: s, name: SHARD_NAMES[s] || String(s) })),
    raw: page,
    source: page.source,
    winRate: page.winRate, games: page.games,
  };
}

function itemView(dd, id, extra = {}) {
  const it = dd.item(id);
  if (!it) return null;
  return { id: it.id, name: it.name, image: it.image, gold: it.gold, ...extra };
}

/** Pick from a statistics list the entry that best matches the style. */
function pickByStyle(list, style, score) {
  if (!list || !list.length) return null;
  if (style === 'balanced') return list[0];
  const top = list[0].games;
  // Only options played often enough to trust (at least 15% of the most played).
  const pool = list.filter((x) => x.games >= Math.max(3, top * 0.15));
  const sorted = pool.slice().sort((x, y) => (style === 'aggressive' ? score(y) - score(x) : score(x) - score(y)));
  return sorted[0];
}

/**
 * Build recommendation for a champion in a role and play style.
 * style: 'aggressive' | 'balanced' | 'defensive'
 * stats: aggregated statistics for this champion/role (or null)
 * personal: your own statistics on this champion (or null)
 * riotRunes: Riot's recommended rune page from the client (or null)
 */
function bestBuild(dd, champion, role, { stats = null, personal = null, riotRunes = null, style = 'balanced', customRunes = null } = {}) {
  if (!STYLES[style]) style = 'balanced';
  const arch = champs.archetypeFor(champion, role);
  const damage = champs.adShare(champion) >= 0.5 ? 'physical' : 'magic';
  const sources = [];
  let core = [];
  let coreBuild = null;
  let situational = [];
  let boots = null;
  let starter = null;
  let runes = null;
  let skillOrder = null;
  let spells = null;
  let confidence = 'rules';

  const statsUsable = stats && stats.games >= 15;
  // Runes you picked yourself (in the client or in game) decide the build.
  if (customRunes) {
    runes = validRunes(dd, { ...customRunes, source: 'client' });
    sources.push(tx('البِلد مبني على الرونز اللي اخترتها أنت', 'Build based on the runes you picked'));
  }
  if (statsUsable) {
    sources.push(tx(`إحصائيات ${stats.games} مباراة من الرانكات العالية (باتش ${stats.patch})`, `Stats from ${stats.games} high-elo games (patch ${stats.patch})`));
    confidence = stats.games >= 150 ? 'high' : stats.games >= 50 ? 'medium' : 'low';
    // Runes first: the core build is the one played with this rune page.
    const pages = (stats.runePages || []).map((pg) => validRunes(dd, pg)).filter(Boolean);
    const page = pickByStyle(pages, style, runeStyleScore);
    if (!runes && page && (style === 'balanced' || runeStyleScore(page) * (style === 'aggressive' ? 1 : -1) >= 0)) runes = { ...page, source: 'stats' };
    const ks0 = (customRunes && (customRunes.keystone || (customRunes.perks || [])[0])) || (runes && runes.perks[0]);
    const ksTable = ks0 && stats.keystones && stats.keystones[ks0];
    const ksBuilds = ksTable && ksTable.builds.filter((x) => x.games >= 5);
    const build = ksBuilds && ksBuilds.length ? pickByStyle(ksBuilds, style === 'balanced' ? 'balanced' : style, (x) => offenseOf(dd, x.ids)) : pickByStyle(stats.builds, style, (x) => offenseOf(dd, x.ids));
    if (ksBuilds && ksBuilds.length) sources.push(tx(`البِلد الأساسي من اللاعبين اللي استخدموا نفس الرونز (${dd.runes[ks0] ? dd.runes[ks0].name : ''})`, `Core build from players using the same runes (${dd.runes[ks0] ? dd.runes[ks0].name : ''})`));
    if (build) {
      core = build.ids.slice();
      coreBuild = { games: build.games, winRate: build.winRate, pickRate: build.games / stats.games };
    } else if (stats.core && stats.core.length) core = stats.core.map((c) => c.id);
    const ksItems = ksTable && ksTable.items.filter((i) => i.games >= 5);
    const items = (ksItems && ksItems.length >= 4 ? ksItems : stats.items || []).filter((i) => !core.includes(i.id));
    // Situational items: popular first, then ordered by how well they suit the style.
    situational = style === 'balanced' ? items.slice(0, 6)
      : items.slice(0, 10).sort((x, y) => (style === 'aggressive' ? 1 : -1) * (offenseOf(dd, [y.id]) - offenseOf(dd, [x.id]))).slice(0, 6);
    boots = pickByStyle(stats.bootsList, style, (x) => offenseOf(dd, [x.id])) || stats.boots;
    starter = pickByStyle(stats.starters, style, (x) => offenseOf(dd, x.items)) || stats.starter;
    if (stats.skillOrder) skillOrder = stats.skillOrder;
    spells = pickByStyle(stats.spellsList, style, (x) => (x.ids.includes(14) ? 1 : 0) - (x.ids.some((i) => [12, 21, 3].includes(i)) ? 0.5 : 0)) || stats.spells;
  }

  // Item fit is learned from the real build when we have one, then tilted to the style.
  let weights = weightsFor(arch);
  if (core.length >= 2) weights = blendWeights(weights, weightsFromItems(dd, core), 0.6);
  weights = styleWeights(weights, style);

  // Your own games: shown separately, and used when no global stats exist.
  if (personal && personal.games >= 3) {
    sources.push(tx(`مبارياتك على البطل: ${personal.games} (فوز ${Math.round(personal.winRate * 100)}%)`, `Your games on the champion: ${personal.games} (${Math.round(personal.winRate * 100)}% wins)`));
    if (!core.length && personal.core && personal.core.length && style === 'balanced') core = personal.core.map((c) => c.id);
  }

  // Riot's own page fits the default style; other styles use pages made for them.
  if (!runes && riotRunes && style === 'balanced') {
    runes = validRunes(dd, { ...riotRunes, source: 'riot' });
    if (runes) sources.push(tx('رونات Riot الرسمية المقترحة للبطل', 'Riot\'s official recommended runes'));
  }

  // The runes are known before the items: the core has to fit them too.
  if (!runes) runes = validRunes(dd, { ...RUNES[arch][style], source: 'rules' });
  const keystone = (customRunes && (customRunes.keystone || (customRunes.perks || [])[0])) || (runes && runes.perks && runes.perks[0]);
  if (keystone && core.length < 3) weights = keystoneWeights(weights, keystone);

  // Fill what is missing from the class rules.
  if (core.length < 3) {
    const extra = pickItems(dd, weights, 3 - core.length, { exclude: core, damage });
    core = core.concat(extra);
    if (!statsUsable) sources.push(tx(`بناء محسوب من نوع البطل (${champs.ARCHETYPES[arch].label}) والرونز (${dd.runes[keystone] ? dd.runes[keystone].name : '-'}) وخصائص الأغراض`, `Build worked out from the champion type (${champs.ARCHETYPES[arch].label}), the runes (${dd.runes[keystone] ? dd.runes[keystone].name : '-'}) and item stats`));
  }
  // Defensive style: make sure the build has a real survival item early.
  if (style === 'defensive' && !statsUsable) {
    const survives = (it) => it.flags.lifeline || it.flags.stasis || it.flags.spellShield || ((it.stats.armor || 0) + (it.stats.mr || 0) >= 40);
    if (!core.some((id) => survives(dd.items[id]))) {
      const pick = pickItems(dd, weights, 1, { exclude: core, damage, filter: survives })[0];
      if (pick) core[core.length - 1] = pick;
    }
  }
  if (situational.length < 4) {
    const more = pickItems(dd, weights, 6, { exclude: core.concat(situational.map((s) => s.id)), damage });
    situational = situational.concat(more.map((id) => ({ id }))).slice(0, 6);
  }
  if (!boots) {
    let name = BOOTS[arch];
    if (style === 'defensive' && !['enchanter', 'apsupport'].includes(arch)) name = damage === 'physical' && arch !== 'tank' ? 'Plated Steelcaps' : "Mercury's Treads";
    if (style === 'aggressive' && ['fighter', 'tank', 'battlemage'].includes(arch)) name = damage === 'physical' ? 'Ionian Boots of Lucidity' : "Sorcerer's Shoes";
    const b = dd.boots().find((x) => x.nameEn === name);
    boots = b ? { id: b.id } : null;
  }
  if (!starter) starter = { items: role === 'ARAM' ? aramStarter(dd, core[0]) : role === 'JUNGLE' ? JUNGLE_STARTER : STARTERS[arch][style] };
  if (!spells) spells = { ids: defaultSpells(arch, role, style) };
  if (!skillOrder) skillOrder = DEFAULT_SKILLS;
  if (style !== 'balanced') sources.push(tx(`أسلوب ${STYLES[style]}: ${style === 'aggressive' ? 'ضرر أعلى ورونات تبدأ القتال' : 'صمود أعلى ورونات تحميك'}`, `${STYLES[style]} style: ${style === 'aggressive' ? 'more damage, runes that start fights' : 'more survival, runes that protect you'}`));

  return {
    champion: { key: champion.key, id: champion.id, name: champion.name, image: champion.image },
    role,
    style,
    styleName: STYLES[style],
    archetype: arch,
    archetypeLabel: champs.ARCHETYPES[arch].label,
    damage,
    confidence,
    sources,
    weights,
    core: core.map((id) => {
      const s = stats && stats.items && stats.items.find((c) => c.id === id);
      return itemView(dd, id, s ? { winRate: s.winRate, pickRate: s.pickRate } : {});
    }).filter(Boolean),
    coreBuild,
    situational: situational.map((s) => itemView(dd, s.id, { winRate: s.winRate, pickRate: s.pickRate })).filter(Boolean),
    boots: boots && itemView(dd, boots.id, { winRate: boots.winRate, pickRate: boots.pickRate }),
    starter: { items: starter.items.map((id) => itemView(dd, id)).filter(Boolean), winRate: starter.winRate },
    runes: describeRunes(dd, runes),
    skillOrder,
    spells: { ids: spells.ids, list: spells.ids.map((id) => dd.spells[id]).filter(Boolean), winRate: spells.winRate },
    stats: stats ? { games: stats.games, winRate: stats.winRate, patch: stats.patch } : null,
    personal: personal ? { games: personal.games, winRate: personal.winRate, core: (personal.core || []).map((c) => itemView(dd, c.id)).filter(Boolean) } : null,
  };
}

/** The three styles at once, so the window can switch between them instantly. */
function allStyles(dd, champion, role, opts = {}) {
  const out = {};
  for (const style of Object.keys(STYLES)) out[style] = bestBuild(dd, champion, role, { ...opts, style });
  return out;
}

/** Order to buy things in, components included: starter, first item, boots, then the rest. */
function purchaseOrder(dd, build) {
  const order = [];
  const push = (id) => { if (id && !order.includes(id)) order.push(id); };
  const parts = (id) => {
    const it = dd.items[id];
    if (!it) return;
    // Cheapest components first, as you buy them on early backs.
    for (const c of it.from.slice().sort((a, b) => (dd.items[a] ? dd.items[a].gold : 0) - (dd.items[b] ? dd.items[b].gold : 0))) parts(c);
    push(id);
  };
  const core = build.core.map((i) => i.id);
  if (core[0]) parts(core[0]);
  if (build.boots) parts(build.boots.id);
  for (const id of core.slice(1)) parts(id);
  return order.map((id) => dd.items[id]).filter(Boolean).map((it) => ({ id: it.id, name: it.name, image: it.image, gold: it.gold, big: it.kind === 'legendary' || (it.kind === 'boots' && it.id !== 1001) }));
}

/** Plan of items to buy in order, used in game to know what comes next. */
function purchasePlan(build) {
  const ids = build.core.map((i) => i.id);
  if (build.boots) ids.splice(Math.min(1, ids.length), 0, build.boots.id);
  for (const s of build.situational) if (!ids.includes(s.id)) ids.push(s.id);
  return ids;
}

module.exports = { KEYSTONE_TILT, keystoneWeights, STYLE_INFO, purchaseOrder, runeTree, bestBuild, allStyles, purchasePlan, pickItems, RUNES, STYLES, SHARD_NAMES, describeRunes, validRunes, styleWeights, offenseOf };
