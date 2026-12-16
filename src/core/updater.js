'use strict';
const { tx } = require('./i18n');
// "Check for update": looks at the latest release on the GitHub repository the
// program is published from (free). Opens the download if there is a newer one.
const { request } = require('./http');

const DEFAULT_REPO = 'mohdipmt-star/lol-assistant';

function newer(a, b) {
  const pa = String(a).replace(/^v/, '').split('.').map(Number);
  const pb = String(b).replace(/^v/, '').split('.').map(Number);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) > (pb[i] || 0)) return true;
    if ((pa[i] || 0) < (pb[i] || 0)) return false;
  }
  return false;
}

async function check(currentVersion, repo) {
  const r = repo || DEFAULT_REPO;
  if (!r) return { configured: false, message: tx('ما تم ربط البرنامج بمكان التحديثات بعد. أضف اسم مستودع GitHub في الإعدادات.', 'No update source set. Add a GitHub repository in settings.') };
  const res = await request(`https://api.github.com/repos/${r}/releases/latest`, { headers: { 'User-Agent': 'lol-assistant' } });
  if (res.status !== 200 || !res.json) throw new Error(tx('تعذر الوصول لصفحة التحديثات', 'Could not reach the update page'));
  const latest = res.json.tag_name;
  const asset = (res.json.assets || []).find((a) => /\.zip$|\.exe$/i.test(a.name));
  return {
    configured: true,
    current: currentVersion,
    latest,
    available: newer(latest, currentVersion),
    url: asset ? asset.browser_download_url : res.json.html_url,
    notes: res.json.body || '',
  };
}

module.exports = { check, newer };
