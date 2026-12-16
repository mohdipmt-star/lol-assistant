'use strict';
const { tx } = require('./i18n');
// Champion knowledge that Data Dragon does not give: the share of physical
// damage a champion deals, and who heals, shields or locks enemies down.
// Keys are Data Dragon champion ids in lower case.

// Physical share of damage (0 = all magic, 1 = all physical). Champions not
// listed fall back to Data Dragon's attack/magic ratings.
const AD_SHARE = {
  akshan: 0.9, ambessa: 0.95, belveth: 0.9, briar: 0.9, naafiri: 0.95, qiyana: 0.95, locke: 0.85,
  yunara: 0.9, zaahen: 0.9, kayle: 0.35, kaisa: 0.55, corki: 0.45, jax: 0.6, teemo: 0.15,
  kennen: 0.15, diana: 0.15, fizz: 0.15, gwen: 0.15, nidalee: 0.2, shaco: 0.6, ezreal: 0.8,
  varus: 0.75, kogmaw: 0.6, azir: 0.15, kassadin: 0.1, elise: 0.15, evelynn: 0.1, ekko: 0.15,
  twistedfate: 0.25, hwei: 0.05, mordekaiser: 0.1, nasus: 0.8, gragas: 0.15, jhin: 0.95,
  missfortune: 0.85, smolder: 0.8, tristana: 0.85, malphite: 0.3, amumu: 0.15, chogath: 0.25,
  galio: 0.15, zac: 0.2, nunu: 0.2, sejuani: 0.3, maokai: 0.25, rammus: 0.4, singed: 0.1,
  volibear: 0.5, skarner: 0.6, ksante: 0.8, sion: 0.8, ornn: 0.5, leona: 0.35, nautilus: 0.35,
  shen: 0.5, udyr: 0.6, rell: 0.3, seraphine: 0.05, vex: 0.05, lillia: 0.05, sylas: 0.1,
  akali: 0.15, katarina: 0.25, leblanc: 0.05, rumble: 0.05, vladimir: 0.05, aurora: 0.05,
  pyke: 0.95, senna: 0.85, ashe: 0.9, xayah: 0.95, darius: 0.95, alistar: 0.3, braum: 0.4,
  thresh: 0.4, blitzcrank: 0.3, taric: 0.4, tahmkench: 0.4, poppy: 0.8, zyra: 0.05,
  bard: 0.3, rakan: 0.1, yuumi: 0.1, jarvaniv: 0.85, drmundo: 0.6, illaoi: 0.9, yorick: 0.9,
  trundle: 0.9, warwick: 0.7, hecarim: 0.9, viego: 0.9, kayn: 0.95, masteryi: 0.85,
};

// How much a champion heals itself or allies (0..1).
const HEALING = {
  soraka: 1, aatrox: 1, vladimir: 1, sylas: 0.8, warwick: 0.9, drmundo: 0.9, yuumi: 0.9,
  swain: 0.9, fiddlesticks: 0.7, briar: 1, nami: 0.7, sona: 0.6, seraphine: 0.5, olaf: 0.6,
  fiora: 0.6, irelia: 0.5, illaoi: 0.7, volibear: 0.6, nasus: 0.6, trundle: 0.7, zac: 0.5,
  maokai: 0.5, senna: 0.4, milio: 0.6, kayn: 0.6, gwen: 0.6, darius: 0.3, belveth: 0.6,
  samira: 0.5, viego: 0.5, sett: 0.3, renekton: 0.5, xinzhao: 0.3, udyr: 0.4, hecarim: 0.3,
  kindred: 0.3, akali: 0.2, ekko: 0.3, mordekaiser: 0.4, ksante: 0.2, nilah: 0.5,
  aurelionsol: 0.2, taric: 0.6, alistar: 0.4, rakan: 0.3, ivern: 0.3, vi: 0.2, khazix: 0.3,
  masteryi: 0.5, lillia: 0.3, elise: 0.3, karma: 0.2, renata: 0.3, yasuo: 0.2, yone: 0.3,
  shyvana: 0.4, skarner: 0.3, ambessa: 0.4, naafiri: 0.2, zaahen: 0.4,
};

