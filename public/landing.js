const ROOM_LIST_KEY = 'board:rooms';
const LAST_ROOM_KEY = 'board:lastRoom';
const toastEl = document.getElementById('toast');
let toastTimer = 0;
let boards = [];
let creating = false;
let toastHideTimer = 0;

function showToast(message) {
  toastEl.textContent = message;
  toastEl.hidden = false;
  toastEl.classList.add('visible');
  clearTimeout(toastTimer);
  clearTimeout(toastHideTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('visible');
    toastHideTimer = setTimeout(() => { toastEl.hidden = true; }, 180);
  }, 2200);
}

function localRoomIds() {
  let ids = [];
  try {
    ids = JSON.parse(localStorage.getItem(ROOM_LIST_KEY) || '[]');
  } catch {}
  if (!Array.isArray(ids)) ids = [];
  try {
    const last = localStorage.getItem(LAST_ROOM_KEY);
    if (last && !ids.includes(last)) ids.unshift(last);
  } catch {}
  return [...new Set(ids.filter((id) => typeof id === 'string' && /^[A-Za-z0-9_-]{4,64}$/.test(id)))].slice(0, 24);
}

function rememberRoom(id) {
  const ids = localRoomIds().filter((room) => room !== id);
  ids.unshift(id);
  try {
    localStorage.setItem(ROOM_LIST_KEY, JSON.stringify(ids.slice(0, 24)));
    localStorage.setItem(LAST_ROOM_KEY, id);
  } catch {}
}

async function createBoard(trigger) {
  if (creating) return;
  creating = true;
  const buttons = ['createBtn', 'createSecondary', 'emptyCreate'].map(id => document.getElementById(id));
  buttons.forEach(button => { button.disabled = true; });
  if (trigger) trigger.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/boards', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Новая доска', elements: [] }),
      signal: AbortSignal.timeout(15000)
    });
    if (!response.ok) throw new Error('create failed');
    const { id } = await response.json();
    rememberRoom(id);
    location.href = '/b/' + id;
  } catch {
    creating = false;
    buttons.forEach(button => { button.disabled = false; });
    if (trigger) trigger.removeAttribute('aria-busy');
    showToast('Не удалось создать доску. Проверьте, что сервер запущен.');
  }
}

function openBoard(id) {
  rememberRoom(id);
  location.href = '/b/' + id;
}

document.getElementById('createBtn').addEventListener('click', (e) => createBoard(e.currentTarget));
document.getElementById('createSecondary').addEventListener('click', (e) => createBoard(e.currentTarget));
document.getElementById('emptyCreate').addEventListener('click', (e) => createBoard(e.currentTarget));

document.getElementById('joinForm').addEventListener('submit', (e) => {
  e.preventDefault();
  const value = document.getElementById('joinInput').value.trim();
  if (!value) return;
  let id = /^[A-Za-z0-9_-]{4,64}$/.test(value) ? value : null;
  if (!id) {
    try {
      const url = new URL(value, location.origin);
      id = url.pathname.match(/^\/b\/([A-Za-z0-9_-]{4,64})\/?$/)?.[1] || null;
    } catch {}
  }
  if (!id) {
    showToast('Вставьте ссылку на доску или её код.');
    return;
  }
  openBoard(id);
});

function formatDate(ts) {
  if (!ts) return 'Недавно';
  try {
    return new Date(ts).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  } catch {
    return 'Недавно';
  }
}

function pluralElements(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  const word = mod10 === 1 && mod100 !== 11 ? 'элемент' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'элемента' : 'элементов';
  return `${n} ${word}`;
}

function makeBoardCard(board) {
  const card = document.createElement('article');
  card.className = 'board-card';
  const link = document.createElement('a');
  link.className = 'board-card-link';
  link.href = '/b/' + board.id;
  link.addEventListener('click', (e) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    openBoard(board.id);
  });

  const head = document.createElement('div');
  head.className = 'board-card-head';
  const icon = document.createElement('span');
  icon.className = 'board-card-icon';
  icon.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5.5 12 2l8 3.5v13L12 22l-8-3.5z"/><path d="M4 5.5 12 9l8-3.5M12 9v13M8 3.8l8 3.5"/></svg>';
  const date = document.createElement('time');
  date.className = 'board-card-date';
  date.textContent = formatDate(board.updatedAt);
  if (board.updatedAt) date.dateTime = new Date(board.updatedAt).toISOString();
  head.append(icon, date);

  const title = document.createElement('h3');
  title.className = 'board-card-title';
  title.textContent = board.name || 'Новая доска';

  const foot = document.createElement('div');
  foot.className = 'board-card-foot';
  const count = document.createElement('span');
  count.textContent = pluralElements(board.elements || 0);
  const code = document.createElement('span');
  code.className = 'board-card-code';
  code.textContent = board.id;
  const arrow = document.createElement('span');
  arrow.className = 'board-card-arrow';
  arrow.textContent = '↗';
  foot.append(count, code, arrow);

  link.append(head, title, foot);
  card.appendChild(link);
  return card;
}

function renderBoards() {
  const grid = document.getElementById('recentGrid');
  const empty = document.getElementById('emptyState');
  const noResults = document.getElementById('noSearchResults');
  const query = document.getElementById('boardSearch').value.trim().toLowerCase();
  const visible = boards.filter((board) => (board.name || '').toLowerCase().includes(query));
  grid.innerHTML = '';
  for (const board of visible) grid.appendChild(makeBoardCard(board));
  const isEmpty = boards.length === 0;
  empty.hidden = !isEmpty;
  noResults.hidden = isEmpty || visible.length > 0;
  grid.hidden = isEmpty || visible.length === 0;
  const n = boards.length;
  const word = n % 10 === 1 && n % 100 !== 11 ? 'доска' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'доски' : 'досок';
  document.getElementById('boardCount').textContent = n ? `${n} ${word}` : '';
  document.getElementById('emptyTitle').textContent = query ? 'Ничего не найдено' : 'Пока здесь пусто';
  document.getElementById('emptyText').textContent = query
    ? 'Попробуйте изменить запрос.'
    : 'Создайте доску — она сохранится здесь и будет готова к следующему занятию.';
  document.getElementById('emptyCreate').hidden = !!query;
}

async function loadMyBoards() {
  const ids = localRoomIds();
  const grid = document.getElementById('recentGrid');
  const loading = document.getElementById('boardsLoading');
  const error = document.getElementById('boardsError');
  error.hidden = true;
  loading.hidden = false;
  grid.setAttribute('aria-busy', 'true');
  try {
    const response = await fetch('/api/boards?ids=' + encodeURIComponent(ids.join(',')), { signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw new Error('list failed');
    const data = await response.json();
    const byId = new Map((data.boards || []).map((board) => [board.id, board]));
    boards = ids.map((id) => byId.get(id)).filter(Boolean);
    renderBoards();
  } catch {
    error.hidden = false;
    document.getElementById('emptyState').hidden = true;
  } finally {
    loading.hidden = true;
    grid.setAttribute('aria-busy', 'false');
  }
}
document.getElementById('retryBoards').addEventListener('click', loadMyBoards);

document.getElementById('boardSearch').addEventListener('input', renderBoards);
document.getElementById('boardSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    e.currentTarget.value = '';
    renderBoards();
  }
});
window.addEventListener('keydown', (e) => {
  if (e.key === '/' && !e.ctrlKey && !e.metaKey && !e.altKey && !['INPUT', 'TEXTAREA'].includes(e.target.tagName)) {
    e.preventDefault();
    document.getElementById('boardSearch').focus();
  }
});

loadMyBoards();
