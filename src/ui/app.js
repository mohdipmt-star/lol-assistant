'use strict';
/* global lol */
// Main window. Layout: a side rail with the pages, a header with your champion and
// the match steps, and a "Now" page that follows the client: idle, champion select, game.
const $ = (sel, root = document) => root.querySelector(sel);
let state = null;
let view = 'now';
let liveTab = 'dash';
let champions = [];
let pickerRole = '';
let lang = 'ar';

const L = (ar, en) => (lang === 'en' ? en : ar);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x === undefined || x === null ? '' : `${Math.round(x * 100)}%`);
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const k = (n) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const signK = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + k(Math.abs(n));
const img = (i, cls = '') => (i ? `<img class="${cls}" src="${esc(i.image)}" title="${esc(i.name)}" alt="">` : '');
const joinL = (list) => list.join(lang === 'en' ? ', ' : '، ');
const ROLES = () => ({ TOP: L('توب', 'Top'), JUNGLE: L('جنقل', 'Jungle'), MIDDLE: L('ميد', 'Mid'), BOTTOM: L('بوت', 'Bot'), UTILITY: L('سبورت', 'Support'), ARAM: 'ARAM' });

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2600);
}

function item(i, { wr = true, name = true } = {}) {
  if (!i) return '';
  const w = wr && i.winRate ? `<span class="wr">${pct(i.winRate)}</span>` : '';
  return `<div class="item" title="${esc(i.name)}${i.gold ? ' · ' + i.gold : ''}${i.does ? '\n' + esc(i.does) : ''}">${w}<img src="${esc(i.image)}" alt="">${name ? `<div class="n">${esc(i.name)}</div>` : ''}</div>`;
}

// ---------------------------------------------------------------- shell

const ICONS = {
  now: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  champ: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  hist: '<path d="M4 20V10M10 20V4M16 20v-8M22 20H2"/>',
  stats: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 3 5-6"/>',
  set: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M4.9 19.1 7 17M17 7l2.1-2.1"/>',
};

function renderRail() {
  const pages = [['now', L('الآن', 'Now')], ['champ', L('البطل', 'Champion')], ['hist', L('السجل', 'History')], ['stats', L('الإحصائيات', 'Stats')], ['set', L('الإعدادات', 'Settings')]];
  const c = state.client;
  const live = state.game && state.game.active;
  $('#rail').innerHTML = `
    <img class="logo" src="icon.png" alt="">
    ${pages.map(([id, label]) => `<button data-view="${id}" class="${view === id ? 'on' : ''}"><svg viewBox="0 0 24 24">${ICONS[id]}</svg><span>${label}</span></button>`).join('')}
    <div class="dots">
      <span class="${c.connected ? 'on' : ''}"><i></i><b>${L('العميل', 'Client')}</b></span>
      <span class="${live ? 'on' : ''}"><i></i><b>${L('المباراة', 'Game')}</b></span>
      <button class="mini-btn" id="compactBtn" title="${L('الوضع المصغر', 'Compact mode')} (Ctrl+Shift+K)">▣</button>
    </div>`;
  $('#rail').querySelectorAll('[data-view]').forEach((b) => { b.onclick = () => setView(b.dataset.view); });
  $('#compactBtn').onclick = () => lol.updateSettings({ compact: !state.settings.compact });
}

function renderHeader() {
  const g = state.game && state.game.active ? state.game : null;
  const cs = state.champSelect;
  const b = state.build;
  const s = state.client.summoner;
  let pic = 'icon.png';
  let title = 'LoL Assistant';
  let sub = state.patch ? `${L('باتش', 'Patch')} ${state.patch}` : '';
  if (g) {
    pic = g.me.champion.image; title = g.me.champion.name;
    sub = `${L('لفل', 'Level')} ${g.level} · ${g.me.kills}/${g.me.deaths}/${g.me.assists} · ⏱ ${mmss(g.time)}`;
  } else if (cs && b) {
    pic = b.champion.image; title = b.champion.name;
    sub = `${L('اختيار الأبطال', 'Champion select')} · ${cs.mode === 'aram' ? 'ARAM' : cs.roleName}`;
  } else if (s) {
    title = `${s.name}${s.tag ? '#' + s.tag : ''}`;
  }
  $('#topImg').src = pic;
  $('#topT').textContent = title;
  $('#topS').textContent = sub;
  const phase = state.client.phase;
  const idx = g || ['GameStart', 'InProgress', 'Reconnect'].includes(phase) ? 2
    : phase === 'ChampSelect' ? 1 : ['Lobby', 'Matchmaking', 'ReadyCheck'].includes(phase) ? 0
      : ['WaitingForStats', 'PreEndOfGame', 'EndOfGame'].includes(phase) ? 3 : -1;
  const steps = [L('اللوبي', 'Lobby'), L('اختيار الأبطال', 'Champ select'), L('المباراة', 'Game'), L('النهاية', 'End')];
  $('#steps').innerHTML = steps.map((t, i) => `<span class="${i < idx ? 'done' : i === idx ? 'on' : ''}">${t}</span>`).join('');
  $('#acts').innerHTML = `
    ${g ? `<span class="pill gold">${L('ذهب', 'Gold')} ${g.gold}</span>` : ''}
    ${state.mode === 'aram' ? '<span class="pill aram">ARAM</span>' : ''}
    <button class="btn2" id="langBtn">${lang === 'en' ? 'العربية' : 'English'}</button>`;
  $('#langBtn').onclick = () => lol.updateSettings({ lang: lang === 'en' ? 'ar' : 'en' });
}

function setView(v) {
  view = v;
  document.querySelectorAll('.view').forEach((s) => s.classList.toggle('on', s.id === `v-${v}`));
  if (v === 'set') settingsDrawn = false;
  render();
  if (v === 'hist') renderHist();
}

// ---------------------------------------------------------------- now

function renderNow() {
  const el = $('#v-now');
  if (state.status === 'error') { el.innerHTML = `<div class="card bad">${esc(state.error)}</div>`; return; }
  if (state.game && state.game.active) return renderLive(el);
  if (state.champSelect) return renderCs(el);
  const lg = state.lastGame;
  el.innerHTML = `
    <div class="card idle"><img src="icon.png" alt="">
      <div><h2>${L('جاهز', 'Ready')}</h2>
      <p class="dim">${L('شغّل League of Legends عادي. أول ما تدخل اختيار الأبطال تطلع هنا الرونز والبِلد، وداخل المباراة الأغراض المضادة لكل عدو.', 'Start League of Legends as usual. In champion select the runes and build show up here, and in game the counter items for each enemy.')}</p>
      <div class="row"><button class="btn" id="goChamp">${L('شوف بِلد أي بطل', 'Look up a champion')}</button>${lg ? `<button class="btn2" id="goHist">${L('ملخص آخر مباراة', 'Last game summary')}</button>` : ''}</div></div>
    </div>`;
  $('#goChamp').onclick = () => setView('champ');
  if (lg) $('#goHist').onclick = () => setView('hist');
}

