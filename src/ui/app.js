'use strict';
/* global lol */
const $ = (sel) => document.querySelector(sel);
let state = null;
let currentTab = 'game';
let userPickedTab = false;
let champions = [];
let pickerRole = '';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = (x) => (x === undefined || x === null ? '' : `${Math.round(x * 100)}%`);
const mmss = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const ROLES = { TOP: 'توب', JUNGLE: 'جنقل', MIDDLE: 'ميد', BOTTOM: 'بوت', UTILITY: 'سبورت', ARAM: 'ARAM' };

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
  return `<div class="item" title="${esc(i.name)}${i.gold ? ' - ' + i.gold + ' ذهب' : ''}">${w}<img src="${esc(i.image)}" alt="">${name ? `<div class="n">${esc(i.name)}</div>` : ''}</div>`;
}

function setTab(tab, byUser) {
  currentTab = tab;
  if (byUser) userPickedTab = true;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === `tab-${tab}`));
  render();
  if (tab === 'history') renderHistory();
}

document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => setTab(b.dataset.tab, true)));
$('#compactBtn').addEventListener('click', () => lol.updateSettings({ compact: !(state && state.settings.compact) }));

function renderStatus() {
  if (!state) return;
  const c = state.client;
  const phases = { None: 'بدون', Lobby: 'اللوبي', Matchmaking: 'يبحث عن مباراة', ReadyCheck: 'قبول المباراة', ChampSelect: 'اختيار الأبطال', InProgress: 'في المباراة', EndOfGame: 'نهاية المباراة', WaitingForStats: 'انتظار النتائج', PreEndOfGame: 'نهاية المباراة', GameStart: 'بداية المباراة', Reconnect: 'إعادة اتصال' };
  const parts = [
    `<span class="pill ${c.connected ? 'on' : 'off'}">${c.connected ? 'العميل متصل' : 'العميل غير متصل'}</span>`,
    c.connected ? `<span class="pill">${esc(phases[c.phase] || c.phase)}</span>` : '',
    state.game && state.game.active ? '<span class="pill on">المباراة الحية</span>' : '',
    state.mode === 'aram' ? '<span class="pill aram">ARAM</span>' : '',
    state.patch ? `<span class="pill">باتش ${esc(state.patch)}</span>` : '',
    c.summoner ? `<span class="pill">${esc(c.summoner.name)}${c.summoner.tag ? '#' + esc(c.summoner.tag) : ''}</span>` : '',
  ];
  $('#status').innerHTML = parts.join('');
  document.body.classList.toggle('compact', !!state.settings.compact);
}

const k = (n) => (Math.abs(n) >= 1000 ? `${(n / 1000).toFixed(1)}k` : String(n));
const signK = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + k(Math.abs(n));
const img = (i, cls = '') => (i ? `<img class="${cls}" src="${esc(i.image)}" title="${esc(i.name)}" alt="">` : '');

