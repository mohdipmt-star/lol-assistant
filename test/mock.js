'use strict';
// Fake League client and fake in-game API, for testing without the game.
const https = require('https');
const fs = require('fs');
const path = require('path');

const tls = {
  key: fs.readFileSync(path.join(__dirname, 'certs', 'key.pem')),
  cert: fs.readFileSync(path.join(__dirname, 'certs', 'cert.pem')),
};

function server(handler) {
  return https.createServer(tls, (req, res) => {
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const out = handler(req, body ? JSON.parse(body) : undefined);
      if (out === undefined) { res.writeHead(404); res.end(); return; }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(out));
    });
  });
}

/** League client: you are Jinx bot lane against a set enemy team. */
function mockLcu(state) {
  const calls = [];
  const s = server((req, body) => {
    calls.push({ method: req.method, url: req.url, body });
    if (req.headers.authorization !== 'Basic ' + Buffer.from('riot:secret').toString('base64')) return { error: 'auth' };
    const u = req.url;
    if (u === '/lol-gameflow/v1/gameflow-phase') return state.phase;
    if (u === '/lol-gameflow/v1/session') return state.mode === 'aram' ? { map: { id: 12 }, gameData: { queue: { id: 450, gameMode: 'ARAM' } } } : { map: { id: 11 }, gameData: { queue: { id: 420, gameMode: 'CLASSIC' } } };
    if (u === '/lol-summoner/v1/current-summoner') return { gameName: 'Tester', tagLine: 'ME1', puuid: 'puuid-me', summonerId: 777, summonerLevel: 300 };
    if (u === '/riotclient/region-locale') return { region: 'ME1', locale: 'ar_AE' };
    if (u === '/lol-champ-select/v1/session') return state.session;
    if (u.startsWith('/lol-perks/v1/recommended-pages/')) return [{ primaryPerkStyleId: 8000, secondaryPerkStyleId: 8100, perks: [{ id: 8008 }, { id: 9111 }, { id: 9104 }, { id: 8014 }, { id: 8139 }, { id: 8135 }, { id: 5005 }, { id: 5008 }, { id: 5011 }] }];
    if (u === '/lol-perks/v1/pages' && req.method === 'GET') return [{ id: 1, name: 'My page', isEditable: true, current: true }];
    if (u.startsWith('/lol-perks/v1/pages')) return {};
    if (u.startsWith('/lol-item-sets/')) return req.method === 'GET' ? { accountId: 1, itemSets: [{ title: 'old set' }], timestamp: 0 } : {};
    if (u === '/lol-champ-select/v1/session/my-selection') return {};
    if (u === '/lol-matchmaking/v1/ready-check/accept') return {};
    if (u === '/lol-end-of-game/v1/eog-stats-block') return { teams: [{ isPlayerTeam: true, isWinningTeam: true }] };
    return undefined;
  });
  return { server: s, calls };
}

/** In-game API with a running match. */
function mockLive(game) {
  return server((req) => {
    if (req.url === '/liveclientdata/allgamedata' && game.data) return game.data;
    return undefined;
  });
}

function player(raw, display, team, items, k, d, a, extra = {}) {
  return {
    championName: display, rawChampionName: `game_character_displayname_${raw}`, riotId: `${raw}P#X`, summonerName: `${raw}P`,
    team, items: items.map((id, slot) => ({ itemID: id, slot })), level: 11,
    scores: { kills: k, deaths: d, assists: a, creepScore: 120 }, position: '', isDead: false, ...extra,
  };
}

function gameData(gold, myItems, time = 900, mode = 'CLASSIC', keystone = null) {
  const fullRunes = keystone ? { keystone: { id: keystone }, primaryRuneTree: { id: 8000 }, secondaryRuneTree: { id: 8300 }, generalRunes: [keystone, 9111, 9104, 8014, 8345, 8347].map((id) => ({ id })), statRunes: [{ id: 5005 }, { id: 5008 }, { id: 5011 }] } : undefined;
  return {
    activePlayer: { riotId: 'JinxP#X', currentGold: gold, level: 11, fullRunes, abilities: { Q: { abilityLevel: 4, displayName: 'Switcheroo!' }, W: { abilityLevel: 2, displayName: 'Zap!' }, E: { abilityLevel: 2, displayName: 'Flame Chompers!' }, R: { abilityLevel: 1, displayName: 'Super Mega Death Rocket!' } } },
    allPlayers: [
      player('Jinx', 'Jinx', 'ORDER', myItems, 3, 2, 4, { position: 'BOTTOM' }),
      player('Thresh', 'Thresh', 'ORDER', [], 0, 3, 8),
      player('Ahri', 'Ahri', 'ORDER', [6655], 4, 2, 2),
      player('LeeSin', 'Lee Sin', 'ORDER', [], 2, 3, 5),
      player('Darius', 'Darius', 'ORDER', [], 1, 4, 1),
      player('Soraka', 'Soraka', 'CHAOS', [3107], 0, 2, 9),
      player('Zed', 'Zed', 'CHAOS', [6692, 3142], 8, 1, 2),
      player('Aatrox', 'Aatrox', 'CHAOS', [6610], 3, 2, 3),
      player('Lulu', 'Lulu', 'CHAOS', [], 0, 1, 6),
      player('Caitlyn', 'Caitlyn', 'CHAOS', [3031, 3006], 4, 2, 1),
    ],
    gameData: { gameTime: time, gameMode: mode },
    events: { Events: [] },
  };
}

module.exports = { mockLcu, mockLive, gameData };
