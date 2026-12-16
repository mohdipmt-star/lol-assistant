'use strict';
const path = require('path');
const { app, BrowserWindow, ipcMain, globalShortcut, shell, screen } = require('electron');
const { Store } = require('./src/core/store');
const { Engine } = require('./src/core/engine');
const updater = require('./src/core/updater');

let win;
let overlay;
let overlayEditing = false;
let engine;

// First run of the Windows build: a desktop shortcut with the app icon, made once.
function desktopShortcut() {
  if (process.platform !== 'win32' || !app.isPackaged) return;
  const fs = require('fs');
  const mark = path.join(app.getPath('userData'), 'shortcut-made');
  if (fs.existsSync(mark)) return;
  try {
    shell.writeShortcutLink(path.join(app.getPath('desktop'), 'LoL Assistant.lnk'), 'create', {
      target: process.execPath, cwd: path.dirname(process.execPath), icon: process.execPath, iconIndex: 0, description: 'LoL Assistant',
    });
  } catch (_) { /* desktop not writable */ }
  try { fs.writeFileSync(mark, new Date().toISOString()); } catch (_) { /* ignore */ }
}

// Transparent full-screen layer over the game: skill hints, alerts, next item.
// Clicks go through it to the game. Needs the game in Borderless/Windowed mode.
function createOverlay() {
  const b = screen.getPrimaryDisplay().bounds;
  overlay = new BrowserWindow({
    x: b.x, y: b.y, width: b.width, height: b.height,
    transparent: true, frame: false, resizable: false, movable: false, focusable: false,
    skipTaskbar: true, hasShadow: false, alwaysOnTop: true, show: false, backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  overlay.setAlwaysOnTop(true, 'screen-saver');
  overlay.setIgnoreMouseEvents(true, { forward: true });
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlay.loadFile(path.join(__dirname, 'src', 'ui', 'overlay.html'));
}

let overlayTestUntil = 0;
function updateOverlay(st) {
  if (!overlay || overlay.isDestroyed()) return;
  if (!st.active && Date.now() < overlayTestUntil) {
    st = { ...st, active: true, test: true, alerts: engine.alerts.recent(10000), skill: { key: 'Q', name: 'Q', pointsLeft: 1, levels: { Q: 0, W: 0, E: 0, R: 0 } }, next: { name: engine.dd.items[3026] ? engine.dd.items[3026].name : 'Guardian Angel', why: '', purchase: { complete: true } }, gold: 3200 };
  }
  overlay.webContents.send('overlay', { ...st, editing: overlayEditing });
  const show = engine.settings.overlay && (st.active || overlayEditing);
  if (show && !overlay.isVisible()) overlay.showInactive();
  if (!show && overlay.isVisible()) overlay.hide();
}

function setOverlayEditing(on) {
  overlayEditing = !!on;
  if (!overlay) return;
  overlay.setIgnoreMouseEvents(!overlayEditing, { forward: true });
  overlay.setFocusable(overlayEditing);
  if (overlayEditing) { overlay.showInactive(); overlay.focus(); }
  updateOverlay(engine.overlayState());
}

function createWindow() {
  const s = engine.settings;
  win = new BrowserWindow({
    width: s.compact ? 380 : 1320,
    height: s.compact ? 560 : 820,
    minWidth: 340,
    minHeight: 420,
    title: 'LoL Assistant',
    icon: path.join(__dirname, 'src', 'ui', 'icon.png'),
    backgroundColor: '#0b0d12',
    alwaysOnTop: !!s.alwaysOnTop,
    autoHideMenuBar: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  if (s.alwaysOnTop) win.setAlwaysOnTop(true, 'screen-saver');
  win.setOpacity(Math.max(0.3, Math.min(1, s.opacity || 1)));
  win.loadFile(path.join(__dirname, 'src', 'ui', 'index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { shell.openExternal(url); return { action: 'deny' }; });
}

function send(channel, data) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, data);
}

function applyWindowSettings() {
  const s = engine.settings;
  if (!win) return;
  win.setAlwaysOnTop(!!s.alwaysOnTop, 'screen-saver');
  win.setOpacity(Math.max(0.3, Math.min(1, s.opacity || 1)));
  win.setIgnoreMouseEvents(!!s.clickThrough, { forward: true });
}

app.whenReady().then(() => {
  engine = new Engine(new Store(path.join(app.getPath('userData'), 'data')));
  engine.on('state', (st) => send('state', st));
  engine.on('overlay', (st) => updateOverlay(st));
  createWindow();
  createOverlay();
  engine.start();
  desktopShortcut();

  // Hotkeys: show/hide, compact mode, click-through (so the game gets your clicks).
  globalShortcut.register('Control+Shift+L', () => { if (win.isVisible()) win.hide(); else win.showInactive(); });
  globalShortcut.register('Control+Shift+K', () => {
    engine.updateSettings({ compact: !engine.settings.compact });
    const c = engine.settings.compact;
    win.setSize(c ? 380 : 1100, c ? 560 : 760);
  });
  globalShortcut.register('Control+Shift+J', () => {
    engine.updateSettings({ clickThrough: !engine.settings.clickThrough });
    applyWindowSettings();
  });

  globalShortcut.register('Control+Shift+O', () => { engine.updateSettings({ overlay: !engine.settings.overlay }); updateOverlay(engine.overlayState()); });

  ipcMain.handle('getState', () => engine.publicState());
  ipcMain.handle('setStyle', (_e, style) => wrap(() => engine.setStyle(style)));
  ipcMain.handle('alerts', () => engine.alerts.all());
  ipcMain.handle('overlayEdit', (_e, on) => { setOverlayEditing(on); return overlayEditing; });
  ipcMain.handle('saveOverlayPos', (_e, pos) => {
    const clean = {};
    for (const k of ['skill', 'alerts', 'panel']) {
      if (pos && pos[k]) clean[k] = { x: Math.max(0, Math.min(98, Number(pos[k].x) || 0)), y: Math.max(0, Math.min(98, Number(pos[k].y) || 0)) };
    }
    engine.updateSettings({ overlayPos: { ...engine.settings.overlayPos, ...clean } });
    return true;
  });
  ipcMain.handle('overlayTest', () => {
    // Show sample hints for 10 seconds, to check positions without a game.
    overlayTestUntil = Date.now() + 10000;
    const en = engine.settings.lang === 'en';
    engine.alerts.push(`test:${Date.now()}`, 'critical', en ? 'Very important: Guardian Angel' : 'مهم جدًا: الملاك الحارس', en ? 'vs Zed and Caitlyn (test alert)' : 'ضد زيد و كايتلين (تنبيه تجريبي)', null);
    updateOverlay(engine.overlayState());
    return true;
  });
  ipcMain.handle('champions', () => (engine.dd.ready ? engine.championList() : []));
  ipcMain.handle('lookup', (_e, key, role) => engine.lookup(key, role));
  ipcMain.handle('importRunes', () => wrap(() => engine.importRunes()));
  ipcMain.handle('importItemSet', () => wrap(() => engine.importItemSet()));
  ipcMain.handle('setSpells', () => wrap(() => engine.setSpells()));
  ipcMain.handle('refreshData', () => wrap(() => engine.refreshData()));
  ipcMain.handle('history', () => engine.history);
  ipcMain.handle('logs', () => engine.logs);
  ipcMain.handle('updateSettings', (_e, patch) => {
    const s = engine.updateSettings(sanitize(patch));
    applyWindowSettings();
    if (patch.compact !== undefined) win.setSize(s.compact ? 380 : 1100, s.compact ? 560 : 760);
    updateOverlay(engine.overlayState());
    return engine.publicState().settings;
  });
  ipcMain.handle('checkUpdate', () => wrap(() => updater.check(app.getVersion(), engine.settings.updateRepo)));
  ipcMain.handle('openUrl', (_e, url) => { if (/^https:\/\//.test(url)) shell.openExternal(url); });
  ipcMain.handle('version', () => app.getVersion());
});

function sanitize(p) {
  const allowed = ['apiKey', 'platform', 'platforms', 'collectStats', 'statsAram', 'lang', 'autoAccept', 'autoRunes', 'autoItemSet', 'autoSpells', 'installPath', 'alwaysOnTop', 'opacity', 'compact', 'clickThrough', 'updateRepo',
    'overlay', 'overlaySkill', 'overlayAlerts', 'overlayPanel', 'alertSound', 'overlayScale'];
  const out = {};
  for (const k of allowed) if (p && p[k] !== undefined) out[k] = p[k];
  if (typeof out.apiKey === 'string') out.apiKey = out.apiKey.trim();
  return out;
}

async function wrap(fn) {
  try { return { ok: true, result: await fn() }; } catch (e) { return { ok: false, error: e.message }; }
}

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (engine && engine.db) engine.db.save(true);
});
app.on('window-all-closed', () => app.quit());