function renderGame() {
  const g = state.game;
  const el = $('#tab-game');
  if (state.status === 'error') { el.innerHTML = `<div class="empty bad">${esc(state.error)}</div>`; return; }
  if (!g || !g.active) {
    el.innerHTML = `<div class="empty">ادخل مباراة وبتظهر هنا الأغراض المضادة لأعدائك بشكل مباشر.<br>
      <span class="small">قبل المباراة: افتح تبويب «البِلد» أو «اختيار الأبطال».</span>
      ${state.lastGame ? `<br><br><button class="btn ghost" id="seeLast">شوف ملخص آخر مباراة</button>` : ''}</div>`;
    const b = $('#seeLast');
    if (b) b.onclick = () => setTab('history', true);
    return;
  }
  const sk = g.skill;
  const skillHtml = sk ? `<div class="card next"><h2>رقّ المهارة الحين</h2><div class="row"><span class="skill big-skill">${esc(sk.key)}</span><div><b dir="auto">${esc(sk.name)}</b><div class="small muted">${sk.pointsLeft > 1 ? `عندك ${sk.pointsLeft} نقاط` : 'عندك نقطة مهارة'}${sk.generic ? ' · ترتيب عام' : ''}</div></div></div></div>` : '';
  const alertsHtml = (g.alerts && g.alerts.length) ? `<div class="card"><h2>تنبيهات</h2>${g.alerts.map((a) => `<div class="alert-row ${a.level}">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<div><b>${esc(a.text)}</b><div class="small muted">${esc(a.sub)}</div></div></div>`).join('')}</div>` : '';

  // The fixed core build of the chosen runes, then the situational items of this game.
  const b0 = state.build;
  const ks = b0 && b0.runes && b0.runes.perks[0];
  const goldTxt = (p) => (p.affordable ? '<span class="good">معك ذهب يكفي</span>' : `<span class="muted">ينقصك ${p.missing}</span>${p.buyNow ? `<div class="small muted">اشترِ الحين: ${esc(p.buyNow.name)}</div>` : ''}`);
  const coreHtml = (g.core || []).map((c, i) => `
    <div class="cstep ${c.done ? 'done' : ''} ${c.next ? 'next' : ''}">
      <span class="num">${c.done ? '✔' : i + 1}</span>${img(c, 'pimg')}
      <div class="pbody"><b>${esc(c.name)}</b> <span class="small muted">${esc(c.slot)}</span>${c.does && !c.done ? `<div class="does">${esc(c.does)}</div>` : ''}</div>
      <div class="pgold">${c.done ? '<span class="good">عندك</span>' : goldTxt(c)}</div>
    </div>`).join('');
  const rushHtml = g.rush ? `<div class="rush">${img(g.rush)}<div><b>اشترِ ${esc(g.rush.name)} الحين (${g.rush.gold})</b>
    <div class="small">قطعة من ${esc(g.rush.forItem.name)}: ${esc(g.rush.reason)}. كمّل الغرض بعد البِلد الثابت.</div></div></div>` : '';
  const sitHtml = (g.situational || []).map((p, i) => `
    <div class="prio ${p.tag.c}">
      <span class="num">${i + 1}</span>${img(p, 'pimg')}
      <div class="pbody">
        <div class="ptitle"><b>${esc(p.name)}</b> <span class="ptag ${p.tag.c}">${esc(p.tag.t)}</span></div>
        <div class="small muted">${esc(p.reason)}</div>
        ${p.does ? `<div class="does">وش يسوي: ${esc(p.does)}</div>` : ''}
        ${p.against && p.against.length ? `<div class="vs">${p.against.map((a) => `<span class="vschip">${img(a)}<b>${esc(a.name)}</b> <span class="muted">${esc(a.kda)}</span></span>`).join('')}</div>` : ''}
      </div>
      <div class="pgold">${goldTxt(p)}</div>
    </div>`).join('') || '<div class="muted">ما فيه شي إضافي يحتاجه هالقيم</div>';
  const pr = (g.priority || []).map((p, i) => `
    <div class="prio ${p.tag.c}">
      <span class="num">${i + 1}</span>${img(p, 'pimg')}
      <div class="pbody">
        <div class="ptitle"><b>${esc(p.name)}</b> <span class="ptag ${p.tag.c}">${esc(p.tag.t)}</span></div>
        <div class="small muted">${esc(p.reason)}</div>
        ${p.against && p.against.length ? `<div class="vs">${p.against.map((a) => `<span class="vschip">${img(a)}<b>${esc(a.name)}</b> <span class="muted">${esc(a.kda)}</span></span>`).join('')}</div>` : ''}
      </div>
      <div class="pgold ${p.affordable ? 'good' : 'muted'}">${p.affordable ? 'معك ذهب يكفي' : `ينقصك ${p.missing}`}${!p.affordable && p.buyNow ? `<div class="small">اشترِ الحين: ${esc(p.buyNow.name)}</div>` : ''}</div>
    </div>`).join('') || '<div class="muted">بناؤك مكتمل 👌</div>';
  const sw = (g.swaps || []).length
    ? g.swaps.map((s) => `<div class="swap">${img(s.sell)}<span class="bad">بيع ${esc(s.sell.name)}</span>${s.buy ? `<span class="arrow">←</span>${img(s.buy)}<span class="good">اشترِ ${esc(s.buy.name)}</span>` : ''}<div class="small muted" style="flex-basis:100%">${esc(s.reason)}</div></div>`).join('')
    : '<div class="good">أغراضك كلها في مكانها، لا تبيع شي</div>';

  // Enemies and the answer to each
  const tg = g.teamGold || { team: 0, enemy: 0, diff: 0 };
  const answer = (list, empty) => (list.length ? list.map((c) => `
      <div class="ans">${img(c)}<div><b>${esc(c.name)}</b> <span class="muted small">${c.gold}</span>
        <div class="small">${esc(c.why)}</div><div class="does">${esc(c.does)}</div></div></div>`).join('') : `<div class="small muted">${empty}</div>`);
  const cards = (g.enemyCards || []).map((e) => `
    <details class="ecard2" ${e.threat >= 55 ? 'open' : ''}>
      <summary>
        <img class="champ big" src="${esc(e.champion.image)}" alt="">
        <div class="ebody">
          <div class="row"><b>${esc(e.champion.name)}</b><span class="muted small">لفل ${e.level} · ${esc(e.kda)}</span></div>
          <div class="tags">${e.tags.map((t) => `<span class="etag ${t.c}">${esc(t.t)}</span>`).join('')}</div>
        </div>
        <div class="estat"><div class="${e.status.c}">${esc(e.status.t)}</div><div class="ediff ${e.diff >= 0 ? 'good' : 'bad'}">${signK(e.diff)}</div></div>
        <div class="ecounters">${[...e.counters.survive.slice(0, 1), ...e.counters.kill.slice(0, 1)].map((c) => img(c)).join('')}</div>
      </summary>
      <div class="edetail">
        <div class="lbl">بِلده الحين</div>
        ${e.items.length ? `<div class="eitems2">${e.items.map((i) => `<div class="eit" title="${esc(i.does)}">${img(i)}<div><div class="small">${esc(i.name)}</div>${i.danger.map((d) => `<span class="dchip">${esc(d)}</span>`).join('')}</div></div>`).join('')}</div>` : '<div class="small muted">ما اشترى أغراض كاملة بعد</div>'}
        <div class="ans2">
          <div><div class="lbl">🛡 عشان تتحمله</div>${answer(e.counters.survive, 'ضرره مو مشكلة عليك')}</div>
          <div><div class="lbl">⚔ عشان تقتله</div>${answer(e.counters.kill, 'ما يحتاج غرض خاص: بِلدك يكفي')}</div>
        </div>
      </div>
    </details>`).join('');

  el.innerHTML = `
  ${skillHtml || alertsHtml ? `<div class="grid" style="margin-bottom:12px">${skillHtml}${alertsHtml}</div>` : ''}
  <div class="grid two">
    <div class="card">
      <div class="row" style="justify-content:space-between"><h2>البِلد الثابت</h2><span class="muted small">ذهبك <b class="gold">${g.gold}</b></span></div>
      <div class="small muted" style="margin-bottom:6px">${ks ? `لرونز ${esc(ks.name)} · ` : ''}أسلوب ${esc(state.styleNames[g.style] || '')} · ما يتغير خلال القيم${g.coreDone ? ' · <span class="good">خلّصته ✔</span>' : ''}</div>
      ${coreHtml}
      ${rushHtml}
      <h3>السيتويشنال لهذا القيم ${g.coreDone ? '' : '<span class="small muted">(بعد البِلد الثابت)</span>'}</h3>
      ${sitHtml}
      <h3>بدّل</h3>${sw}
    </div>
    <div class="card hide-compact">
      <h2>الأعداء والمضاد لكل واحد</h2>
      <div class="teamgold ${tg.diff >= 0 ? 'ahead' : 'behind'}">قيمة أغراض فريقك ${k(tg.team)} · العدو ${k(tg.enemy)} (${signK(tg.diff)})</div>
      ${cards}
    </div>
  </div>
  <div class="muted small" style="margin-top:10px">⏱ ${mmss(g.time)} · ${esc(state.styleNames[g.style] || '')}${g.autoReason ? ' (تلقائي: ' + esc(g.autoReason) + ')' : ''} · المعلومات من واجهة Riot الرسمية للمباراة.</div>`;
}

