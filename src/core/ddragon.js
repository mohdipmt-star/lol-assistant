'use strict';
const { tx } = require('./i18n');
// Official static game data from Riot's Data Dragon: items, champions, runes and
// summoner spells, in Arabic for display and English for analysis.
const { getJson } = require('./http');

const DD = 'https://ddragon.leagueoflegends.com';

// Stat names as they appear inside an item's <stats> block.
const STAT_NAMES = {
  'Attack Damage': 'ad',
  'Ability Power': 'ap',
  'Adaptive Force': 'adaptive',
  'Attack Speed': 'as',
  'Critical Strike Chance': 'crit',
  'Critical Strike Damage': 'critDmg',
  'Armor': 'armor',
  'Magic Resist': 'mr',
  'Health': 'hp',
  'Ability Haste': 'haste',
  'Lethality': 'lethality',
  'Armor Penetration': 'armorPenPct',
  'Life Steal': 'lifesteal',
  'Omnivamp': 'omnivamp',
  'Tenacity': 'tenacity',
  'Mana': 'mana',
  'Heal and Shield Power': 'hsp',
  'Base Mana Regen': 'manaRegen',
  'Base Health Regen': 'hpRegen',
};

// Items that transform into another form keep the identity of the item bought.
const TRANSFORMS = { 3040: 3003, 3042: 3004, 3121: 3119 };

function stripTags(s) {
  return String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '').replace(/[ \t]+/g, ' ').trim();
}

function parseStats(description) {
  const stats = {};
  const block = /<stats>([\s\S]*?)<\/stats>/i.exec(description || '');
  if (!block) return stats;
  const re = /<attention>\s*([\d.]+)\s*(%?)\s*<\/attention>\s*([^<]+)/gi;
  let m;
  while ((m = re.exec(block[1]))) {
    const value = parseFloat(m[1]);
    const pct = m[2] === '%';
    const name = m[3].trim();
    let key = STAT_NAMES[name];
    if (name === 'Magic Penetration') key = pct ? 'magicPenPct' : 'magicPen';
    if (name === 'Move Speed') key = pct ? 'msPct' : 'ms';
    if (!key) continue;
    stats[key] = (stats[key] || 0) + value;
  }
  if (stats.adaptive) { // adaptive force counts for either damage type
    stats.ad = (stats.ad || 0) + stats.adaptive * 0.6;
    stats.ap = (stats.ap || 0) + stats.adaptive;
  }
  return stats;
}

function passivesOf(description) {
  const out = [];
  const re = /<(?:passive|active)>([^<]+)<\/(?:passive|active)>/gi;
  let m;
  while ((m = re.exec(description || ''))) out.push(m[1].trim());
  return [...new Set(out)];
}

// Behaviour flags read from the item's own text, so new patches keep working.
function flagsOf(description, stats) {
  const t = stripTags(description);
  return {
    antiheal: /Wounds/i.test(t),
    shieldReaver: /reduces Shields/i.test(t) || /Shield Reaver/i.test(t),
    armorShred: /reduces? the target's Armor|shreds? \d* ?Armor/i.test(t),
    mrShred: /reduces? their Magic Resist|take \d+% more magic damage|shreds? \d* ?Armor and Magic Resist/i.test(t),
    antiCrit: /less damage from Critical Strikes/i.test(t),
    antiAS: /Reduce the Attack Speed/i.test(t),
    cleanse: /Removes? all crowd control/i.test(t),
    spellShield: /Spell Shield/i.test(t),
    stasis: /Stasis/i.test(t),
    lifeline: /Lifeline/i.test(t),
    magicShield: /magic (damage )?shield/i.test(t),
    maxHpDamage: /Giant Slayer|max Health magic damage|enemy's current Health|of (their|the target's) max(imum)? Health/i.test(t) && !!(stats.ad || stats.ap),
    healShieldAllies: /Heal(ing)? or Shield(ing)? an ally|allied units|Grant nearby allies/i.test(t),
  };
}

/**
 * What the item does, short: its stats on one line, then each passive or active
 * with the first sentence of its text. Read from Riot's (Arabic) description.
 */
function explain(description) {
  const d = String(description || '');
  const statsBlock = (d.match(/<stats>([\s\S]*?)<\/stats>/) || [])[1] || '';
  const statsText = statsBlock.split(/<br\s*\/?>/i).map((x) => stripTags(x).trim()).filter((x) => x && !/^0(%| )/.test(x)).join(' · ');
  const effects = [];
  const re = /<(passive|active)>([\s\S]*?)<\/\1>(?:<br\s*\/?>)?([\s\S]*?)(?=<br\s*\/?><br\s*\/?>|<(?:passive|active)>|<\/mainText>|$)/gi;
  let m;
  while ((m = re.exec(d)) && effects.length < 3) {
    const name = stripTags(m[2]).trim();
    let text = stripTags(m[3]).replace(/\s+/g, ' ').trim();
    const cut = text.search(/[.。]\s/);
    if (cut > 30) text = text.slice(0, cut + 1);
    if (text.length > 170) text = text.slice(0, 167) + '…';
    if (name) effects.push({ name, active: m[1].toLowerCase() === 'active', text });
  }
  return { statsText, effects };
}

