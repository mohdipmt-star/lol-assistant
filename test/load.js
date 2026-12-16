'use strict';
const fs = require('fs');
const path = require('path');
const { DataDragon } = require('../src/core/ddragon');
module.exports = function loadDD() {
  const f = (n) => JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', n), 'utf8'));
  const dd = new DataDragon(null);
  dd._build({
    version: f('item_en_US.json').version,
    itemEn: f('item_en_US.json'), itemAr: f('item_ar_AE.json'),
    champEn: f('champ_en_US.json'), champAr: f('champ_ar_AE.json'),
    runesEn: f('runes_en_US.json'), runesAr: f('runes_ar_AE.json'),
    summEn: f('summ_en_US.json'), summAr: f('summ_ar_AE.json'),
  });
  return dd;
};
