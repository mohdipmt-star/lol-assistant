'use strict';
/* global lol */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const boxes = { skill: document.getElementById('skill'), alerts: document.getElementById('alerts'), panel: document.getElementById('panel') };
const L = (ar, en) => (st && st.lang === 'en' ? en : ar);
const labels = () => ({ skill: L('تلميح المهارات (حطه فوق أزرار Q W E R)', 'Skill hint (put it over your Q W E R)'), alerts: L('التنبيهات', 'Alerts'), panel: L('الغرض التالي', 'Next item') });
let st = null;
let seen = new Set();
let lastSkillPoints = 0;
let audio = null;

function beep(freq, ms) {
  if (!st || !st.settings.alertSound) return;
  try {
    audio = audio || new AudioContext();
    const o = audio.createOscillator();
    const g = audio.createGain();
    o.frequency.value = freq;
    g.gain.value = 0.06;
    o.connect(g).connect(audio.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + ms / 1000);
    o.stop(audio.currentTime + ms / 1000);
  } catch (_) { /* no sound device */ }
}

function place() {
  const pos = st.settings.overlayPos;
  const scale = st.settings.overlayScale || 1;
  for (const [k, el] of Object.entries(boxes)) {
    const p = pos[k];
    el.style.left = p.x + '%';
    el.style.top = p.y + '%';
    el.style.transform = `scale(${scale})`;
    el.style.transformOrigin = 'top left';
    el.dataset.label = labels()[k];
  }
}

function render() {
  if (!st) return;
  document.documentElement.lang = st.lang || 'ar';
  document.documentElement.dir = st.lang === 'en' ? 'ltr' : 'rtl';
  const bar = document.getElementById('editbar');
  if (bar && bar.dataset.lang !== (st.lang || 'ar')) bar.dataset.lang = st.lang || 'ar', bar.innerHTML = `<b>${L('تعديل أماكن العناصر', 'Move the boxes')}</b> ${L('اسحب كل مربع لمكانه فوق اللعبة', 'Drag each box to its place over the game')} <button id="done">${L('حفظ وإنهاء', 'Save')}</button>`;
  document.body.classList.toggle('editing', !!st.editing);
  place();
  const show = st.active || st.editing;
  // Skill hint
  const sk = st.skill;
  if (show && st.settings.overlaySkill && (sk || st.editing)) {
    const lv = (sk && sk.levels) || {};
    boxes.skill.innerHTML = `<div class="skills">${['Q', 'W', 'E', 'R'].map((k) => `<div class="key ${sk && sk.key === k ? 'go' : ''}">${k}<small>${lv[k] ?? ''}</small></div>`).join('')}</div>
      ${sk ? `<div class="skillLabel">${L('رقّ', 'Level')} ${esc(sk.key)}${sk.pointsLeft > 1 ? ` · ${sk.pointsLeft} ${L('نقاط', 'points')}` : ''}</div>${sk.name && sk.name !== sk.key ? `<div class="skillLabel" dir="auto" style="font-weight:400;font-size:12px;margin-top:0">${esc(sk.name)}</div>` : ''}` : ''}`;
    if (sk && sk.pointsLeft > lastSkillPoints) beep(880, 120);
  } else boxes.skill.innerHTML = '';
  lastSkillPoints = sk ? sk.pointsLeft : 0;

  // Alerts
  if (show && st.settings.overlayAlerts) {
    const list = st.alerts || [];
    boxes.alerts.innerHTML = list.map((a) => `<div class="alert ${a.level}">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<div><div class="t">${esc(a.text)}</div>${a.sub ? `<div class="s">${esc(a.sub)}</div>` : ''}</div></div>`).join('')
      || (st.editing ? `<div class="alert"><div class="t">${L('مكان التنبيهات', 'Alerts go here')}</div></div>` : '');
    for (const a of list) {
      if (seen.has(a.key)) continue;
      seen.add(a.key);
      if (a.level === 'critical') { beep(660, 140); setTimeout(() => beep(990, 180), 170); } else if (a.level === 'warn') beep(520, 160);
    }
  } else boxes.alerts.innerHTML = '';

  // Panel
  if (show && st.settings.overlayPanel && (st.next || st.critical.length || st.editing)) {
    const n = st.next;
    boxes.panel.innerHTML = `<div class="panel">
      ${n ? `<h4>${L('الغرض التالي · ذهبك', 'Next item · gold')} ${st.gold}</h4><div class="row">${n.image ? `<img src="${esc(n.image)}" alt="">` : ''}<div><b>${esc(n.name)}</b><div class="muted">${n.purchase && n.purchase.complete ? L('تقدر تشتريه الحين ✔', 'You can buy it now ✔') : n.purchase && n.purchase.buyNow ? L('اشترِ الحين: ', 'Buy now: ') + esc(n.purchase.buyNow.name) : ''}</div></div></div>` : `<h4>${L('الغرض التالي', 'Next item')}</h4>`}
      ${st.critical.length ? `<h4>${L('مهم ضد الأعداء', 'Key items vs enemies')}</h4>${st.critical.map((c) => `<div class="row"><img src="${esc(c.image)}" alt=""><div><span class="${c.critical ? 'crit' : ''}">${c.critical ? L('مهم جدًا: ', 'Very important: ') : ''}${esc(c.name)}</span><div class="muted">${L('ضد', 'vs')} ${esc(c.against.join(st.lang === 'en' ? ', ' : '، '))}</div></div></div>`).join('')}` : ''}
    </div>`;
  } else boxes.panel.innerHTML = '';
}

// Drag the boxes in edit mode.
let drag = null;
document.addEventListener('mousedown', (e) => {
  if (!st || !st.editing) return;
  const box = e.target.closest('.box');
  if (!box) return;
  const r = box.getBoundingClientRect();
  drag = { box, dx: e.clientX - r.left, dy: e.clientY - r.top };
});
document.addEventListener('mousemove', (e) => {
  if (!drag) return;
  drag.box.style.left = ((e.clientX - drag.dx) / window.innerWidth) * 100 + '%';
  drag.box.style.top = ((e.clientY - drag.dy) / window.innerHeight) * 100 + '%';
});
document.addEventListener('mouseup', () => {
  if (!drag) return;
  const k = drag.box.dataset.k;
  st.settings.overlayPos[k] = { x: parseFloat(drag.box.style.left), y: parseFloat(drag.box.style.top) };
  drag = null;
});
document.getElementById('editbar').addEventListener('click', async (e) => {
  if (!e.target.closest('#done')) return;
  await lol.saveOverlayPos(st.settings.overlayPos);
  await lol.overlayEdit(false);
});

lol.onOverlay((s) => {
  if (st && st.editing && s.editing) s.settings.overlayPos = st.settings.overlayPos; // keep unsaved drags
  st = s;
  if (!s.active) seen = new Set([...seen].filter((k) => k.startsWith('test:')));
  render();
});
