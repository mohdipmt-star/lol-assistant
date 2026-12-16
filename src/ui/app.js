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
const ROLES = { TOP: 'توب', JUNGLE: 'جنقل', MIDDLE: 'ميد', BOTTOM: 'بوت', UTILITY: 'سبورت' };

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
    state.patch ? `<span class="pill">باتش ${esc(state.patch)}</span>` : '',
    c.summoner ? `<span class="pill">${esc(c.summoner.name)}${c.summoner.tag ? '#' + esc(c.summoner.tag) : ''}</span>` : '',
  ];
  $('#status').innerHTML = parts.join('');
  document.body.classList.toggle('compact', !!state.settings.compact);
}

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
  const n = g.next;
  const p = n && n.purchase;
  let nextHtml = '<div class="muted">بناؤك مكتمل 👌</div>';
  if (n) {
    let buy = '';
    if (p && p.complete) buy = `<div class="good">معك ذهب كافي: اشترِه الحين (${p.cost})</div>`;
    else if (p && p.buyNow) buy = `<div class="row">اشترِ الحين: ${item(p.buyNow, { wr: false })} <span class="small muted">باقي ${p.remaining} ذهب للغرض الكامل</span></div>`;
    else if (p) buy = `<div class="muted small">تحتاج ${p.remaining} ذهب إضافي</div>`;
    nextHtml = `<div class="row">${item(n, { wr: false })}<div><div class="title"><b>${esc(n.name)}</b></div><div class="small muted">${esc(n.why || '')}</div></div></div>${buy}`;
  }
  const counters = g.counters.length ? g.counters.map((c) => counterCard(c)).join('') : '<div class="muted">ما فيه تهديد يحتاج غرض مضاد حاليًا، كمل البناء المقترح.</div>';
  const sk = g.skill;
  const skillHtml = sk ? `<div class="card next"><h2>رقّ المهارة الحين</h2><div class="row"><span class="skill big-skill">${esc(sk.key)}</span><div><b>${esc(sk.name)}</b><div class="small muted">${sk.pointsLeft > 1 ? `عندك ${sk.pointsLeft} نقاط` : 'عندك نقطة مهارة'}${sk.generic ? ' · ترتيب عام' : ''}</div></div></div></div>` : '';
  const alertsHtml = (g.alerts && g.alerts.length) ? `<div class="card"><h2>تنبيهات</h2>${g.alerts.map((a) => `<div class="alert-row ${a.level}">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<div><b>${esc(a.text)}</b><div class="small muted">${esc(a.sub)}</div></div></div>`).join('')}</div>` : '';
  const boots = g.boots ? `<div class="counter"><img src="${esc(g.boots.image)}" alt=""><div><div class="title">${esc(g.boots.name)} <span class="badge">حذاء</span></div><ul><li>${esc(g.boots.reason)}</li></ul></div></div>` : '';
  const md = g.mostDangerous;
  el.innerHTML = `
  ${skillHtml || alertsHtml ? `<div class="grid" style="margin-bottom:12px">${skillHtml}${alertsHtml}</div>` : ''}
  <div class="grid">
    <div class="card next">
      <h2>اشترِ بعدها</h2>
      <div class="row" style="justify-content:space-between"><span class="muted">ذهبك</span><span class="big-num">${g.gold}</span></div>
      ${nextHtml}
    </div>
    <div class="card ${md && md.threat > 60 ? 'danger' : ''}">
      <h2>أخطر عدو</h2>
      ${md ? `<div class="row"><img class="champ big" src="${esc(md.champion.image)}" alt=""><div><b>${esc(md.champion.name)}</b> <span class="small muted">${esc(md.archetype)}</span><div class="kda">${md.kills}/${md.deaths}/${md.assists} · خطورة ${md.threat}%</div></div></div>` : ''}
      <h3>نوع ضرر الأعداء</h3>
      <div class="bar"><div class="p" style="width:${g.damageSplit.physical}%"></div><div class="m" style="width:${g.damageSplit.magic}%"></div></div>
      <div class="legend"><span>فيزيائي ${g.damageSplit.physical}%</span><span>سحري ${g.damageSplit.magic}%</span></div>
    </div>
  </div>
  <div class="grid" style="margin-top:12px">
    <div class="card">
      <h2>الأغراض المضادة</h2>
      ${boots}${counters}
    </div>
    <div class="card hide-compact">
      <h2>التهديدات</h2>
      ${g.threats.map((t) => `<div class="threat"><span style="min-width:150px">${esc(t.label)}</span><div class="meter"><span style="width:${t.level}%"></span></div><span class="small muted">${esc(t.champions.join('، '))}</span></div>`).join('') || '<div class="muted">لا شيء خطير</div>'}
      <h3>الأعداء</h3>
      ${g.enemies.map((e) => `<div class="enemy"><img class="champ" src="${esc(e.champion.image)}" alt=""><div style="min-width:90px"><b class="small">${esc(e.champion.name)}</b><div class="kda">${e.kills}/${e.deaths}/${e.assists}</div></div><div class="items">${e.items.filter((i) => i.kind !== 'trinket').map((i) => item(i, { name: false, wr: false })).join('')}</div></div>`).join('')}
    </div>
  </div>
  <div class="muted small" style="margin-top:10px">⏱ ${mmss(g.time)} · المعلومات من واجهة Riot الرسمية للمباراة (نفس اللي في لوحة النتائج).</div>`;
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