function classify(item, id) {
  const tags = item.tags || [];
  if (tags.includes('Trinket')) return 'trinket';
  if (tags.includes('Consumable')) return 'consumable';
  if (tags.includes('Boots') || (item.from || []).includes('1001') || id === '1001') return 'boots';
  const total = item.gold.total;
  const into = item.into || [];
  if (!item.from && total <= 500 && (tags.includes('Lane') || tags.includes('Jungle'))) return 'starter';
  if (into.length === 0 && total >= 1400 && item.from && item.from.length) return 'legendary';
  return 'component';
}

class DataDragon {
  constructor(store, log = () => {}) {
    this.store = store;
    this.log = log;
    this.ready = false;
    this.mode = 'sr';
  }

  async load() {
    let version;
    try {
      const versions = await getJson(`${DD}/api/versions.json`);
      version = versions[0];
    } catch (e) {
      const cached = this.store.read('ddragon-cache.json');
      if (!cached) throw new Error(tx('تعذر تحميل بيانات اللعبة من Riot. تأكد من اتصال الإنترنت.', 'Could not load game data from Riot. Check your internet connection.'));
      this.log('offline: using cached game data ' + cached.version);
      this._build(cached);
      return;
    }
    let raw = this.store.read('ddragon-cache.json');
    if (!raw || raw.version !== version) {
      this.log('downloading game data for patch ' + version);
      const get = (lang, file) => getJson(`${DD}/cdn/${version}/data/${lang}/${file}`);
      const [itemEn, itemAr, champEn, champAr, runesEn, runesAr, summEn, summAr] = await Promise.all([
        get('en_US', 'item.json'), get('ar_AE', 'item.json'),
        get('en_US', 'champion.json'), get('ar_AE', 'champion.json'),
        get('en_US', 'runesReforged.json'), get('ar_AE', 'runesReforged.json'),
        get('en_US', 'summoner.json'), get('ar_AE', 'summoner.json'),
      ]);
      raw = { version, itemEn, itemAr, champEn, champAr, runesEn, runesAr, summEn, summAr };
      this.store.write('ddragon-cache.json', raw);
    }
    this._build(raw);
  }

