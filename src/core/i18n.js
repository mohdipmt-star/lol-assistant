'use strict';
// Language of everything the engine writes: 'ar' (default) or 'en'.
let lang = 'ar';

function setLang(l) { lang = l === 'en' ? 'en' : 'ar'; }
function getLang() { return lang; }
/** Pick the Arabic or English text. */
function tx(ar, en) { return lang === 'en' ? en : ar; }
/** List separator: "، " in Arabic, ", " in English. */
function joinList(list) { return list.join(lang === 'en' ? ', ' : '، '); }
function andJoin(list) { return list.join(lang === 'en' ? ' and ' : ' و '); }

/** An object whose values follow the language: bi({ a: ['عربي', 'English'] }). */
function bi(map) {
  const o = {};
  for (const [k, [ar, en]] of Object.entries(map)) Object.defineProperty(o, k, { enumerable: true, get: () => (lang === 'en' ? en : ar) });
  return o;
}

module.exports = { setLang, getLang, tx, joinList, andJoin, bi };
