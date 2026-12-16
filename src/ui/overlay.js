'use strict';
/* global lol */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const boxes = { skill: document.getElementById('skill'), alerts: document.getElementById('alerts'), panel: document.getElementById('panel') };
const labels = { skill: 'تلميح المهارات (حطه فوق أزرار Q W E R)', alerts: 'التنبيهات', panel: 'الغرض التالي' };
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
    el.dataset.label = labels[k];
  }
}

function render() {
  if (!st) return;
  document.body.classList.toggle('editing', !!st.editing);
  place();
  const show = st.active || st.editing;
  // Skill hint
  const sk = st.skill;
  if (show && st.settings.overlaySkill && (sk || st.editing)) {
    const lv = (sk && sk.levels) || {};
    boxes.skill.innerHTML = `<div class="skills">${['Q', 'W', 'E', 'R'].map((k) => `<div class="key ${sk && sk.key === k ? 'go' : ''}">${k}<small>${lv[k] ?? ''}</small></div>`).join('')}</div>
      ${sk ? `<div class="skillLabel">رقّ ${esc(sk.key)}${sk.pointsLeft > 1 ? ` · ${sk.pointsLeft} نقاط` : ''}</div>${sk.name && sk.name !== sk.key ? `<div class="skillLabel" dir="auto" style="font-weight:400;font-size:12px;margin-top:0">${esc(sk.name)}</div>` : ''}` : ''}`;
    if (sk && sk.pointsLeft > lastSkillPoints) beep(880, 120);
  } else boxes.skill.innerHTML = '';
  lastSkillPoints = sk ? sk.pointsLeft : 0;

  // Alerts
  if (show && st.settings.overlayAlerts) {
    const list = st.alerts || [];
    boxes.alerts.innerHTML = list.map((a) => `<div class="alert ${a.level}">${a.image ? `<img src="${esc(a.image)}" alt="">` : ''}<div><div class="t">${esc(a.text)}</div>${a.sub ? `<div class="s">${esc(a.sub)}</div>` : ''}</div></div>`).join('')
      || (st.editing ? '<div class="alert"><div class="t">مكان التنبيهات</div></div>' : '');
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
      ${n ? `<h4>الغرض التالي · ذهبك ${st.gold}</h4><div class="row">${n.image ? `<img src="${esc(n.image)}" alt="">` : ''}<div><b>${esc(n.name)}</b><div class="muted">${n.purchase && n.purchase.complete ? 'تقدر تشتريه الحين ✔' : n.purchase && n.purchase.buyNow ? 'اشترِ الحين: ' + esc(n.purchase.buyNow.name) : ''}</div></div></div>` : '<h4>الغرض التالي</h4>'}
      ${st.critical.length ? `<h4>مهم ضد الأعداء</h4>${st.critical.map((c) => `<div class="row"><img src="${esc(c.image)}" alt=""><div><span class="${c.critical ? 'crit' : ''}">${c.critical ? 'مهم جدًا: ' : ''}${esc(c.name)}</span><div class="muted">ضد ${esc(c.against.join('، '))}</div></div></div>`).join('')}` : ''}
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
document.getElementById('done').onclick = async () => {
  await lol.saveOverlayPos(st.settings.overlayPos);
  await lol.overlayEdit(false);
};

lol.onOverlay((s) => {
  if (st && st.editing && s.editing) s.settings.overlayPos = st.settings.overlayPos; // keep unsaved drags
  st = s;
  if (!s.active) seen = new Set([...seen].filter((k) => k.startsWith('test:')));
  render();
});