  /** Build the lookup tables from raw Data Dragon JSON (also used by tests). */
  _build(raw) {
    this.version = raw.version;
    this.patch = raw.version.split('.').slice(0, 2).join('.');
    const arItems = (raw.itemAr && raw.itemAr.data) || {};
    this.items = {};
    for (const [id, it] of Object.entries(raw.itemEn.data)) {
      if (!it.maps || !(it.maps['11'] || it.maps['12'])) continue;
      if (id.length > 4) continue; // mode-specific copies (Arena, Ornn upgrades...)
      if (it.requiredChampion || it.requiredAlly) continue;
      const stats = parseStats(it.description);
      const kind = classify(it, id);
      this.items[id] = {
        id: Number(id),
        name: (arItems[id] && arItems[id].name) || it.name,
        nameEn: it.name,
        gold: it.gold.total,
        base: it.gold.base,
        purchasable: it.gold.purchasable !== false && it.inStore !== false,
        from: (it.from || []).map(Number),
        into: (it.into || []).map(Number),
        tags: it.tags || [],
        stats,
        passives: passivesOf(it.description),
        flags: flagsOf(it.description, stats),
        kind,
        sr: !!it.maps['11'],
        aram: !!it.maps['12'],
        text: stripTags((arItems[id] && arItems[id].description) || it.description),
        ...explain((arItems[id] && arItems[id].description) || it.description),
        tr: {
          ar: { name: (arItems[id] && arItems[id].name) || it.name, ...explain((arItems[id] && arItems[id].description) || it.description) },
          en: { name: it.name, ...explain(it.description) },
        },
        image: `${DD}/cdn/${raw.version}/img/item/${id}.png`,
      };
    }
    // Some boots upgrades have no Boots tag: they are boots if built from boots.
    for (const it of Object.values(this.items)) {
      if (it.kind !== 'boots' && it.from.some((f) => this.items[f] && this.items[f].kind === 'boots')) it.kind = 'boots';
    }
    // Upgraded boots count as the boots they came from.
    this.canonical = { ...TRANSFORMS };
    for (const it of Object.values(this.items)) {
      if (it.kind !== 'boots' || it.id === 1001) continue;
      const parent = it.from.find((f) => this.items[f] && this.items[f].kind === 'boots' && f !== 1001);
      if (parent) this.canonical[it.id] = parent;
    }

    const arChamps = (raw.champAr && raw.champAr.data) || {};
    this.champions = {};
    this.championsById = {};
    for (const [cid, c] of Object.entries(raw.champEn.data)) {
      const champ = {
        id: cid,
        key: Number(c.key),
        name: (arChamps[cid] && arChamps[cid].name) || c.name,
        nameEn: c.name,
        tr: { ar: { name: (arChamps[cid] && arChamps[cid].name) || c.name }, en: { name: c.name } },
        tags: c.tags,
        info: c.info,
        range: c.stats.attackrange,
        partype: c.partype,
        image: `${DD}/cdn/${raw.version}/img/champion/${c.image.full}`,
      };
      this.champions[champ.key] = champ;
      this.championsById[cid.toLowerCase()] = champ;
      this.championsById[c.name.toLowerCase().replace(/[^a-z]/g, '')] = champ;
    }

    const runeNamesAr = {};
    for (const style of raw.runesAr || []) {
      runeNamesAr[style.id] = style.name;
      for (const slot of style.slots) for (const r of slot.runes) runeNamesAr[r.id] = r.name;
    }
    this.runes = {};
    this.runeStyles = {};
    for (const style of raw.runesEn) {
      this.runeStyles[style.id] = {
        id: style.id,
        name: runeNamesAr[style.id] || style.name,
        tr: { ar: { name: runeNamesAr[style.id] || style.name }, en: { name: style.name } },
        icon: `${DD}/cdn/img/${style.icon}`,
        slots: style.slots.map((s) => s.runes.map((r) => r.id)),
      };
      style.slots.forEach((slot, slotIndex) => {
        for (const r of slot.runes) {
          this.runes[r.id] = {
            id: r.id, style: style.id, slot: slotIndex,
            name: runeNamesAr[r.id] || r.name, nameEn: r.name,
            tr: { ar: { name: runeNamesAr[r.id] || r.name }, en: { name: r.name } },
            icon: `${DD}/cdn/img/${r.icon}`,
          };
        }
      });
    }

    const arSumm = (raw.summAr && raw.summAr.data) || {};
    this.spells = {};
    for (const [sid, s] of Object.entries(raw.summEn.data)) {
      if (!s.modes.includes('CLASSIC') && !s.modes.includes('ARAM')) continue;
      this.spells[Number(s.key)] = {
        id: Number(s.key),
        sr: s.modes.includes('CLASSIC'),
        aram: s.modes.includes('ARAM'),
        name: (arSumm[sid] && arSumm[sid].name) || s.name,
        tr: { ar: { name: (arSumm[sid] && arSumm[sid].name) || s.name }, en: { name: s.name } },
        image: `${DD}/cdn/${raw.version}/img/spell/${s.image.full}`,
      };
    }
    this.ready = true;
    this.setLang(this.lang || 'ar');
  }

  /** Names and item texts in Arabic or English. */
  setLang(lang) {
    this.lang = lang === 'en' ? 'en' : 'ar';
    if (!this.items) return;
    for (const table of [this.items, this.champions, this.runes, this.runeStyles, this.spells]) {
      for (const o of Object.values(table)) if (o.tr) Object.assign(o, o.tr[this.lang]);
    }
  }

  item(id) { return this.items[this.canonicalId(id)] || this.items[id]; }
  canonicalId(id) { return this.canonical[id] || Number(id); }
  champion(key) { return this.champions[Number(key)]; }

  /** Find a champion from the in-game API's raw name, e.g. game_character_displayname_MonkeyKing. */
  championFromRaw(rawName, displayName) {
    if (rawName) {
      const id = String(rawName).replace(/^game_character_displayname_/i, '').toLowerCase();
      if (this.championsById[id]) return this.championsById[id];
    }
    if (displayName) {
      const n = String(displayName).toLowerCase().replace(/[^a-z]/g, '');
      if (this.championsById[n]) return this.championsById[n];
      const ar = Object.values(this.champions).find((c) => c.name === displayName);
      if (ar) return ar;
    }
    return null;
  }

  isLegendary(id) { const it = this.item(id); return !!it && it.kind === 'legendary'; }
  isBoots(id) { const it = this.item(id); return !!it && it.kind === 'boots' && it.id !== 1001; }

  /** 'sr' (Summoner's Rift) or 'aram' (Howling Abyss): which shop the lists below use. */
  setMode(mode) { this.mode = mode === 'aram' ? 'aram' : 'sr'; }
  inMode(it) { return this.mode === 'aram' ? it.aram : it.sr; }
  legendaries() { return Object.values(this.items).filter((i) => i.kind === 'legendary' && i.purchasable && this.inMode(i)); }
  boots() { return Object.values(this.items).filter((i) => i.kind === 'boots' && i.purchasable && i.id !== 1001 && !this.canonical[i.id] && this.inMode(i)); }
}

module.exports = { DataDragon, parseStats, flagsOf, stripTags, explain };