// How much a champion shields itself or allies (0..1).
const SHIELDS = {
  lulu: 1, janna: 1, karma: 0.9, sett: 0.8, yuumi: 0.6, seraphine: 0.7, milio: 0.9,
  orianna: 0.7, lux: 0.6, shen: 0.6, rakan: 0.6, taric: 0.7, mordekaiser: 0.9, riven: 0.5,
  sion: 0.4, skarner: 0.4, renata: 0.6, sona: 0.5, ivern: 0.6, morgana: 0.6, braum: 0.5,
  thresh: 0.6, nautilus: 0.5, ksante: 0.4, camille: 0.3, rumble: 0.4, urgot: 0.4,
  yasuo: 0.5, yone: 0.5, kled: 0.3, gragas: 0.3, galio: 0.4, tahmkench: 0.6, zilean: 0.3,
  rell: 0.4, poppy: 0.3, vi: 0.4, ekko: 0.3, malphite: 0.4, garen: 0.4, blitzcrank: 0.3,
  diana: 0.4, nilah: 0.3, kalista: 0.2, ambessa: 0.4, belveth: 0.2,
};

// How much reliable crowd control a champion has (0..1).
const CC = {
  leona: 1, nautilus: 1, morgana: 0.8, ashe: 0.7, sejuani: 1, amumu: 1, malphite: 0.9,
  lissandra: 0.9, thresh: 0.9, blitzcrank: 0.8, rell: 1, alistar: 1, annie: 0.8, veigar: 0.7,
  zyra: 0.7, lux: 0.8, maokai: 0.9, ornn: 0.9, rakan: 0.8, twistedfate: 0.6, vi: 0.8,
  warwick: 0.7, skarner: 0.9, zac: 0.9, jarvaniv: 0.8, taric: 0.6, rammus: 0.9, poppy: 0.8,
  chogath: 0.7, galio: 0.8, swain: 0.6, neeko: 0.8, sona: 0.6, nami: 0.7, bard: 0.7,
  pyke: 0.7, braum: 0.8, gragas: 0.6, kennen: 0.8, sylas: 0.4, leesin: 0.5, renata: 0.7,
  nunu: 0.7, sion: 0.8, ksante: 0.7, hecarim: 0.6, volibear: 0.6, xinzhao: 0.5, camille: 0.5,
  syndra: 0.6, viktor: 0.5, xerath: 0.5, velkoz: 0.5, zoe: 0.5, ahri: 0.5, karma: 0.4,
  janna: 0.6, lulu: 0.5, milio: 0.3, seraphine: 0.6, orianna: 0.6, azir: 0.5, anivia: 0.6,
  vex: 0.5, aurora: 0.4, hwei: 0.5, mel: 0.4, tahmkench: 0.6, illaoi: 0.3, urgot: 0.4,
  darius: 0.3, garen: 0.3, riven: 0.4, yasuo: 0.4, yone: 0.4, jax: 0.3, fiddlesticks: 0.6,
  shen: 0.5, monkeyking: 0.5, sett: 0.5, briar: 0.3, ambessa: 0.4,
  nidalee: 0.1, elise: 0.4, evelynn: 0.3, rumble: 0.3, cassiopeia: 0.5, karthus: 0.1,
};

function key(champ) { return String(champ && (champ.id || champ)).toLowerCase(); }

function adShare(champ) {
  const k = key(champ);
  if (AD_SHARE[k] !== undefined) return AD_SHARE[k];
  const info = champ && champ.info;
  if (!info || (info.attack + info.magic) === 0) return 0.5;
  return info.attack / (info.attack + info.magic);
}

function healing(champ) { return HEALING[key(champ)] || 0; }
function shields(champ) { return SHIELDS[key(champ)] || 0; }
function cc(champ) { return CC[key(champ)] || 0; }