function goldTxt(p) {
  if (p.done) return `<span class="good">${L('عندك', 'Owned')}</span>`;
  return p.affordable ? `<span class="good">${L('معك ذهب يكفي', 'Affordable')}</span>`
    : `<span class="dim">${L('ينقصك', 'Need')} ${p.missing}</span>${p.buyNow ? `<div class="dim xs">${L('اشترِ الحين:', 'Buy now:')} ${esc(p.buyNow.name)}</div>` : ''}`;
}

function vsChips(list) {
  return list && list.length ? `<div class="vs">${list.map((a) => `<span class="vschip">${img(a)}<b>${esc(a.name)}</b>${a.kda ? ` <span class="dim">${esc(a.kda)}</span>` : ''}</span>`).join('')}</div>` : '';
}

function swapsHtml(g) {
  const arrow = lang === 'en' ? '→' : '←';
  return (g.swaps || []).length
    ? g.swaps.map((s) => `<div class="swap">${img(s.sell)}<span class="bad">${L('بيع', 'Sell')} ${esc(s.sell.name)}</span>${s.buy ? `<span class="arrow">${arrow}</span>${img(s.buy)}<span class="good">${L('اشترِ', 'Buy')} ${esc(s.buy.name)}</span>` : ''}<div class="dim xs full">${esc(s.reason)}</div></div>`).join('')
    : `<div class="good sm">${L('أغراضك كلها في مكانها، لا تبيع شي', 'Your items are fine, nothing to sell')}</div>`;
}

function rushHtml(g) {
  if (!g.rush) return '';
  const r = g.rush;
  return `<div class="rush">${img(r)}<div><b>${L('اشترِ', 'Buy')} ${esc(r.name)} ${L('الحين', 'now')} (${r.gold})</b>
    <div class="xs">${L(`قطعة من ${esc(r.forItem.name)}: ${esc(r.reason)}. كمّل الغرض بعد البِلد الثابت.`, `Part of ${esc(r.forItem.name)}: ${esc(r.reason)}. Finish it after the core build.`)}</div></div></div>`;
}

function renderLive(el) {
  const g = state.game;
  const tabs = `<div class="ltabs">
      <button data-lt="dash" class="${liveTab === 'dash' ? 'on' : ''}">${L('الماتش', 'Match')}</button>
      <button data-lt="more" class="${liveTab === 'more' ? 'on' : ''}">${L('التفاصيل', 'Details')}</button>
      <span class="dim sm push">${esc((state.styleNames || {})[g.style] || '')}${g.autoReason ? ' · ' + esc(g.autoReason) : ''}</span></div>`;
  el.innerHTML = tabs + (liveTab === 'dash' ? liveDash(g) : liveMore(g));
  el.querySelectorAll('[data-lt]').forEach((b) => { b.onclick = () => { liveTab = b.dataset.lt; render(); }; });
}

function liveDash(g) {
  const prio = (g.priority || []).slice(0, 6).map((p, i) => `
    <div class="prow ${p.tag.c}"><span class="num">${i + 1}</span>${img(p, 'pimg')}
      <div class="pbody"><div><b>${esc(p.name)}</b> <span class="ptag ${p.tag.c}">${esc(p.tag.t)}</span></div>
        <div class="dim xs clamp">${esc(p.reason)}</div>${vsChips(p.against)}</div>
      <div class="pgold">${goldTxt(p)}</div></div>`).join('') || `<div class="good sm">${L('بِلدك مكتمل', 'Build complete')}</div>`;
  const tg = g.teamGold || { team: 0, enemy: 0, diff: 0 };
  const share = tg.team + tg.enemy ? Math.round((tg.team / (tg.team + tg.enemy)) * 100) : 50;
  const enemies = (g.enemyCards || []).map((e) => `
    <div class="erow">
      <img class="champ" src="${esc(e.champion.image)}" alt="">
      <div class="ebody"><div><b>${esc(e.champion.name)}</b> <span class="dim xs">${L('لفل', 'Lv')} ${e.level} · ${esc(e.kda)}</span></div>
        <div class="tags">${e.tags.slice(0, 3).map((t) => `<span class="etag ${t.c}">${esc(t.t)}</span>`).join('')}</div>
        <div class="eitems">${e.items.map((i) => `<img src="${esc(i.image)}" title="${esc(i.name)}${i.danger.length ? ' · ' + esc(i.danger.join(' · ')) : ''}" class="${i.danger.length ? 'hot' : ''}" alt="">`).join('')}</div></div>
      <div class="estat"><div class="${e.status.c} xs">${esc(e.status.t)}</div><div class="ediff ${e.diff >= 0 ? 'good' : 'bad'}">${signK(e.diff)}</div></div>
      <div class="ecounters">${e.counters.survive[0] ? `<div class="ec" title="${esc(e.counters.survive[0].why)}">${img(e.counters.survive[0])}<span>🛡</span></div>` : ''}${e.counters.kill[0] ? `<div class="ec" title="${esc(e.counters.kill[0].why)}">${img(e.counters.kill[0])}<span>⚔</span></div>` : ''}</div>
    </div>`).join('');
  const sk = g.skill;
  const path = (state.build && state.build.skillPath) || [];
  const skillHtml = sk ? `<div class="skbig"><span class="key k${sk.key}">${esc(sk.key)}</span><div><b dir="auto">${esc(sk.name)}</b>
      <div class="dim xs">${sk.pointsLeft > 1 ? L(`عندك ${sk.pointsLeft} نقاط`, `${sk.pointsLeft} points waiting`) : L('عندك نقطة مهارة', '1 point waiting')}</div></div></div>`
    : `<div class="dim sm">${L('ما عندك نقطة مهارة الحين', 'No skill point waiting')}</div>`;
  const nextPath = path.slice(g.level, g.level + 6).map((x, i) => `<span class="key sm k${x}" title="${L('لفل', 'Level')} ${g.level + i + 1}">${x || ''}</span>`).join('');
  const threats = (g.threats || []).slice(0, 5).map((t) => `<div class="thr"><span>${esc(t.label)}</span><div class="meter"><span style="width:${t.level}%"></span></div></div>`).join('');
  const alerts = (g.alerts || []).slice(0, 4).map((a) => `<div class="alert-row ${a.level}">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<div><b class="sm">${esc(a.text)}</b><div class="dim xs">${esc(a.sub)}</div></div></div>`).join('') || `<div class="dim xs">${L('ما فيه تنبيهات', 'No alerts')}</div>`;
  return `
  <div class="dash">
    <section class="dc d-buy"><h3>${L('اشترِ بالترتيب', 'Buy in order')}</h3>${rushHtml(g)}${prio}<h3>${L('بدّل', 'Swap')}</h3>${swapsHtml(g)}</section>
    <section class="dc d-en"><h3>${L('الأعداء والمضاد لكل واحد', 'Enemies and the answer to each')}</h3>
      <div class="tgold"><span>${L('فريقك', 'Your team')} ${k(tg.team)}</span><div class="tbar"><span style="width:${share}%"></span></div><span>${L('العدو', 'Enemy')} ${k(tg.enemy)}</span></div>
      ${enemies}<div class="dim xs">🛡 ${L('عشان تتحمله', 'to survive them')} · ⚔ ${L('عشان تقتله', 'to kill them')} · ${L('الشرح الكامل في «التفاصيل»', 'full answers in Details')}</div></section>
    <section class="dc d-sk"><h3>${L('المهارة الجاية', 'Next skill')}</h3>${skillHtml}${nextPath ? `<div class="row xs dim">${L('بعدها:', 'Then:')} ${nextPath}</div>` : ''}</section>
    <section class="dc d-pw"><h3>${L('الماتش', 'The match')}</h3>
      <div class="split"><span class="p" style="width:${g.damageSplit.physical}%">${L('فيزيائي', 'AD')} ${g.damageSplit.physical}%</span><span class="m" style="width:${g.damageSplit.magic}%">${L('سحري', 'AP')} ${g.damageSplit.magic}%</span></div>
      ${threats}
      <h3>${L('آخر التنبيهات', 'Latest alerts')}</h3>${alerts}</section>
  </div>`;
}

