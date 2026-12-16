'use strict';
// Riot's official in-game API (Live Client Data), served by the game on
// 127.0.0.1:2999 while a match runs. It shows what the scoreboard shows.
const { request } = require('./http');

const BASE = 'https://127.0.0.1:2999/liveclientdata';

async function allGameData() {
  try {
    const r = await request(`${BASE}/allgamedata`, { local: true, timeout: 2500 });
    if (r.status !== 200 || !r.json || !r.json.allPlayers) return null;
    return r.json;
  } catch (_) {
    return null;
  }
}

/** Split the game data into you, your allies and your enemies. */
function parse(dd, data) {
  const active = data.activePlayer || {};
  const ids = [active.riotId, active.summonerName, active.riotIdGameName].filter(Boolean);
  const players = data.allPlayers.map((p) => ({
    riotId: p.riotId || p.summonerName,
    summonerName: p.summonerName,
    gameName: p.riotIdGameName,
    team: p.team,
    champion: dd.championFromRaw(p.rawChampionName, p.championName),
    championName: p.championName,
    position: p.position || '',
    level: p.level,
    items: (p.items || []).map((i) => i.itemID),
    kills: (p.scores && p.scores.kills) || 0,
    deaths: (p.scores && p.scores.deaths) || 0,
    assists: (p.scores && p.scores.assists) || 0,
    cs: (p.scores && p.scores.creepScore) || 0,
    isDead: !!p.isDead,
    respawnTimer: p.respawnTimer || 0,
  }));
  const me = players.find((p) => ids.includes(p.riotId) || ids.includes(p.summonerName) || ids.includes(p.gameName)) || null;
  const myTeam = me ? me.team : 'ORDER';
  const ab = active.abilities || {};
  const abilities = {};
  for (const k of ['Q', 'W', 'E', 'R']) abilities[k] = { level: (ab[k] && ab[k].abilityLevel) || 0, name: (ab[k] && ab[k].displayName) || k };
  // The rune page you are playing with (the in-game API shows it).
  const fr = active.fullRunes || null;
  const runes = fr && fr.keystone ? {
    primary: fr.primaryRuneTree && fr.primaryRuneTree.id,
    sub: fr.secondaryRuneTree && fr.secondaryRuneTree.id,
    perks: (fr.generalRunes || []).map((r) => r.id).filter((id) => id < 5000 || id > 5999),
    shards: (fr.statRunes || []).map((r) => r.id),
    keystone: fr.keystone.id,
  } : null;
  return {
    me,
    runes,
    abilities,
    gold: Math.floor(active.currentGold || 0),
    level: active.level || (me && me.level) || 1,
    allies: players.filter((p) => p.team === myTeam && p !== me),
    enemies: players.filter((p) => p.team !== myTeam && p.champion),
    gameTime: (data.gameData && data.gameData.gameTime) || 0,
    gameMode: (data.gameData && data.gameData.gameMode) || '',
    events: (data.events && data.events.Events) || [],
  };
}

module.exports = { allGameData, parse };
