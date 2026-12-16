'use strict';
const { tx, bi } = require('./i18n');
// Riot Games API client with rate limiting. The key is free (developer key, or
// a personal key from developer.riotgames.com).
const { request } = require('./http');

const REGIONAL = {
  na1: 'americas', br1: 'americas', la1: 'americas', la2: 'americas',
  kr: 'asia', jp1: 'asia',
  euw1: 'europe', eun1: 'europe', tr1: 'europe', ru: 'europe', me1: 'europe',
  oc1: 'sea', sg2: 'sea', tw2: 'sea', vn2: 'sea', ph2: 'sea', th2: 'sea',
};

const PLATFORM_NAMES = bi({
  me1: ['الشرق الأوسط', 'Middle East'], euw1: ['أوروبا الغربية', 'EU West'], eun1: ['أوروبا الشمالية والشرقية', 'EU Nordic & East'], tr1: ['تركيا', 'Turkey'],
  na1: ['أمريكا الشمالية', 'North America'], kr: ['كوريا', 'Korea'], br1: ['البرازيل', 'Brazil'], jp1: ['اليابان', 'Japan'], la1: ['أمريكا اللاتينية الشمالية', 'LAN'],
  la2: ['أمريكا اللاتينية الجنوبية', 'LAS'], oc1: ['أوقيانوسيا', 'Oceania'], ru: ['روسيا', 'Russia'], sg2: ['سنغافورة', 'Singapore'], tw2: ['تايوان', 'Taiwan'], vn2: ['فيتنام', 'Vietnam'],
});

class RateLimiter {
  constructor() {
    // Developer key defaults; updated from the X-App-Rate-Limit header.
    this.limits = [[20, 1000], [100, 120000]];
    this.calls = [];
    this.blockedUntil = 0;
  }
  update(header) {
    if (!header) return;
    const parsed = String(header).split(',').map((p) => p.split(':').map(Number)).filter((x) => x.length === 2 && x[0] > 0);
    if (parsed.length) this.limits = parsed.map(([n, s]) => [Math.max(1, n - 1), s * 1000]);
  }
  async wait() {
    for (;;) {
      const now = Date.now();
      if (now < this.blockedUntil) { await sleep(this.blockedUntil - now); continue; }
      let waitMs = 0;
      for (const [n, ms] of this.limits) {
        const recent = this.calls.filter((t) => now - t < ms);
        if (recent.length >= n) waitMs = Math.max(waitMs, ms - (now - recent[0]) + 50);
      }
      if (!waitMs) break;
      await sleep(waitMs);
    }
    this.calls.push(Date.now());
    const longest = Math.max(...this.limits.map((l) => l[1]));
    this.calls = this.calls.filter((t) => Date.now() - t < longest);
  }
}

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

class RiotApi {
  constructor(getKey) {
    this.getKey = getKey;
    this.limiter = new RateLimiter();
    this.keyError = null;
  }

  async get(host, path, retries = 3) {
    const key = this.getKey();
    if (!key) throw Object.assign(new Error('no api key'), { code: 'NO_KEY' });
    await this.limiter.wait();
    const r = await request(`https://${host}.api.riotgames.com${path}`, { headers: { 'X-Riot-Token': key }, timeout: 20000 });
    this.limiter.update(r.headers['x-app-rate-limit']);
    if (r.status === 200) { this.keyError = null; return r.json; }
    if (r.status === 429) {
      const retry = Number(r.headers['retry-after'] || 10) * 1000;
      this.limiter.blockedUntil = Date.now() + retry;
      if (retries > 0) return this.get(host, path, retries - 1);
    }
    if (r.status === 401 || r.status === 403) {
      this.keyError = tx('مفتاح Riot API غير صالح أو منتهي (المفتاح التجريبي ينتهي كل 24 ساعة).', 'Riot API key is invalid or expired (development keys expire every 24 hours).');
      throw Object.assign(new Error(this.keyError), { code: 'BAD_KEY', status: r.status });
    }
    if (r.status >= 500 && retries > 0) { await sleep(2000); return this.get(host, path, retries - 1); }
    throw Object.assign(new Error(`Riot API ${r.status}`), { status: r.status });
  }

  regional(platform) { return REGIONAL[platform] || 'europe'; }

  league(platform, tier) {
    const t = { challenger: 'challengerleagues', grandmaster: 'grandmasterleagues', master: 'masterleagues' }[tier];
    return this.get(platform, `/lol/league/v4/${t}/by-queue/RANKED_SOLO_5x5`);
  }
  matchIds(platform, puuid, { count = 20, queue = 420, startTime } = {}) {
    const q = new URLSearchParams({ queue: String(queue), count: String(count) });
    if (startTime) q.set('startTime', String(Math.floor(startTime / 1000)));
    return this.get(this.regional(platform), `/lol/match/v5/matches/by-puuid/${puuid}/ids?${q}`);
  }
  match(platform, id) { return this.get(this.regional(platform), `/lol/match/v5/matches/${id}`); }
  timeline(platform, id) { return this.get(this.regional(platform), `/lol/match/v5/matches/${id}/timeline`); }
  account(platform, gameName, tagLine) {
    return this.get(this.regional(platform) === 'sea' ? 'asia' : this.regional(platform), `/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`);
  }
}

module.exports = { RiotApi, REGIONAL, PLATFORM_NAMES };