function liveMore(g) {
  const b0 = state.build;
  const ks = b0 && b0.runes && b0.runes.perks[0];
  const core = (g.core || []).map((c, i) => `
    <div class="cstep ${c.done ? 'done' : ''} ${c.next ? 'next' : ''}"><span class="num">${c.done ? '✔' : i + 1}</span>${img(c, 'pimg')}
      <div class="pbody"><b>${esc(c.name)}</b> <span class="dim xs">${esc(c.slot)}</span>${c.does && !c.done ? `<div class="does">${esc(c.does)}</div>` : ''}</div>
      <div class="pgold">${goldTxt(c)}</div></div>`).join('');
  const sit = (g.situational || []).map((p, i) => `
    <div class="prow ${p.tag.c}"><span class="num">${i + 1}</span>${img(p, 'pimg')}
      <div class="pbody"><div><b>${esc(p.name)}</b> <span class="ptag ${p.tag.c}">${esc(p.tag.t)}</span></div>
        <div class="dim xs">${esc(p.reason)}</div>${p.does ? `<div class="does">${L('وش يسوي:', 'What it does:')} ${esc(p.does)}</div>` : ''}${vsChips(p.against)}</div>
      <div class="pgold">${goldTxt(p)}</div></div>`).join('') || `<div class="dim sm">${L('ما فيه شي إضافي يحتاجه هالقيم', 'Nothing extra needed this game')}</div>`;
  const answer = (list, empty) => (list.length ? list.map((c) => `
      <div class="ans">${img(c)}<div><b>${esc(c.name)}</b> <span class="dim xs">${c.gold}</span><div class="xs">${esc(c.why)}</div><div class="does">${esc(c.does)}</div></div></div>`).join('') : `<div class="dim xs">${empty}</div>`);
  const cards = (g.enemyCards || []).map((e) => `
    <details class="ecard" ${e.threat >= 55 ? 'open' : ''}>
      <summary><img class="champ" src="${esc(e.champion.image)}" alt="">
        <div class="ebody"><div><b>${esc(e.champion.name)}</b> <span class="dim xs">${L('لفل', 'Lv')} ${e.level} · ${esc(e.kda)}</span></div>
          <div class="tags">${e.tags.map((t) => `<span class="etag ${t.c}">${esc(t.t)}</span>`).join('')}</div></div>
        <div class="estat"><div class="${e.status.c} xs">${esc(e.status.t)}</div><div class="ediff ${e.diff >= 0 ? 'good' : 'bad'}">${signK(e.diff)}</div></div></summary>
      <div class="edetail">
        <div class="lbl">${L('بِلده الحين', 'Their build now')}</div>
        ${e.items.length ? `<div class="eitems2">${e.items.map((i) => `<div class="eit" title="${esc(i.does)}">${img(i)}<div><div class="xs">${esc(i.name)}</div>${i.danger.map((d) => `<span class="dchip">${esc(d)}</span>`).join('')}</div></div>`).join('')}</div>` : `<div class="dim xs">${L('ما اشترى أغراض كاملة بعد', 'No finished items yet')}</div>`}
        <div class="ans2"><div><div class="lbl">🛡 ${L('عشان تتحمله', 'To survive them')}</div>${answer(e.counters.survive, L('ضرره مو مشكلة عليك', 'Their damage is no problem for you'))}</div>
          <div><div class="lbl">⚔ ${L('عشان تقتله', 'To kill them')}</div>${answer(e.counters.kill, L('ما يحتاج غرض خاص: بِلدك يكفي', 'No special item needed: your build is enough'))}</div></div>
      </div></details>`).join('');
  return `
  <div class="g2">
    <div class="stack">
      <div class="card"><div class="hd"><h2>${L('البِلد الثابت', 'Core build')}</h2><span class="dim sm">${ks ? `${L('لرونز', 'for')} ${esc(ks.name)} · ` : ''}${L('ما يتغير خلال القيم', 'fixed for the game')}${g.coreDone ? ` · <span class="good">${L('خلّصته ✔', 'done ✔')}</span>` : ''}</span></div>${core}${rushHtml(g)}</div>
      <div class="card"><div class="hd"><h2>${L('السيتويشنال لهذا القيم', 'Situational for this game')}</h2>${g.coreDone ? '' : `<span class="dim sm">${L('بعد البِلد الثابت', 'after the core')}</span>`}</div>${sit}<h3>${L('بدّل', 'Swap')}</h3>${swapsHtml(g)}</div>
    </div>
    <div class="card"><h2>${L('بِلدات الأعداء والمضاد', 'Enemy builds and answers')}</h2>${cards}</div>
  </div>`;
}

