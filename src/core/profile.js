'use strict';
// How well an item fits a champion: its stats scored against the stat weights
// of the champion's archetype, or of the build the champion actually uses.
const { ARCHETYPES } = require('./champs');

// Gold value of one point of each stat, so stats are comparable.
const STAT_GOLD = {
  ad: 35, ap: 20, as: 25, crit: 40, critDmg: 30, armor: 20, mr: 20, hp: 2.67, haste: 50,
  lethality: 30, armorPenPct: 40, magicPen: 30, magicPenPct: 45, lifesteal: 55, omnivamp: 60,
  tenacity: 20, ms: 12, msPct: 40, mana: 1.4, hsp: 60, manaRegen: 3, hpRegen: 1.5,
};

function weightsFor(archetype) {
  return (ARCHETYPES[archetype] || ARCHETYPES.fighter).w;
}

/** Profile weights learned from a list of item ids (e.g. a real build). */
function weightsFromItems(dd, itemIds) {
  const sum = {};
  for (const id of itemIds) {
    const it = dd.item(id);
    if (!it) continue;
    for (const [k, v] of Object.entries(it.stats)) {
      if (!STAT_GOLD[k]) continue;
      sum[k] = (sum[k] || 0) + v * STAT_GOLD[k];
    }
  }
  const max = Math.max(1, ...Object.values(sum));
  const w = {};
  for (const [k, v] of Object.entries(sum)) w[k] = Math.min(1, v / max);
  return w;
}

function blendWeights(a, b, t) {
  const out = {};
  for (const k of new Set([...Object.keys(a), ...Object.keys(b)])) out[k] = (a[k] || 0) * (1 - t) + (b[k] || 0) * t;
  return out;
}

/** 0..1: share of the item's stat gold the champion actually wants. */
function fit(item, weights) {
  let used = 0;
  let total = 0;
  for (const [k, v] of Object.entries(item.stats)) {
    if (!STAT_GOLD[k]) continue;
    const g = v * STAT_GOLD[k];
    total += g;
    used += g * (weights[k] || 0);
  }
  if (total === 0) return 0;
  return used / total;
}

module.exports = { weightsFor, weightsFromItems, blendWeights, fit, STAT_GOLD };
