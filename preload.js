'use strict';
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('lol', {
  onState: (fn) => ipcRenderer.on('state', (_e, s) => fn(s)),
  getState: () => ipcRenderer.invoke('getState'),
  champions: () => ipcRenderer.invoke('champions'),
  lookup: (key, role) => ipcRenderer.invoke('lookup', key, role),
  importRunes: () => ipcRenderer.invoke('importRunes'),
  importItemSet: () => ipcRenderer.invoke('importItemSet'),
  setSpells: () => ipcRenderer.invoke('setSpells'),
  refreshData: () => ipcRenderer.invoke('refreshData'),
  history: () => ipcRenderer.invoke('history'),
  logs: () => ipcRenderer.invoke('logs'),
  updateSettings: (p) => ipcRenderer.invoke('updateSettings', p),
  checkUpdate: () => ipcRenderer.invoke('checkUpdate'),
  openUrl: (u) => ipcRenderer.invoke('openUrl', u),
  version: () => ipcRenderer.invoke('version'),
  setStyle: (st) => ipcRenderer.invoke('setStyle', st),
  alerts: () => ipcRenderer.invoke('alerts'),
  onOverlay: (fn) => ipcRenderer.on('overlay', (_e, s) => fn(s)),
  overlayEdit: (on) => ipcRenderer.invoke('overlayEdit', on),
  saveOverlayPos: (p) => ipcRenderer.invoke('saveOverlayPos', p),
  overlayTest: () => ipcRenderer.invoke('overlayTest'),
});