// ---------------------------------------------------------------- champion select

function splitBar(a) {
  return a ? `<div class="split"><span class="p" style="width:${a.physical}%">AD ${a.physical}%</span><span class="m" style="width:${a.magic}%">AP ${a.magic}%</span></div>` : '';
}

function renderCs(el) {
  const cs = state.champSelect;
  const b = state.build;
  const a = cs.enemyAnalysis;
  const bench = cs.bench && cs.bench.length > 1 ? `
    <div class="card"><div class="hd"><h2>${L('البنش: أفضل بطل لك', 'Bench: your best pick')}</h2><span class="dim sm">${L('بدّل من البنش في العميل', 'Swap from the bench in the client')}</span></div>
      <div class="benchrow">${cs.bench.map((c) => `<div class="bench ${c.best ? 'best' : ''}"><img class="champ" src="${esc(c.image)}" alt="">
        <div><b>${esc(c.name)}</b>${c.mine ? ` <span class="dim xs">(${L('بطلك', 'yours')})</span>` : ''}${c.best ? ` <span class="badge">${L('الأفضل', 'Best')}</span>` : ''}
        <div class="dim xs">${esc(c.archetype)}${c.need ? ' · ' + esc(c.need) : ''}</div>
        <div class="xs">${c.winRate !== null && c.winRate !== undefined ? `${L('فوز', 'Win')} ${pct(c.winRate)} · ${c.games}` : `<span class="dim">${L('بدون إحصائيات', 'No stats')}</span>`}</div></div></div>`).join('')}</div></div>` : '';
  el.innerHTML = `<div class="stack">
    ${bench}
    <div class="g3">
      <div class="card span2 hero">
        ${b ? `<img class="hero-img" src="${esc(b.champion.image)}" alt="">` : ''}
        <div class="hero-body">
          <h2>${b ? esc(b.champion.name) : L('اختر بطل', 'Pick a champion')} <span class="dim sm">${cs.mode === 'aram' ? 'ARAM' : esc(cs.roleName)}</span></h2>
          ${b ? `<div class="dim sm">${esc(b.archetypeLabel)} · ${esc(b.styleName)}</div>` : ''}
          <div class="teams">
            <div><div class="lbl">${L('فريقك', 'Your team')}</div><div class="row">${cs.allies.map((c) => img(c, 'champ sm')).join('') || '-'}</div>${splitBar(cs.allyAnalysis)}</div>
            <div><div class="lbl">${L('العدو', 'Enemy')}</div><div class="row">${cs.enemies.map((c) => img(c, 'champ sm')).join('') || `<span class="dim xs">${L('ما اختاروا بعد', 'Not picked yet')}</span>`}</div>${splitBar(a)}</div>
          </div>
        </div>
      </div>
      <div class="card"><h2>${L('تشكيلة العدو', 'Enemy team')}</h2>
        ${a ? `<div class="thr"><span>${L('العلاج', 'Healing')}</span><div class="meter"><span style="width:${a.healing}%"></span></div></div>
        <div class="thr"><span>${L('الدروع الواقية', 'Shields')}</span><div class="meter"><span style="width:${a.shielding}%"></span></div></div>
        <div class="thr"><span>${L('شل الحركة', 'Crowd control')}</span><div class="meter"><span style="width:${a.cc}%"></span></div></div>
        <div class="dim xs">${L('دبابات', 'Tanks')}: ${a.tanks}${a.assassins.length ? ` · ${L('قتلة', 'Assassins')}: ${joinL(a.assassins.map(esc))}` : ''}</div>` : `<div class="dim sm">${L('يتحدث كل ما اختار العدو بطل', 'Updates as the enemy picks')}</div>`}
      </div>
    </div>
    ${b ? buildPanel(b, true) : ''}
  </div>`;
  bindPanel(el);
}

// ---------------------------------------------------------------- build panel (Blitz-like)

const SRC = () => ({ stats: L('إحصائيات الرانكات العالية', 'High-elo stats'), riot: L('توصية Riot', 'Riot recommended'), rules: L('محسوب', 'Calculated'), client: L('رونزك', 'Your page') });

function runeTree(r) {
  if (!r || !r.tree) return '';
  const t = r.tree;
  const icon = (x) => `<img class="${x.on ? 'on' : ''}" src="${esc(x.icon)}" title="${esc(x.name)}" alt="">`;
  const styles = (active) => `<div class="rstyles">${t.styles.map((s) => `<img class="${s.id === active ? 'on' : ''}" src="${esc(s.icon)}" title="${esc(s.name)}" alt="">`).join('')}</div>`;
  const rows = (slots, keys) => slots.map((row, i) => `<div class="rrow ${keys && i === 0 ? 'keys' : ''}">${row.map(icon).join('')}</div>`).join('');
  return `<div class="rtree">
    <div class="rcol">${styles(r.primary.id)}${rows(t.primary, true)}</div>
    <div class="rcol">${styles(r.sub.id)}${rows(t.sub, false)}<div class="shards">${t.shards.map((row) => `<div class="rrow">${row.map(icon).join('')}</div>`).join('')}</div></div>
  </div>`;
}

function skillTable(b) {
  const path = b.skillPath || [];
  if (!path.length) return '';
  const max = b.skillOrder ? b.skillOrder.max.split('>') : [];
  return `<div class="skills">
    <div class="skprio"><h3>${L('أولوية المهارات', 'Skill priority')}</h3>${max.map((x) => `<span class="key k${x}">${x}</span>`).join('<span class="dim">›</span>')}
      ${b.skillOrder && b.skillOrder.generic ? `<span class="dim xs">${L('ترتيب عام لين تتجمع إحصائيات البطل', 'Generic order until champion stats exist')}</span>` : ''}</div>
    <div class="sktwrap"><table class="sktable"><tr><td></td>${path.map((_, i) => `<th>${i + 1}</th>`).join('')}</tr>
    ${['Q', 'W', 'E', 'R'].map((key) => `<tr><td><span class="key xs k${key}">${key}</span></td>${path.map((x) => `<td>${x === key ? `<span class="dot k${key}">${key}</span>` : ''}</td>`).join('')}</tr>`).join('')}</table></div>
  </div>`;
}

