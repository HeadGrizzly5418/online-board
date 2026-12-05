import { store } from './store.js';
import { renderer } from './render.js';
import { initTools } from './tools.js';
import { initUI } from './ui.js';
import { sync } from './sync.js';

const match = location.pathname.match(/^\/b\/([A-Za-z0-9_-]{4,64})\/?$/);
if (!match) {
  location.replace('/');
} else {
  const roomId = match[1];
  try {
    localStorage.setItem('board:lastRoom', roomId);
    const storedRooms = JSON.parse(localStorage.getItem('board:rooms') || '[]');
    const rooms = Array.isArray(storedRooms) ? storedRooms : [];
    localStorage.setItem('board:rooms', JSON.stringify([roomId, ...rooms.filter((id) => id !== roomId)].slice(0, 24)));
  } catch {}

  const canvas = document.getElementById('canvas');
  renderer.attach(canvas);
  initTools(canvas);
  initUI();
  sync.connect(roomId, store.me.name);
  document.title = store.roomName + ' — Доска';
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('/sw.js').catch(() => {});
}
