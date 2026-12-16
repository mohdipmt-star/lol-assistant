'use strict';
// Which ability to level next, from the build's skill order.

/** Ultimate points allowed at a champion level (levels 6, 11, 16). */
function ultAllowed(level) { return level >= 16 ? 3 : level >= 11 ? 2 : level >= 6 ? 1 : 0; }

/**
 * order: { max: 'Q>E>W', first: ['Q','E','W'] }
 * levels: { Q, W, E, R } current ability levels
 * champLevel: champion level
 * Returns { key, pointsLeft } or null when no skill point is waiting.
 */
function nextSkill(order, levels, champLevel) {
  const lv = { Q: levels.Q || 0, W: levels.W || 0, E: levels.E || 0, R: levels.R || 0 };
  const spent = lv.Q + lv.W + lv.E + lv.R;
  const pointsLeft = champLevel - spent;
  if (pointsLeft <= 0) return null;
  if (lv.R < ultAllowed(champLevel)) return { key: 'R', pointsLeft };
  const max = (order && order.max ? order.max.split('>') : ['Q', 'E', 'W']).filter((k) => 'QWE'.includes(k));
  const cap = Math.min(5, Math.ceil(champLevel / 2)); // a basic ability can reach level n at champion level 2n-1
  // First levels: follow the opening order, so each ability is learned once early.
  const first = order && order.first && order.first.length ? order.first : max;
  if (spent - lv.R < 3) {
    const want = { Q: 0, W: 0, E: 0 };
    for (const k of first.slice(0, spent - lv.R + 1)) want[k] = (want[k] || 0) + 1;
    for (const k of first) if (lv[k] < want[k] && lv[k] < cap) return { key: k, pointsLeft };
  }
  for (const k of max) if (lv[k] < cap) return { key: k, pointsLeft };
  for (const k of ['Q', 'W', 'E']) if (lv[k] < cap) return { key: k, pointsLeft };
  return null;
}

/** The 18 level-ups in order, e.g. ['Q','W','E','Q',...], for the skill table. */
function skillPath(order) {
  const lv = { Q: 0, W: 0, E: 0, R: 0 };
  const out = [];
  for (let L = 1; L <= 18; L++) {
    const ns = nextSkill(order, lv, L);
    if (!ns) { out.push(null); continue; }
    lv[ns.key] += 1;
    out.push(ns.key);
  }
  return out;
}

module.exports = { nextSkill, ultAllowed, skillPath };