function renderBuildCard(b) {
  if (!b) return '';
  const conf = { high: 'ثقة عالية', medium: 'ثقة متوسطة', low: 'عينة صغيرة', rules: 'تقريبي (بدون إحصائيات)' }[b.confidence];
  const runes = b.runes ? `
    <div class="runes"><span class="key">${b.runes.perks[0] ? `<img src="${esc(b.runes.perks[0].icon)}" title="${esc(b.runes.perks[0].name)}" alt="">` : ''}</span>
      ${b.runes.perks.slice(1).map((r) => `<img src="${esc(r.icon)}" title="${esc(r.name)}" alt="">`).join('')}
    </div>
    <div class="small muted">${esc(b.runes.primary && b.runes.primary.name)} + ${esc(b.runes.sub && b.runes.sub.name)}: ${b.runes.perks.map((r) => esc(r.name)).join('، ')}</div>
    <div class="small muted">الإحصاءات: ${b.runes.shards.map((s) => esc(s.name)).join('، ')}${b.runes.winRate ? ` · فوز ${pct(b.runes.winRate)}` : ''}${b.runes.source === 'riot' ? ' · من توصيات Riot' : ''}</div>` : '';
  const skills = b.skillOrder ? `<h3>ترتيب المهارات</h3><div>${b.skillOrder.max.split('>').map((s) => `<span class="skill">${s}</span>`).join('<span class="muted">›</span> ')}
     ${b.skillOrder.first ? `<span class="small muted"> · أول 3: ${b.skillOrder.first.join(' ')}</span>` : ''}
     ${b.skillOrder.generic ? '<div class="small muted">ترتيب عام: يصير دقيق للبطل لما تتجمع إحصائيات (يحتاج مفتاح Riot)</div>' : ''}</div>` : '';
  const styles = state.styleNames || {};
  const switcher = `<div class="styles">${Object.entries(styles).map(([k, v]) => `<button class="style ${k} ${b.style === k ? 'on' : ''}" data-style="${k}">${{ aggressive: '⚔', balanced: '⚖', defensive: '🛡' }[k]} ${esc(v)}</button>`).join('')}</div>`;
  return `
  <div class="card">
    ${switcher}
    <div class="row wrap"><img class="champ big" src="${esc(b.champion.image)}" alt="">
      <div><h2 style="margin:0">${esc(b.champion.name)} ${b.roleName ? `<span class="small muted">${esc(b.roleName)}</span>` : ''}</h2>
      <div class="small muted">${esc(b.archetypeLabel)} · ${esc(conf)}${b.stats ? ` · ${b.stats.games} مباراة · فوز ${pct(b.stats.winRate)}` : ''}</div></div>
    </div>
    <h3>البداية</h3><div class="items">${b.starter.items.map((i) => item(i)).join('')}</div>
    <h3>البناء الأساسي بالترتيب ${b.coreBuild ? `<span class="small">(فوز ${pct(b.coreBuild.winRate)} في ${b.coreBuild.games} مباراة)</span>` : ''}</h3>
    <div class="items">${b.boots ? item(b.boots) + '<span class="arrow">+</span>' : ''}${b.core.map((i) => item(i)).join('<span class="arrow">←</span>')}</div>
    <h3>أغراض حسب الحاجة</h3><div class="items">${b.situational.map((i) => item(i)).join('')}</div>
    <h3>الرونات</h3>${runes}
    ${skills}
    <h3>التعويذات</h3><div class="items">${b.spells.list.map((s) => item(s, { wr: false })).join('')}</div>
    ${b.personal ? `<h3>أنت على ${esc(b.champion.name)}</h3><div class="small">${b.personal.games} مباراة · فوز ${pct(b.personal.winRate)}</div><div class="items">${b.personal.core.map((i) => item(i)).join('')}</div>` : ''}
    <h3>المصادر</h3><ul class="small muted">${b.sources.map((s) => `<li>${esc(s)}</li>`).join('')}</ul>
    <div class="row wrap" style="margin-top:10px">
      <button class="btn" data-act="importRunes" ${state.client.connected ? '' : 'disabled'}>استورد الرونات</button>
      <button class="btn ghost" data-act="importItemSet" ${state.client.connected ? '' : 'disabled'}>أضف البِلد للمتجر</button>
      <button class="btn ghost" data-act="setSpells" ${state.client.phase === 'ChampSelect' ? '' : 'disabled'}>حط التعويذات</button>
    </div>
  </div>`;
}

function bindActions(root) {
  root.querySelectorAll('[data-style]').forEach((b) => {
    b.onclick = async () => {
      // Switch instantly from the builds already computed, then tell the program.
      if (state.styles && state.styles[b.dataset.style]) { state.build = state.styles[b.dataset.style]; state.settings.playstyle = b.dataset.style; render(); }
      const r = await lol.setStyle(b.dataset.style);
      if (!r.ok) toast(r.error);
      else if (state.client.phase === 'ChampSelect') toast('انحطت رونات وبِلد الأسلوب الجديد ✔');
    };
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
      <h2>مركزك: ${esc(cs.roleName)}</h2>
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
      ${cs.counters && cs.counters.length ? `<h3>جهّز نفسك لهذي الأغراض</h3>${cs.counters.map(counterCard).join('')}` : ''}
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