function counterCard(c) {
  const tag = c.critical ? '<span class="badge crit">مهم جدًا</span>' : c.important ? '<span class="badge">مهم</span>' : '';
  return `<div class="counter ${c.critical ? 'critical' : ''}">
      <img src="${esc(c.image)}" alt="">
      <div><div class="title">${esc(c.name)} ${tag}<span class="small muted"> ${c.gold} ذهب</span></div>
      ${c.against && c.against.length ? `<div class="against">${c.critical ? 'مهم جدًا' : 'مفيد'} ضد: ${esc(c.against.join('، '))}</div>` : ''}
      <ul>${c.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>
    </div>`;
}

function runeTreeHtml(r) {
  if (!r || !r.tree) return '';
  const t = r.tree;
  const styleRow = (active) => `<div class="rstyles">${t.styles.map((s) => `<img class="${s.id === active ? 'on' : ''}" src="${esc(s.icon)}" title="${esc(s.name)}" alt="">`).join('')}</div>`;
  const rows = (slots, key) => slots.map((row, i) => `<div class="rrow ${key && i === 0 ? 'keys' : ''}">${row.map((x) => `<img class="${x.on ? 'on' : ''}" src="${esc(x.icon)}" title="${esc(x.name)}" alt="">`).join('')}</div>`).join('');
  return `<div class="rtree">
    <div class="rcol">${styleRow(r.primary.id)}${rows(t.primary, true)}</div>
    <div class="rcol">${styleRow(r.sub.id)}${rows(t.sub, false)}
      <div class="shards">${t.shards.map((row) => `<div class="rrow">${row.map((x) => `<img class="${x.on ? 'on' : ''}" src="${esc(x.icon)}" title="${esc(x.name)}" alt="">`).join('')}</div>`).join('')}</div>
    </div>
  </div>
  <div class="small muted">${esc(r.primary.name)} + ${esc(r.sub.name)}: ${r.perks.map((p) => esc(p.name)).join('، ')} · ${r.shards.map((s) => esc(s.name)).join('، ')}</div>`;
}

const SRC = { stats: 'إحصائيات الرانكات العالية', riot: 'توصية Riot', rules: 'محسوب' };