// Archetypes decide which stats an item must give to fit the champion.
const ARCHETYPES = {
  marksman:   { get label() { return tx('رامي', 'Marksman'); },           w: { ad: 1, as: 1, crit: 1, critDmg: 0.7, lifesteal: 0.5, armorPenPct: 0.7, lethality: 0.2, ms: 0.1, msPct: 0.3, haste: 0.2 } },
  onhit:      { get label() { return tx('رامي ضربات', 'On-hit'); },      w: { ad: 0.6, as: 1, ap: 0.6, crit: 0.4, lifesteal: 0.4, magicPenPct: 0.3, armorPenPct: 0.3, msPct: 0.3 } },
  adassassin: { get label() { return tx('قاتل فيزيائي', 'AD assassin'); },    w: { ad: 1, lethality: 1, haste: 0.7, msPct: 0.4, armorPenPct: 0.4, hp: 0.1, omnivamp: 0.3 } },
  apassassin: { get label() { return tx('قاتل سحري', 'AP assassin'); },       w: { ap: 1, magicPen: 1, magicPenPct: 0.8, haste: 0.6, msPct: 0.3, hp: 0.2, mana: 0.1 } },
  mage:       { get label() { return tx('ساحر', 'Mage'); },            w: { ap: 1, haste: 0.8, magicPen: 0.7, magicPenPct: 0.8, mana: 0.4, hp: 0.25, msPct: 0.1 } },
  battlemage: { get label() { return tx('ساحر قتالي', 'Battlemage'); },      w: { ap: 1, hp: 0.8, haste: 0.7, magicPenPct: 0.4, omnivamp: 0.4, armor: 0.2, mr: 0.2, mana: 0.2 } },
  fighter:    { get label() { return tx('مقاتل', 'Fighter'); },           w: { ad: 1, hp: 0.8, haste: 0.8, omnivamp: 0.5, lifesteal: 0.3, armor: 0.3, mr: 0.3, armorPenPct: 0.4, lethality: 0.3, as: 0.3, tenacity: 0.4 } },
  tank:       { get label() { return tx('دبابة', 'Tank'); },           w: { hp: 1, armor: 1, mr: 1, haste: 0.7, hpRegen: 0.2, tenacity: 0.3, msPct: 0.2 } },
  enchanter:  { get label() { return tx('داعم معزز', 'Enchanter'); },       w: { hsp: 1, manaRegen: 0.8, haste: 0.8, ap: 0.5, hp: 0.3, mana: 0.2, msPct: 0.3 } },
  apsupport:  { get label() { return tx('داعم سحري', 'AP support'); },       w: { ap: 1, haste: 0.8, manaRegen: 0.6, magicPen: 0.6, hp: 0.3, mana: 0.3 } },
};

const ONHIT = new Set(['kogmaw', 'varus', 'kayle', 'vayne', 'kalista', 'twitch', 'kaisa', 'belveth', 'masteryi', 'gwen', 'shaco', 'jax', 'yunara']);
const BATTLEMAGE = new Set(['mordekaiser', 'rumble', 'vladimir', 'swain', 'sylas', 'cassiopeia', 'ryze', 'gwen', 'lillia', 'singed', 'diana', 'gragas', 'kennen', 'aurora']);
const TANK_DMG_AP = new Set(['amumu', 'zac', 'malphite', 'chogath', 'galio', 'nunu', 'maokai', 'sejuani', 'rammus']);

/** Pick the archetype for a champion, optionally for a given role. */
function archetypeFor(champ, role) {
  const k = key(champ);
  const tags = (champ && champ.tags) || [];
  const primary = tags[0];
  const share = adShare(champ);
  const support = role === 'UTILITY' || role === 'utility';
  if (ONHIT.has(k)) return 'onhit';
  if (support) {
    if (tags.includes('Tank') || ['pyke'].includes(k)) return k === 'pyke' ? 'adassassin' : 'tank';
    if (primary === 'Support' || ['lulu', 'janna', 'karma', 'nami', 'sona', 'soraka', 'yuumi', 'milio', 'seraphine', 'renata', 'taric', 'ivern'].includes(k)) return 'enchanter';
    if (share > 0.6) return primary === 'Marksman' ? 'marksman' : 'adassassin';
    return 'apsupport';
  }
  if (primary === 'Marksman') return share >= 0.5 ? 'marksman' : 'mage';
  if (primary === 'Tank') return 'tank';
  if (BATTLEMAGE.has(k)) return 'battlemage';
  if (primary === 'Assassin') return share >= 0.5 ? 'adassassin' : 'apassassin';
  if (primary === 'Mage') return tags.includes('Assassin') ? 'apassassin' : 'mage';
  if (primary === 'Support') return tags.includes('Tank') ? 'tank' : 'enchanter';
  if (primary === 'Fighter') {
    if (share < 0.45) return 'battlemage';
    if (tags.includes('Assassin') && ['talon', 'khazix', 'rengar', 'naafiri', 'pyke', 'qiyana', 'nocturne'].includes(k)) return 'adassassin';
    return 'fighter';
  }
  return share >= 0.5 ? 'fighter' : 'mage';
}

function isSquishy(arch) { return ['marksman', 'onhit', 'adassassin', 'apassassin', 'mage', 'enchanter', 'apsupport'].includes(arch); }

module.exports = { adShare, healing, shields, cc, archetypeFor, ARCHETYPES, isSquishy, TANK_DMG_AP };