function buildPanel(b, inSelect) {
  const choice = state.styleChoice || b.style;
  const tabs = [['auto', L('تلقائي', 'Auto')], ['balanced', L('افتراضي · الأشهر', 'Standard · popular')], ['aggressive', L('هجومي', 'Aggressive')], ['defensive', L('دفاعي', 'Defensive')]];
  const info = (state.styleInfo || {})[choice] || '';
  const conf = { high: L('ثقة عالية', 'High confidence'), medium: L('ثقة متوسطة', 'Medium confidence'), low: L('عينة صغيرة', 'Small sample'), rules: L('تقريبي', 'Approximate') }[b.confidence] || '';
  const badge = b.stats ? `${L('فوز', 'Win')} ${pct(b.stats.winRate)}${b.pickRate ? ` · ${L('اختيار', 'Pick')} ${(b.pickRate * 100).toFixed(1)}%` : ''} · ${b.stats.games.toLocaleString('en')} ${L('مباراة', 'games')}` : conf;
  const s = state.settings;
  const sw = (id) => `<label class="switch" title="${L('تلقائي', 'Automatic')}"><input type="checkbox" data-setting="${id}" ${s[id] ? 'checked' : ''}><span></span></label>`;
  const apply = (act, enabled) => `<button class="btn2 sm" data-act="${act}" ${enabled ? '' : 'disabled'}>${L('طبّق في العميل', 'Apply in client')}</button>`;
  const opts = (b.runeOptions || []).map((o) => {
    const sb = state.styles && state.styles[o.style];
    const ks = sb && sb.runes && sb.runes.perks[0];
    if (!ks) return '';
    const icons = [sb.core[0], sb.boots, ...sb.core.slice(1)].filter(Boolean).map((i) => `<img class="mini" src="${esc(i.image)}" title="${esc(i.name)}" alt="">`).join('');
    return `<button class="kcard ${b.style === o.style ? 'on' : ''}" data-style="${o.style}"><img src="${esc(ks.icon)}" alt="">
      <div><b>${esc(ks.name)}</b><div class="dim xs">${esc(o.styleName)} · ${esc(SRC()[o.source] || '')}${o.winRate ? ` · ${L('فوز', 'Win')} ${pct(o.winRate)}` : ''}</div><div class="minis">${icons}</div></div></button>`;
  }).join('');
  const csSitu = inSelect && state.champSelect && state.champSelect.situational && state.champSelect.situational.length ? state.champSelect.situational : null;
  const situ = csSitu || b.situational || [];
  const arrow = lang === 'en' ? '›' : '‹';
  const core = [b.core[0], b.boots, ...b.core.slice(1)].filter(Boolean);
  const ksName = b.runes && b.runes.perks[0] ? b.runes.perks[0].name : '';
  return `
  <div class="card bp">
    <div class="bp-top">
      <div class="stabs">${tabs.map(([key, v]) => `<button class="${choice === key ? 'on' : ''}" data-style="${key}">${v}</button>`).join('')}</div>
      <span class="sbadge">${esc(badge)}</span><span class="dim sm">${L('باتش', 'Patch')} ${esc(state.patch || '')}</span>
    </div>
    <div class="dim sm">${esc(info)}${choice === 'auto' && state.autoReason ? ` · <b class="acc">${esc(state.autoReason)}</b>` : ''}</div>
    ${inSelect ? '' : `<div class="row hero-mini">${img(b.champion, 'champ')}<div><h2>${esc(b.champion.name)} ${b.roleName ? `<span class="dim sm">${esc(b.roleName)}</span>` : ''}</h2><div class="dim sm">${esc(b.archetypeLabel)} · ${esc(b.styleName)}</div></div></div>`}
    <div class="bp-grid">
      <div class="bp-runes">
        <div class="sec"><h3>${L('الرونز', 'Runes')}</h3>${sw('autoRunes')}${apply('importRunes', state.client.connected)}</div>
        <div class="kcards">${opts}</div>
        ${runeTree(b.runes)}
        ${b.runes ? `<div class="dim xs">${esc(b.runes.primary.name)} + ${esc(b.runes.sub.name)}: ${joinL(b.runes.perks.map((p) => esc(p.name)))}</div>` : ''}
        <div class="sec"><h3>${L('السبلز', 'Spells')}</h3>${sw('autoSpells')}${apply('setSpells', state.client.phase === 'ChampSelect')}</div>
        <div class="items">${b.spells.list.map((x) => item(x, { wr: false })).join('')}</div>
      </div>
      <div class="bp-items">
        <div class="sec"><h3>${L('الأغراض', 'Items')}</h3>${sw('autoItemSet')}${apply('importItemSet', state.client.connected)}</div>
        <div class="lbl">${L('البداية', 'Start')}</div><div class="items">${b.starter.items.map((i) => item(i, { name: false })).join('')}</div>
        <div class="lbl">${L('ترتيب الشراء', 'Buy order')}</div><div class="items order">${(b.purchaseOrder || []).map((i) => `<div class="item ${i.big ? 'big' : ''}" title="${esc(i.name)}"><img src="${esc(i.image)}" alt=""></div>`).join('')}</div>
        <div class="lbl">Core${ksName ? ` · ${L('لرونز', 'for')} ${esc(ksName)}` : ''} ${b.coreBuild ? `<span class="dim xs">(${L('فوز', 'Win')} ${pct(b.coreBuild.winRate)} · ${b.coreBuild.games})</span>` : ''}</div>
        <div class="corepath">${core.map((i) => item(i)).join(`<span class="arr">${arrow}</span>`)}</div>
        <div class="dim xs">${L(`ثابت وبنفس الترتيب. يناسب نوع البطل (${esc(b.archetypeLabel)}) والرونز${b.customRunes ? ' (رونزك أنت)' : ''}.`, `Fixed, in this order. Fits the champion type (${esc(b.archetypeLabel)}) and the runes${b.customRunes ? ' (your own page)' : ''}.`)}</div>
        <div class="lbl">Situational <span class="dim xs">${csSitu ? L('(ضد الأعداء اللي اختاروا)', '(vs the enemy picks)') : L('(يتحدد في كل قيم حسب الأعداء)', '(chosen each game from the enemies)')}</span></div>
        ${situ.map((c) => `<div class="sitrow">${img(c)}<div><b>${esc(c.name)}</b> ${c.tag ? `<span class="ptag ${c.tag.c}">${esc(c.tag.t)}</span>` : ''}${c.reason ? `<div class="dim xs">${esc(c.reason)}</div>` : ''}${c.does ? `<div class="does">${L('وش يسوي:', 'What it does:')} ${esc(c.does)}</div>` : ''}</div></div>`).join('')}
      </div>
    </div>
    ${skillTable(b)}
    ${b.personal ? `<div class="sm">${L(`أنت على ${esc(b.champion.name)}: ${b.personal.games} مباراة · فوز ${pct(b.personal.winRate)}`, `You on ${esc(b.champion.name)}: ${b.personal.games} games · ${pct(b.personal.winRate)} wins`)}</div>` : ''}
    <details class="srcs"><summary class="dim xs">${L('المصادر', 'Sources')}</summary><ul class="dim xs">${b.sources.map((x) => `<li>${esc(x)}</li>`).join('')}</ul></details>
  </div>`;
}