function renderBuildCard(b) {
  if (!b) return '';
  const choice = state.styleChoice || b.style;
  const tabs = [['auto', 'تلقائي'], ['balanced', 'افتراضي · الأشهر'], ['aggressive', 'هجومي'], ['defensive', 'دفاعي']];
  const info = (state.styleInfo || {})[choice] || '';
  const conf = { high: 'ثقة عالية', medium: 'ثقة متوسطة', low: 'عينة صغيرة', rules: 'تقريبي' }[b.confidence];
  const badge = b.stats ? `فوز ${pct(b.stats.winRate)}${b.pickRate ? ` · اختيار ${(b.pickRate * 100).toFixed(1)}%` : ''} · ${b.stats.games.toLocaleString('en')} مباراة` : conf;
  const opts = (b.runeOptions || []).map((o) => {
    const ks = state.styles && state.styles[o.style] && state.styles[o.style].runes.perks[0];
    const sb = state.styles && state.styles[o.style];
    const coreIcons = sb ? [sb.boots, ...sb.core].filter(Boolean).map((i) => `<img class="mini" src="${esc(i.image)}" title="${esc(i.name)}" alt="">`).join('') : '';
    return ks ? `<button class="kcard ${b.style === o.style ? 'on' : ''}" data-style="${o.style}"><img src="${esc(ks.icon)}" alt=""><div><b>${esc(ks.name)}</b><div class="small muted">${esc(o.styleName)} · ${esc(SRC[o.source] || '')}${o.winRate ? ' · فوز ' + pct(o.winRate) : ''}</div><div class="minis">${coreIcons}</div></div></button>` : '';
  }).join('');
  const sw = (id, on) => `<label class="switch"><input type="checkbox" data-setting="${id}" ${on ? 'checked' : ''}><span></span></label>`;
  const s = state.settings;
  const situ = state.champSelect && state.champSelect.situational && state.champSelect.situational.length ? state.champSelect.situational : null;
  return `
  <div class="card">
    <div class="row wrap" style="justify-content:space-between">
      <div class="stabs">${tabs.map(([kk, v]) => `<button class="stab ${choice === kk ? 'on' : ''}" data-style="${kk}">${v}</button>`).join('')}</div>
      <span class="sbadge">${esc(badge)}</span>
    </div>
    <div class="small muted" style="margin:6px 0 12px">${esc(info)}${choice === 'auto' && state.autoReason ? ` · <b class="gold">${esc(state.autoReason)}</b>` : ''}</div>
    <div class="row wrap"><img class="champ big" src="${esc(b.champion.image)}" alt="">
      <div><h2 style="margin:0">${esc(b.champion.name)} ${b.roleName ? `<span class="small muted">${esc(b.roleName)}</span>` : ''}</h2>
      <div class="small muted">${esc(b.archetypeLabel)} · ${esc(b.styleName)} · باتش ${esc(state.patch || '')}</div></div>
    </div>

    <div class="sec"><h3>الرونز</h3>${sw('autoRunes', s.autoRunes)}<button class="btn ghost sm" data-act="importRunes" ${state.client.connected ? '' : 'disabled'}>طبّق في العميل</button></div>
    <div class="kcards">${opts}</div>
    ${runeTreeHtml(b.runes)}

    <div class="sec"><h3>السبلز</h3>${sw('autoSpells', s.autoSpells)}<button class="btn ghost sm" data-act="setSpells" ${state.client.phase === 'ChampSelect' ? '' : 'disabled'}>طبّق في العميل</button></div>
    <div class="items">${b.spells.list.map((x) => item(x, { wr: false })).join('')}</div>
    ${b.skillOrder ? `<div class="sec"><h3>ترتيب المهارات</h3></div><div>${b.skillOrder.max.split('>').map((x) => `<span class="skill">${x}</span>`).join('<span class="muted">›</span> ')}${b.skillOrder.first ? `<span class="small muted"> · أول 3: ${b.skillOrder.first.join(' ')}</span>` : ''}${b.skillOrder.generic ? '<div class="small muted">ترتيب عام: يصير دقيق للبطل لما تتجمع إحصائيات (يحتاج مفتاح Riot)</div>' : ''}</div>` : ''}

    <div class="sec"><h3>البِلد في متجر اللعبة</h3>${sw('autoItemSet', s.autoItemSet)}<button class="btn ghost sm" data-act="importItemSet" ${state.client.connected ? '' : 'disabled'}>طبّق في العميل</button></div>
    <h3>البداية</h3><div class="items">${b.starter.items.map((i) => item(i, { name: false })).join('')}</div>
    <h3>ترتيب الشراء</h3><div class="items order">${(b.purchaseOrder || []).map((i) => `<div class="item ${i.big ? 'big' : ''}" title="${esc(i.name)}"><img src="${esc(i.image)}" alt=""></div>`).join('')}</div>
    <h3>البِلد الثابت${b.runes && b.runes.perks[0] ? ` لرونز ${esc(b.runes.perks[0].name)}` : ''} ${b.coreBuild ? `<span class="small">(فوز ${pct(b.coreBuild.winRate)} في ${b.coreBuild.games} مباراة)</span>` : ''}</h3>
    <div class="items core-row">${b.core[0] ? item(b.core[0]) : ''}${b.boots ? item(b.boots) : ''}${b.core.slice(1).map((i) => item(i)).join('')}</div>
    <div class="small muted">بهالترتيب ودايمًا نفسه. مبني على نوع البطل (${esc(b.archetypeLabel)}) والرونز المختارة${b.customRunes ? ' (رونزك أنت من العميل)' : ''}. اللي يتغير هو السيتويشنال تحت.</div>
    <h3>السيتويشنال ${situ ? '<span class="small muted">(ضد الأعداء اللي اختاروا)</span>' : '<span class="small muted">(يتحدد في كل قيم حسب الأعداء)</span>'}</h3>
    ${(situ || b.situational).map((c) => `<div class="sitrow">${img(c)}<div><b>${esc(c.name)}</b> ${c.tag ? `<span class="ptag ${c.tag.c}">${esc(c.tag.t)}</span>` : ''}${c.reason ? `<div class="small muted">${esc(c.reason)}</div>` : ''}${c.does ? `<div class="does">وش يسوي: ${esc(c.does)}</div>` : ''}</div></div>`).join('')}
    ${b.personal ? `<h3>أنت على ${esc(b.champion.name)}</h3><div class="small">${b.personal.games} مباراة · فوز ${pct(b.personal.winRate)}</div>` : ''}
    <h3>المصادر</h3><ul class="small muted">${b.sources.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>
  </div>`;
}

