'use strict';
// In-game alerts: what changed since the last look, worth telling you about.
// Each alert fires once (by key) so the screen is not flooded.

const LEVELS = { critical: 3, warn: 2, good: 1, info: 0 };

class Alerts {
  constructor() { this.reset(); }

  reset() {
    this.list = [];
    this.fired = new Set();
    this.prev = null;
    this.deaths = 0;
  }

  push(key, level, text, sub, image) {
    if (this.fired.has(key)) return;
    this.fired.add(key);
    this.list.unshift({ key, level, rank: LEVELS[level], text, sub: sub || '', image: image || null, at: Date.now() });
    this.list = this.list.slice(0, 30);
  }

  /** Alerts from the last few seconds, most important first. */
  recent(ms = 15000) {
    const now = Date.now();
    return this.list.filter((a) => now - a.at < ms).sort((a, b) => b.rank - a.rank || b.at - a.at).slice(0, 5);
  }
  all() { return this.list; }

  update(engine, g, rec, next, skill, sh = null) {
    const dd = engine.dd;
    const prev = this.prev;
    const enemies = rec.enemies;
    const snapshot = {
      enemies: Object.fromEntries(enemies.map((e) => [e.champion.key, { items: e.items.map((i) => dd.canonicalId(i)), level: e.level || 0, threat: e.threat, kills: e.kills }])),
      afford: next && next.purchase && next.purchase.complete ? next.id : null,
      dead: !!(g.me && g.me.isDead),
      skillPoints: skill ? skill.pointsLeft : 0,
    };
    this.prev = snapshot;
    if (!prev) {
      // Opened mid-game: mark what already exists so only new things alert.
      for (const c of rec.items) if (c.critical) this.fired.add(`crit:${c.id}`);
      return;
    }

    // A counter item that will really matter in this game.
    for (const c of rec.items) {
      if (!c.critical) continue;
      // The core build stays first: before it is done, only the cheap part is bought.
      const rush = sh && sh.rush && sh.rush.forItem.id === c.id ? sh.rush : null;
      const when = !sh || sh.coreDone ? '' : rush ? ` · اشترِ ${rush.name} الحين وكمّله بعد البِلد الأساسي` : ' · بعد البِلد الأساسي';
      this.push(`crit:${c.id}`, 'critical', `مهم جدًا: ${c.name}`, `ضد ${c.against.join('، ')}: ${c.reasons[0]}${when}`, c.image);
    }

    // You can afford your next item.
    if (snapshot.afford && prev.afford !== snapshot.afford) {
      this.push(`afford:${snapshot.afford}:${g.me.items.length}`, 'good', `معك ذهب يكفي: ${next.name}`, engine.mode === 'aram' ? 'اشترِه أول ما تموت أو ترجع للقاعدة' : 'ارجع واشترِه', next.image);
    }

    // Dead with gold: shopping time.
    if (snapshot.dead && !prev.dead) {
      this.deaths += 1;
      if (g.gold >= 400 && next) {
        const buy = next.purchase && (next.purchase.complete ? next : next.purchase.buyNow);
        if (buy) this.push(`dead:${this.deaths}`, 'info', `وقت التسوق: ${buy.name}`, `معك ${g.gold} ذهب`, buy.image);
      }
    }

    // Enemies: finished items, ultimate levels, getting fed.
    for (const e of enemies) {
      const before = prev.enemies[e.champion.key];
      if (!before) continue;
      const items = e.items.map((i) => dd.canonicalId(i));
      for (const id of items) {
        if (before.items.includes(id) || !dd.isLegendary(id)) continue;
        const it = dd.item(id);
        const danger = e.threat >= 0.55;
        this.push(`eitem:${e.champion.key}:${id}`, danger ? 'warn' : 'info', `${e.champion.name} كمّل ${it.name}`, danger ? 'صار أقوى، انتبه منه' : '', it.image);
      }
      const lvl = e.level || 0;
      for (const L of [6, 11, 16]) {
        if (before.level < L && lvl >= L && (e.threat >= 0.5 || (g.me.position && e.position === g.me.position))) {
          this.push(`elvl:${e.champion.key}:${L}`, 'warn', `${e.champion.name} وصل لفل ${L}`, L === 6 ? 'الألتي حقه جاهز' : 'الألتي صار أقوى', e.champion.image);
        }
      }
      if (e.threat >= 0.8 && before.threat < 0.8) {
        this.push(`fed:${e.champion.key}:${Math.floor(e.kills / 4)}`, 'warn', `${e.champion.name} متفوق (${e.kills}/${e.deaths}/${e.assists})`, 'لا تقاتله لحالك', e.champion.image);
      }
    }
  }
}

module.exports = { Alerts };