function bindPanel(root) {
  root.querySelectorAll('[data-style]').forEach((b) => {
    b.onclick = async () => {
      const st = b.dataset.style;
      if (st !== 'auto' && state.styles && state.styles[st]) state.build = state.styles[st];
      state.styleChoice = st;
      render();
      const r = await lol.setStyle(st);
      if (!r.ok) toast(r.error);
      else if (state.client.phase === 'ChampSelect') toast(L('انحطت رونز وبِلد الأسلوب ✔', 'Runes and build applied ✔'));
    };
  });
  root.querySelectorAll('[data-setting]').forEach((c) => { c.onchange = () => lol.updateSettings({ [c.dataset.setting]: c.checked }); });
  root.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const r = await lol[b.dataset.act]();
      b.disabled = false;
      toast(r.ok ? L('تم ✔', 'Done ✔') : `${L('ما زبط:', 'Failed:')} ${r.error}`);
    };
  });
}

// ---------------------------------------------------------------- champion page

function renderChamp() {
  const tool = $('#champTool');
  if (tool.dataset.lang !== lang) {
    tool.dataset.lang = lang;
    tool.innerHTML = `<div class="card toolbar">
      <div class="row"><input type="text" id="champSearch" placeholder="${L('ابحث عن بطل...', 'Search a champion...')}">
      <select id="rolePick">${Object.entries({ '': L('أي مركز', 'Any role'), ...ROLES() }).map(([key, v]) => `<option value="${key}" ${pickerRole === key ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
      <div class="picker" id="picker"></div></div>`;
    $('#champSearch').oninput = drawPicker;
    $('#rolePick').onchange = (e) => { pickerRole = e.target.value; if (state.build) lol.lookup(state.build.champion.key, pickerRole || null); };
    drawPicker();
  }
  const panel = $('#champPanel');
  panel.innerHTML = state.build ? buildPanel(state.build, false) : `<div class="card dim">${L('اختر بطل من فوق.', 'Pick a champion above.')}</div>`;
  bindPanel(panel);
}

function drawPicker() {
  const box = $('#picker');
  if (!box) return;
  const term = ($('#champSearch') || { value: '' }).value.trim().toLowerCase();
  const list = champions.filter((c) => !term || c.name.toLowerCase().includes(term) || c.id.toLowerCase().includes(term));
  box.innerHTML = list.map((c) => `<button data-key="${c.key}" title="${esc(c.name)}"><img src="${esc(c.image)}" alt=""><span>${esc(c.name)}</span></button>`).join('');
  box.querySelectorAll('button').forEach((b) => { b.onclick = () => lol.lookup(Number(b.dataset.key), pickerRole || null); });
}

// ---------------------------------------------------------------- history / stats / settings

async function renderHist() {
  const el = $('#v-hist');
  const list = await lol.history();
  if (!list.length) { el.innerHTML = `<div class="card dim">${L('بعد كل مباراة يطلع هنا ملخص: وش انقترح عليك ووش اشتريت ومتى.', 'After each game a summary shows here: what was suggested, what you bought and when.')}</div>`; return; }
  el.innerHTML = `<div class="stack">${list.map((h, i) => `
    <div class="card hist ${h.win === true ? 'win' : h.win === false ? 'loss' : ''}">
      <div class="row hrow" data-i="${i}"><img class="champ" src="${esc(h.champion.image)}" alt="">
        <div class="grow"><b>${esc(h.champion.name)}</b> <span class="dim xs">${new Date(h.date).toLocaleString(lang === 'en' ? 'en-GB' : 'ar')}</span>
        <div class="sm">${h.win === true ? `<span class="good">${L('فوز', 'Win')}</span>` : h.win === false ? `<span class="bad">${L('خسارة', 'Loss')}</span>` : ''} · ${h.kda ? `${h.kda.k}/${h.kda.d}/${h.kda.a}` : ''} · ${mmss(h.duration || 0)}${h.followRate !== null && h.followRate !== undefined ? ` · ${L(`اتبعت ${h.followRate}% من الاقتراحات`, `followed ${h.followRate}% of suggestions`)}` : ''}</div></div></div>
      <div id="hd-${i}" class="hdetail" hidden>
        <div class="lbl">${L('انقترح عليك', 'Suggested')}</div>
        ${h.suggested.map((s) => `<div class="row sm">${item(s, { wr: false, name: false })}<b>${esc(s.name)}</b> ${L('بالدقيقة', 'at minute')} ${Math.floor(s.t / 60)} · ${s.boughtAt !== null ? `<span class="good">${L('اشتريته بالدقيقة', 'bought at minute')} ${Math.floor(s.boughtAt / 60)}</span>` : `<span class="bad">${L('ما اشتريته', 'not bought')}</span>`}<span class="dim"> · ${esc(s.reason)}</span></div>`).join('')}
        <div class="lbl">${L('اللي اشتريته', 'What you bought')}</div><div class="items">${h.bought.map((b) => item(b, { wr: false })).join('')}</div>
        ${h.tips.length ? `<div class="lbl">${L('نصايح', 'Tips')}</div><ul class="sm">${h.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
      </div></div>`).join('')}</div>`;
  el.querySelectorAll('.hrow').forEach((d) => { d.onclick = () => { const x = $('#hd-' + d.dataset.i); x.hidden = !x.hidden; }; });
}

function renderStats() {
  const el = $('#v-stats');
  const c = state.crawler || {};
  const st = state.stats || {};
  const states = { running: L('يجمع مباريات', 'Collecting games'), personal: L('يقرأ مبارياتك', 'Reading your games'), stopped: L('متوقف', 'Stopped'), 'no-key': L('يحتاج مفتاح Riot API', 'Needs a Riot API key'), 'bad-key': L('المفتاح منتهي أو غير صالح', 'Key expired or invalid') };
  el.innerHTML = `<div class="g2">
    <div class="card stack sm"><h2>${L('جمع الإحصائيات', 'Statistics')}</h2>
      <div>${L('الحالة:', 'Status:')} <b>${esc(states[c.state] || c.state || '-')}</b></div>
      <div>${L('مباريات الباتش الحالي', 'Games this patch')} (${esc(st.patch || '')}): <span class="big-num">${st.matches || 0}</span> · ARAM: <b>${st.aramMatches || 0}</b></div>
      <div class="dim sm">${L('أبطال فيهم بيانات', 'Champions with data')}: ${st.champions || 0} · ${L('مبارياتك', 'Your games')}: ${st.personalGames || 0} · ${L('هذي الجلسة', 'This session')}: ${c.processed || 0}</div>
      ${c.keyError ? `<div class="bad sm">${esc(c.keyError)}</div>` : ''}
      ${c.lastError && !c.keyError ? `<div class="dim sm">${L('آخر خطأ:', 'Last error:')} ${esc(c.lastError)}</div>` : ''}
      <p class="dim sm">${L('يجمع مباريات Challenger و Grandmaster و Master ويحسب لكل بطل ومركز ولكل رونز أفضل بِلد ونسب الفوز. كل ما شغلته أكثر صارت النتائج أدق.', 'Collects Challenger, Grandmaster and Master games and works out the best build and win rates for each champion, role and rune page. The longer it runs, the better.')}</p>
      ${!state.hasKey ? `<button class="btn" id="goSettings">${L('أضف مفتاح Riot المجاني', 'Add a free Riot key')}</button>` : ''}
    </div>
    <div class="card stack sm"><h2>${L('بيانات اللعبة', 'Game data')}</h2>
      <div>${L('الباتش:', 'Patch:')} <b>${esc(state.patch || '-')}</b></div>
      <p class="dim sm">${L('يتحقق من باتش جديد كل 30 دقيقة ويحدث الأغراض والأبطال تلقائيًا.', 'Checks for a new patch every 30 minutes and updates items and champions.')}</p>
      <button class="btn2" id="refreshData">${L('حدّث بيانات اللعبة الحين', 'Update game data now')}</button>
      <div class="lbl">${L('السجل التقني', 'Technical log')}</div><pre class="log" id="logs"></pre>
    </div></div>`;
  const gs = $('#goSettings');
  if (gs) gs.onclick = () => setView('set');
  $('#refreshData').onclick = async () => {
    const r = await lol.refreshData();
    toast(r.ok ? (r.result.changed ? `${L('تحدث للباتش', 'Updated to patch')} ${r.result.after}` : `${L('بياناتك محدثة', 'Up to date')} (${r.result.after})`) : r.error);
  };
  lol.logs().then((l) => { const x = $('#logs'); if (x) x.textContent = l.slice(-60).join('\n'); });
}

let settingsDrawn = false;
async function renderSettings() {
  const el = $('#v-set');
  if (settingsDrawn) return;
  settingsDrawn = true;
  const s = state.settings;
  const plats = Object.entries(state.platforms || {});
  const version = await lol.version();
  const chk = (id, label, on = s[id]) => `<label class="tg"><input type="checkbox" id="${id}" ${on ? 'checked' : ''}><span>${label}</span></label>`;
  el.innerHTML = `<div class="g2">
    <div class="card stack sm"><h2>${L('اللغة', 'Language')}</h2>
      <div class="seg" id="langSeg"><button data-l="ar" class="${lang === 'ar' ? 'on' : ''}">العربية</button><button data-l="en" class="${lang === 'en' ? 'on' : ''}">English</button></div>
      <h2>${L('التلقائي', 'Automatic')}</h2>
      ${chk('autoRunes', L('حط الرونز لما تثبت البطل', 'Set runes when you lock in'))}
      ${chk('autoItemSet', L('أضف البِلد لمتجر اللعبة', 'Add the build to the in-game shop'))}
      ${chk('autoSpells', L('حط السبلز المقترحة', 'Set the suggested spells'))}
      ${chk('autoAccept', L('اقبل المباراة تلقائيًا', 'Auto-accept matches'))}
      <div class="fl"><span>${L('أسلوب اللعب الافتراضي', 'Default play style')}</span>
        <select id="playstyle"><option value="auto" ${s.playstyle === 'auto' ? 'selected' : ''}>${L('تلقائي', 'Auto')}</option>${Object.entries(state.styleNames || {}).map(([key, v]) => `<option value="${key}" ${s.playstyle === key ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
    </div>
    <div class="card stack sm"><h2>${L('مفتاح Riot API (مجاني)', 'Riot API key (free)')}</h2>
      <p class="dim sm">${L('لجمع إحصائيات المباريات. البرنامج يشتغل بدونه بس البِلد يكون تقريبي. المفتاح التجريبي ينتهي كل 24 ساعة، والمفتاح الشخصي (Personal API Key) مجاني وما ينتهي.', 'Used to collect match statistics. The app works without it, but builds are approximate. Development keys expire every 24 hours; a Personal API Key is free and does not expire.')}</p>
      <button class="btn2" id="openDev">${L('افتح موقع مطوري Riot', 'Open the Riot developer site')}</button>
      <input type="password" id="apiKey" class="ltr" placeholder="RGAPI-...">
      <div class="dim xs">${L('المفتاح الحالي:', 'Current key:')} ${s.apiKey ? esc(s.apiKey) : L('لا يوجد', 'none')}</div>
      ${chk('collectStats', L('اجمع إحصائيات المباريات في الخلفية', 'Collect match statistics in the background'))}
      ${chk('statsAram', L('اجمع إحصائيات ARAM بعد', 'Collect ARAM statistics too'), s.statsAram !== false)}
      <div class="fl"><span>${L('منطقتك', 'Your region')}</span><select id="platform">${plats.map(([key, v]) => `<option value="${key}" ${s.platform === key ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select></div>
      <div class="lbl">${L('مناطق جمع الإحصائيات', 'Regions to collect from')}</div>
      <div class="row wrap">${plats.map(([key, v]) => `<label class="tg xs"><input type="checkbox" class="plat" value="${key}" ${s.platforms.includes(key) ? 'checked' : ''}><span>${esc(v)}</span></label>`).join('')}</div>
      <button class="btn" id="saveKey">${L('احفظ', 'Save')}</button>
    </div>
    <div class="card stack sm"><h2>${L('النافذة', 'Window')}</h2>
      ${chk('alwaysOnTop', L('فوق اللعبة دائمًا (شغّل اللعبة على Borderless)', 'Always on top (play in Borderless)'))}
      ${chk('clickThrough', L('النقرات تعدّي للعبة', 'Clicks pass through to the game'))}
      <div class="fl"><span>${L('الشفافية', 'Opacity')}</span><input type="range" id="opacity" min="0.3" max="1" step="0.05" value="${s.opacity}"></div>
      <div class="dim xs ltr">Ctrl+Shift+L ${L('إظهار/إخفاء', 'show/hide')} · Ctrl+Shift+K ${L('مصغر', 'compact')} · Ctrl+Shift+J ${L('تمرير النقرات', 'click-through')} · Ctrl+Shift+O ${L('الطبقة', 'overlay')}</div>
      <div class="fl col"><span>${L('مجلد اللعبة (اختياري)', 'Game folder (optional)')}</span><input type="text" id="installPath" class="ltr" placeholder="C:\\Riot Games\\League of Legends" value="${esc(s.installPath)}"></div>
    </div>
    <div class="card stack sm"><h2>${L('الطبقة فوق اللعبة', 'In-game overlay')}</h2>
      <p class="dim sm">${L('المهارة اللي ترقيها، والتنبيهات، والغرض التالي فوق اللعبة. النقرات تعدّي للعبة.', 'The skill to level, alerts and the next item, on top of the game. Clicks pass through.')}</p>
      ${chk('overlay', L('شغّل الطبقة', 'Enable the overlay'))}
      ${chk('overlaySkill', L('علامة ترقية المهارات', 'Skill level-up marker'))}
      ${chk('overlayAlerts', L('التنبيهات', 'Alerts'))}
      ${chk('overlayPanel', L('الغرض التالي والأغراض المهمة', 'Next item and important items'))}
      ${chk('alertSound', L('صوت مع التنبيهات المهمة', 'Sound with important alerts'))}
      <div class="fl"><span>${L('الحجم', 'Size')}</span><input type="range" id="overlayScale" min="0.6" max="1.6" step="0.05" value="${s.overlayScale || 1}"></div>
      <div class="row"><button class="btn" id="editOverlay">${L('عدّل أماكن العناصر', 'Move the boxes')}</button><button class="btn2" id="testOverlay">${L('جرّب التنبيهات', 'Test alerts')}</button></div>
    </div>
    <div class="card stack sm"><h2>${L('التحديثات', 'Updates')}</h2>
      <div class="sm">${L('نسخة البرنامج:', 'Version:')} ${esc(version)}</div>
      <input type="text" id="updateRepo" class="ltr" placeholder="owner/repo" value="${esc(s.updateRepo || '')}">
      <button class="btn2" id="checkUpdate">${L('تحقق من تحديث', 'Check for updates')}</button>
      <div id="updateResult" class="sm"></div>
    </div></div>`;
  el.querySelectorAll('#langSeg button').forEach((b) => { b.onclick = () => lol.updateSettings({ lang: b.dataset.l }); });
  $('#openDev').onclick = () => lol.openUrl('https://developer.riotgames.com/');
  $('#saveKey').onclick = async () => {
    const patch = { collectStats: $('#collectStats').checked, statsAram: $('#statsAram').checked, platform: $('#platform').value, platforms: [...document.querySelectorAll('.plat:checked')].map((x) => x.value) };
    const key = $('#apiKey').value.trim();
    if (key) patch.apiKey = key;
    await lol.updateSettings(patch);
    $('#apiKey').value = '';
    toast(L('انحفظ ✔', 'Saved ✔'));
    settingsDrawn = false;
  };
  for (const id of ['autoRunes', 'autoItemSet', 'autoSpells', 'autoAccept', 'alwaysOnTop', 'clickThrough', 'overlay', 'overlaySkill', 'overlayAlerts', 'overlayPanel', 'alertSound']) {
    $('#' + id).onchange = (e) => lol.updateSettings({ [id]: e.target.checked });
  }
  $('#playstyle').onchange = (e) => lol.setStyle(e.target.value);
  $('#opacity').oninput = (e) => lol.updateSettings({ opacity: Number(e.target.value) });
  $('#overlayScale').onchange = (e) => lol.updateSettings({ overlayScale: Number(e.target.value) });
  $('#installPath').onchange = (e) => lol.updateSettings({ installPath: e.target.value.trim() });
  $('#updateRepo').onchange = (e) => lol.updateSettings({ updateRepo: e.target.value.trim() });
  $('#editOverlay').onclick = () => { lol.overlayEdit(true); toast(L('اسحب العناصر فوق اللعبة ثم اضغط «حفظ وإنهاء»', 'Drag the boxes over the game, then press "Save"')); };
  $('#testOverlay').onclick = () => lol.overlayTest();
  $('#checkUpdate').onclick = async () => {
    const r = await lol.checkUpdate();
    const out = $('#updateResult');
    if (!r.ok) { out.textContent = r.error; return; }
    const u = r.result;
    if (!u.configured) { out.textContent = u.message; return; }
    if (!u.available) { out.innerHTML = `<span class="good">${L('عندك آخر نسخة', 'You have the latest version')} (${esc(u.current)})</span>`; return; }
    out.innerHTML = `${L('نسخة جديدة متوفرة:', 'New version available:')} ${esc(u.latest)} <button class="btn" id="dl">${L('حمّلها', 'Download')}</button>`;
    $('#dl').onclick = () => lol.openUrl(u.url);
  };
}

// ---------------------------------------------------------------- render loop

function applyLang() {
  const l = state.settings && state.settings.lang === 'en' ? 'en' : 'ar';
  if (l === lang && document.documentElement.lang === l) return false;
  lang = l;
  document.documentElement.lang = l;
  document.documentElement.dir = l === 'en' ? 'ltr' : 'rtl';
  settingsDrawn = false;
  return true;
}

function render() {
  if (!state) return;
  if (applyLang()) lol.champions().then((c) => { if (c.length) champions = c; drawPicker(); });
  document.body.classList.toggle('compact', !!state.settings.compact);
  renderRail();
  renderHeader();
  if (view === 'now') renderNow();
  else if (view === 'champ') { if (!document.activeElement || document.activeElement.id !== 'champSearch') renderChamp(); }
  else if (view === 'stats') renderStats();
  else if (view === 'set') renderSettings();
}

// The "Now" page follows the client: champion select and the game bring you back to it.
let lastPhase = null;
let lastLive = null;
function follow() {
  const phase = state.client.phase;
  const live = !!(state.game && state.game.active);
  if (phase !== lastPhase || live !== lastLive) {
    if ((phase === 'ChampSelect' || live) && view !== 'now') setView('now');
    else if (phase === 'EndOfGame' && state.lastGame && lastPhase !== null) setView('hist');
    if (live && !lastLive) liveTab = 'dash';
    lastPhase = phase;
    lastLive = live;
  }
}

lol.onState((s) => {
  state = s;
  follow();
  if (view === 'stats' && document.activeElement && document.activeElement.tagName === 'BUTTON') return;
  render();
});

(async () => {
  state = await lol.getState();
  setView('now');
  const load = async () => { champions = await lol.champions(); if (!champions.length) setTimeout(load, 2000); else drawPicker(); };
  load();
})();