function bindActions(root) {
  root.querySelectorAll('[data-style]').forEach((b) => {
    b.onclick = async () => {
      const st = b.dataset.style;
      if (st !== 'auto' && state.styles && state.styles[st]) state.build = state.styles[st];
      state.styleChoice = st;
      render();
      const r = await lol.setStyle(st);
      if (!r.ok) toast(r.error);
      else if (state.client.phase === 'ChampSelect') toast('انحطت رونات وبِلد الأسلوب ✔');
    };
  });
  root.querySelectorAll('[data-setting]').forEach((c) => {
    c.onchange = () => lol.updateSettings({ [c.dataset.setting]: c.checked });
  });
  root.querySelectorAll('[data-act]').forEach((b) => {
    b.onclick = async () => {
      b.disabled = true;
      const r = await lol[b.dataset.act]();
      b.disabled = false;
      toast(r.ok ? 'تم ✔' : `ما زبط: ${r.error}`);
    };
  });
}

function renderBuild() {
  const el = $('#tab-build');
  const roleBtns = Object.entries({ '': 'أي مركز', ...ROLES }).map(([k, v]) => `<option value="${k}" ${pickerRole === k ? 'selected' : ''}>${v}</option>`).join('');
  const search = el.querySelector('#champSearch');
  const q = search ? search.value : '';
  el.innerHTML = `
    <div class="grid">
      ${state.build ? renderBuildCard(state.build) : '<div class="card empty">اختر بطل من القائمة، أو ادخل اختيار الأبطال وبيطلع البِلد تلقائيًا.</div>'}
      <div class="card hide-compact">
        <h2>ابحث عن بطل</h2>
        <div class="row"><input type="text" id="champSearch" placeholder="اسم البطل..." style="direction:rtl;text-align:right" value="${esc(q)}">
        <select id="rolePick">${roleBtns}</select></div>
        <div class="picker" id="picker"></div>
      </div>
    </div>`;
  bindActions(el);
  const s = el.querySelector('#champSearch');
  const drawPicker = () => {
    const term = s.value.trim().toLowerCase();
    el.querySelector('#picker').innerHTML = champions
      .filter((c) => !term || c.name.toLowerCase().includes(term) || c.id.toLowerCase().includes(term))
      .map((c) => `<button data-key="${c.key}"><img src="${esc(c.image)}" alt="">${esc(c.name)}</button>`).join('');
    el.querySelectorAll('#picker button').forEach((b) => { b.onclick = () => lol.lookup(Number(b.dataset.key), pickerRole || null); });
  };
  s.oninput = drawPicker;
  el.querySelector('#rolePick').onchange = (e) => { pickerRole = e.target.value; if (state.build) lol.lookup(state.build.champion.key, pickerRole || null); };
  drawPicker();
  if (q) { s.focus(); s.setSelectionRange(q.length, q.length); }
}

function renderSelect() {
  const el = $('#tab-select');
  const cs = state.champSelect;
  if (!cs) { el.innerHTML = '<div class="empty">لما تدخل اختيار الأبطال بيظهر هنا تحليل فريق العدو والبِلد المناسب.</div>'; return; }
  const a = cs.enemyAnalysis;
  el.innerHTML = `
  <div class="grid">
    <div class="card">
      <h2>${cs.mode === 'aram' ? 'ARAM: الجسر' : `مركزك: ${esc(cs.roleName)}`}</h2>
      ${cs.bench && cs.bench.length > 1 ? `<h3>البنش: أفضل بطل لك</h3>${cs.bench.map((c) => `
        <div class="bench ${c.best ? 'best' : ''}"><img class="champ" src="${esc(c.image)}" alt="">
          <div style="flex:1"><b>${esc(c.name)}</b>${c.mine ? ' <span class="small muted">(بطلك)</span>' : ''}${c.best ? ' <span class="badge">الأفضل</span>' : ''}
          <div class="small muted">${esc(c.archetype)}${c.need ? ' · ' + esc(c.need) : ''}</div></div>
          <div class="small" style="text-align:center">${c.winRate !== null ? `فوز ${pct(c.winRate)}<div class="muted">${c.games} مباراة</div>` : '<span class="muted">بدون إحصائيات</span>'}</div>
        </div>`).join('')}<div class="small muted" style="margin-bottom:8px">بدّل مع البطل الأفضل من البنش فوق في العميل.</div>` : ''}
      <h3>فريقك</h3><div class="row wrap">${cs.allies.map((c) => `<img class="champ" title="${esc(c.name)}" src="${esc(c.image)}" alt="">`).join('') || '<span class="muted">-</span>'}</div>
      <h3>الأعداء</h3><div class="row wrap">${cs.enemies.map((c) => `<img class="champ" title="${esc(c.name)}" src="${esc(c.image)}" alt="">`).join('') || '<span class="muted">ما اختاروا بعد</span>'}</div>
      ${a ? `
      <h3>تحليل تشكيلة العدو</h3>
      <div class="bar"><div class="p" style="width:${a.physical}%"></div><div class="m" style="width:${a.magic}%"></div></div>
      <div class="legend"><span>فيزيائي ${a.physical}%</span><span>سحري ${a.magic}%</span></div>
      <div class="threat"><span style="min-width:120px">العلاج</span><div class="meter"><span style="width:${a.healing}%"></span></div></div>
      <div class="threat"><span style="min-width:120px">الدروع الواقية</span><div class="meter"><span style="width:${a.shielding}%"></span></div></div>
      <div class="threat"><span style="min-width:120px">شل الحركة</span><div class="meter"><span style="width:${a.cc}%"></span></div></div>
      <div class="small muted">دبابات: ${a.tanks} ${a.assassins.length ? ' · قتلة: ' + a.assassins.map(esc).join('، ') : ''}</div>` : ''}
    </div>
    ${state.build ? renderBuildCard(state.build) : ''}
  </div>`;
  bindActions(el);
}

async function renderHistory() {
  const el = $('#tab-history');
  const list = await lol.history();
  if (!list.length) { el.innerHTML = '<div class="empty">بعد كل مباراة بيطلع هنا ملخص: وش انقترح عليك ووش اشتريت ومتى.</div>'; return; }
  el.innerHTML = list.map((h, i) => `
    <div class="hist ${h.win === true ? 'win' : h.win === false ? 'loss' : ''}" data-i="${i}">
      <img class="champ" src="${esc(h.champion.image)}" alt="">
      <div style="flex:1"><b>${esc(h.champion.name)}</b> <span class="small muted">${new Date(h.date).toLocaleString('ar')}</span>
        <div class="small">${h.win === true ? '<span class="good">فوز</span>' : h.win === false ? '<span class="bad">خسارة</span>' : ''} · ${h.kda ? `${h.kda.k}/${h.kda.d}/${h.kda.a}` : ''} · ${mmss(h.duration || 0)}
        ${h.followRate !== null ? ` · اتبعت ${h.followRate}% من الاقتراحات` : ''}</div></div>
    </div>
    <div class="card" id="hd-${i}" style="display:none;margin:-4px 0 10px">
      <h3>انقترح عليك</h3>
      ${h.suggested.map((s) => `<div class="row small">${item(s, { wr: false, name: false })} <b>${esc(s.name)}</b> بالدقيقة ${Math.floor(s.t / 60)} · ${s.boughtAt !== null ? `<span class="good">اشتريته بالدقيقة ${Math.floor(s.boughtAt / 60)}</span>` : '<span class="bad">ما اشتريته</span>'}<span class="muted"> · ${esc(s.reason)}</span></div>`).join('')}
      <h3>اللي اشتريته</h3><div class="items">${h.bought.map((b) => item(b, { wr: false })).join('')}</div>
      ${h.tips.length ? `<h3>نصايح</h3><ul class="small">${h.tips.map((t) => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
    </div>`).join('');
  el.querySelectorAll('.hist').forEach((d) => { d.onclick = () => { const x = $('#hd-' + d.dataset.i); x.style.display = x.style.display === 'none' ? 'block' : 'none'; }; });
}

function renderStats() {
  const el = $('#tab-stats');
  const c = state.crawler || {};
  const st = state.stats || {};
  const states = { running: 'يجمع مباريات', personal: 'يقرأ مبارياتك', stopped: 'متوقف', 'no-key': 'يحتاج مفتاح Riot API', 'bad-key': 'المفتاح منتهي أو غير صالح' };
  el.innerHTML = `
  <div class="grid">
    <div class="card">
      <h2>جمع الإحصائيات</h2>
      <div>الحالة: <b>${esc(states[c.state] || c.state || '-')}</b></div>
      <div>مباريات الباتش الحالي (${esc(st.patch || '')}): <span class="big-num">${st.matches || 0}</span></div>
      <div class="small muted">أبطال فيهم بيانات: ${st.champions || 0} · مبارياتك المحفوظة: ${st.personalGames || 0} · جُمع في هذي الجلسة: ${c.processed || 0}</div>
      ${c.keyError ? `<div class="bad small">${esc(c.keyError)}</div>` : ''}
      ${c.lastError && !c.keyError ? `<div class="muted small">آخر خطأ: ${esc(c.lastError)}</div>` : ''}
      <p class="small muted">البرنامج يجمع مباريات الرانك من لاعبي Challenger و Grandmaster و Master في المناطق المختارة، ويحسب لكل بطل ومركز أفضل البناء والرونات وترتيب المهارات ونسب الفوز. كل ما شغلته أكثر، صارت النتائج أدق. البيانات تتحدث مع كل باتش جديد تلقائيًا.</p>
      ${!state.hasKey ? '<button class="btn" id="goSettings">أضف مفتاح Riot المجاني</button>' : ''}
    </div>
    <div class="card">
      <h2>بيانات اللعبة</h2>
      <div>الباتش: <b>${esc(state.patch || '-')}</b></div>
      <p class="small muted">البرنامج يتحقق من باتش جديد كل 30 دقيقة ويحدث الأغراض والأبطال تلقائيًا.</p>
      <button class="btn ghost" id="refreshData">حدّث بيانات اللعبة الحين</button>
      <h3>السجل التقني</h3><pre class="log" id="logs"></pre>
    </div>
  </div>`;
  const gs = $('#goSettings');
  if (gs) gs.onclick = () => setTab('settings', true);
  $('#refreshData').onclick = async () => {
    const r = await lol.refreshData();
    toast(r.ok ? (r.result.changed ? `تحدث للباتش ${r.result.after}` : `بياناتك محدثة (باتش ${r.result.after})`) : r.error);
  };
  lol.logs().then((l) => { const x = $('#logs'); if (x) x.textContent = l.slice(-60).join('\n'); });
}

let settingsDrawn = false;
async function renderSettings(force) {
  const el = $('#tab-settings');
  if (settingsDrawn && !force) return;
  settingsDrawn = true;
  const s = state.settings;
  const plats = Object.entries(state.platforms);
  const version = await lol.version();
  el.innerHTML = `
  <div class="grid">
    <div class="card">
      <h2>مفتاح Riot API (مجاني)</h2>
      <p class="small muted">يستخدم لجمع إحصائيات المباريات. البرنامج يشتغل بدونه بس البِلد يكون تقريبي.<br>
      ١) سجّل دخول بحساب Riot في موقع المطورين ٢) انسخ «Development API Key» ٣) الصقه هنا. المفتاح التجريبي ينتهي كل 24 ساعة؛ تقدر تطلب «Personal API Key» مجاني ما ينتهي.</p>
      <button class="btn ghost" id="openDev">افتح موقع مطوري Riot</button>
      <div style="margin-top:8px"><input type="password" id="apiKey" placeholder="RGAPI-..." value=""></div>
      <div class="small muted">المفتاح الحالي: ${s.apiKey ? esc(s.apiKey) : 'لا يوجد'}</div>
      <label class="opt"><input type="checkbox" id="collectStats" ${s.collectStats ? 'checked' : ''}> اجمع إحصائيات المباريات في الخلفية</label>
      <label class="opt"><input type="checkbox" id="statsAram" ${s.statsAram !== false ? 'checked' : ''}> اجمع إحصائيات ARAM بعد</label>
      <h3>منطقتك</h3>
      <select id="platform">${plats.map(([k, v]) => `<option value="${k}" ${s.platform === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
      <h3>مناطق جمع الإحصائيات</h3>
      <div class="row wrap">${plats.map(([k, v]) => `<label class="opt small"><input type="checkbox" class="plat" value="${k}" ${s.platforms.includes(k) ? 'checked' : ''}>${v}</label>`).join('')}</div>
      <button class="btn" id="saveKey" style="margin-top:8px">احفظ</button>
    </div>
    <div class="card">
      <h2>التلقائي</h2>
      <label class="opt"><input type="checkbox" id="autoRunes" ${s.autoRunes ? 'checked' : ''}> استورد الرونات تلقائيًا لما تثبت البطل</label>
      <label class="opt"><input type="checkbox" id="autoItemSet" ${s.autoItemSet ? 'checked' : ''}> أضف البِلد لمتجر اللعبة تلقائيًا</label>
      <label class="opt"><input type="checkbox" id="autoSpells" ${s.autoSpells ? 'checked' : ''}> حط التعويذات المقترحة تلقائيًا</label>
      <label class="opt"><input type="checkbox" id="autoAccept" ${s.autoAccept ? 'checked' : ''}> اقبل المباراة تلقائيًا</label>
      <h2 style="margin-top:16px">النافذة</h2>
      <label class="opt"><input type="checkbox" id="alwaysOnTop" ${s.alwaysOnTop ? 'checked' : ''}> فوق اللعبة دائمًا (شغّل اللعبة على Borderless)</label>
      <label class="opt"><input type="checkbox" id="clickThrough" ${s.clickThrough ? 'checked' : ''}> النقرات تعدّي للعبة</label>
      <label class="opt">الشفافية <input type="range" id="opacity" min="0.3" max="1" step="0.05" value="${s.opacity}"></label>
      <div class="small muted">اختصارات: Ctrl+Shift+L إظهار/إخفاء · Ctrl+Shift+K الوضع المصغر · Ctrl+Shift+J تمرير النقرات للعبة</div>
      <h3>مجلد اللعبة (اختياري، إذا ما انكشف العميل)</h3>
      <input type="text" id="installPath" placeholder="C:\\Riot Games\\League of Legends" value="${esc(s.installPath)}">
    </div>
    <div class="card">
      <h2>الطبقة فوق اللعبة</h2>
      <p class="small muted">تظهر فوق اللعبة أثناء المباراة: المهارة اللي ترقيها، والتنبيهات، والغرض التالي. النقرات تعدّي للعبة. شغّل اللعبة على وضع Borderless.</p>
      <label class="opt"><input type="checkbox" id="overlay" ${s.overlay ? 'checked' : ''}> شغّل الطبقة فوق اللعبة (Ctrl+Shift+O)</label>
      <label class="opt"><input type="checkbox" id="overlaySkill" ${s.overlaySkill ? 'checked' : ''}> علامة ترقية المهارات</label>
      <label class="opt"><input type="checkbox" id="overlayAlerts" ${s.overlayAlerts ? 'checked' : ''}> التنبيهات</label>
      <label class="opt"><input type="checkbox" id="overlayPanel" ${s.overlayPanel ? 'checked' : ''}> الغرض التالي والأغراض المهمة</label>
      <label class="opt"><input type="checkbox" id="alertSound" ${s.alertSound ? 'checked' : ''}> صوت مع التنبيهات المهمة</label>
      <label class="opt">الحجم <input type="range" id="overlayScale" min="0.6" max="1.6" step="0.05" value="${s.overlayScale || 1}"></label>
      <div class="row wrap"><button class="btn" id="editOverlay">عدّل أماكن العناصر</button><button class="btn ghost" id="testOverlay">جرّب التنبيهات</button></div>
      <h2 style="margin-top:16px">أسلوب اللعب الافتراضي</h2>
      <select id="playstyle">${Object.entries(state.styleNames || {}).map(([k, v]) => `<option value="${k}" ${s.playstyle === k ? 'selected' : ''}>${v}</option>`).join('')}</select>
    </div>
    <div class="card">
      <h2>التحديثات</h2>
      <div class="small">نسخة البرنامج: ${esc(version)}</div>
      <input type="text" id="updateRepo" placeholder="owner/repo على GitHub" value="${esc(s.updateRepo || '')}" style="margin-top:8px">
      <button class="btn ghost" id="checkUpdate" style="margin-top:8px">تحقق من تحديث</button>
      <div id="updateResult" class="small" style="margin-top:8px"></div>
    </div>
  </div>`;
  $('#openDev').onclick = () => lol.openUrl('https://developer.riotgames.com/');
  $('#saveKey').onclick = async () => {
    const patch = {
      collectStats: $('#collectStats').checked,
      statsAram: $('#statsAram').checked,
      platform: $('#platform').value,
      platforms: [...document.querySelectorAll('.plat:checked')].map((x) => x.value),
    };
    const k = $('#apiKey').value.trim();
    if (k) patch.apiKey = k;
    await lol.updateSettings(patch);
    $('#apiKey').value = '';
    toast('انحفظ ✔');
    settingsDrawn = false;
  };
  for (const id of ['overlay', 'overlaySkill', 'overlayAlerts', 'overlayPanel', 'alertSound']) {
    $('#' + id).onchange = (e) => lol.updateSettings({ [id]: e.target.checked });
  }
  $('#overlayScale').onchange = (e) => lol.updateSettings({ overlayScale: Number(e.target.value) });
  $('#editOverlay').onclick = () => { lol.overlayEdit(true); toast('اسحب العناصر فوق اللعبة ثم اضغط «حفظ وإنهاء»'); };
  $('#testOverlay').onclick = () => lol.overlayTest();
  $('#playstyle').onchange = (e) => lol.setStyle(e.target.value);
  for (const id of ['autoRunes', 'autoItemSet', 'autoSpells', 'autoAccept', 'alwaysOnTop', 'clickThrough']) {
    $('#' + id).onchange = (e) => lol.updateSettings({ [id]: e.target.checked });
  }
  $('#opacity').oninput = (e) => lol.updateSettings({ opacity: Number(e.target.value) });
  $('#installPath').onchange = (e) => lol.updateSettings({ installPath: e.target.value.trim() });
  $('#updateRepo').onchange = (e) => lol.updateSettings({ updateRepo: e.target.value.trim() });
  $('#checkUpdate').onclick = async () => {
    const r = await lol.checkUpdate();
    const out = $('#updateResult');
    if (!r.ok) { out.textContent = r.error; return; }
    const u = r.result;
    if (!u.configured) { out.textContent = u.message; return; }
    if (!u.available) { out.innerHTML = `<span class="good">عندك آخر نسخة (${esc(u.current)})</span>`; return; }
    out.innerHTML = `نسخة جديدة ${esc(u.latest)} متوفرة. <button class="btn" id="dl">حمّلها</button>`;
    $('#dl').onclick = () => lol.openUrl(u.url);
  };
}

function render() {
  if (!state) return;
  renderStatus();
  if (currentTab === 'game') renderGame();
  else if (currentTab === 'build') { if (!document.activeElement || document.activeElement.id !== 'champSearch') renderBuild(); }
  else if (currentTab === 'select') renderSelect();
  else if (currentTab === 'stats') renderStats();
  else if (currentTab === 'settings') renderSettings();
}

// Follow the game: champion select → select tab, match → game tab.
let lastPhase = null;
let lastBuildKey = null;
function autoTab() {
  const phase = state.client.phase;
  const inGame = state.game && state.game.active;
  if (phase !== lastPhase || inGame !== autoTab.inGame) {
    if (phase === 'ChampSelect') setTab('select');
    else if (inGame) setTab('game');
    else if (phase === 'EndOfGame' && state.lastGame) setTab('history');
    lastPhase = phase;
    autoTab.inGame = inGame;
    userPickedTab = false;
  }
  const bk = state.build && state.build.key;
  if (bk !== lastBuildKey) { lastBuildKey = bk; if (currentTab === 'build') renderBuild(); }
}

lol.onState((s) => {
  const first = !state;
  state = s;
  if (first || !userPickedTab) autoTab(); else autoTab();
  if (currentTab === 'stats' && document.activeElement && document.activeElement.tagName === 'BUTTON') return;
  render();
});

(async () => {
  state = await lol.getState();
  render();
  const load = async () => { champions = await lol.champions(); if (!champions.length) setTimeout(load, 2000); else if (currentTab === 'build') renderBuild(); };
  load();
})();
