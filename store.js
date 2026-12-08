// Speicher im Browser (IndexedDB), gemeinsam für alle Seiten.
const DB_NAME = 'quiz';
const STORE = 'kv';

function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(key) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const req = db.transaction(STORE).objectStore(STORE).get(key);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function dbSet(key, value) {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite');
    tx.objectStore(STORE).put(value, key);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// Quiz: 2 Boards, je Kategorien mit 5 Feldern (Frage, Bild, Lösung).
const ROWS = 5;
const DEFAULT_CATEGORIES = 5;

function emptyCategory() {
  return { name: '', clues: Array.from({ length: ROWS }, () => ({ q: '', img: '', a: '' })) };
}

function emptyQuiz() {
  return {
    version: 1,
    boards: [0, 1].map(() => ({
      categories: Array.from({ length: DEFAULT_CATEGORIES }, emptyCategory),
    })),
  };
}

// Board 1: 100–500, Board 2: doppelt.
function clueValue(boardIndex, row) {
  return (row + 1) * 100 * (boardIndex + 1);
}

// Ein Feld zählt nur, wenn es eine Frage oder ein Bild hat.
function isClueFilled(clue) {
  return Boolean(clue.q.trim() || clue.img);
}

function isValidQuiz(q) {
  return q && Array.isArray(q.boards) && q.boards.length === 2 &&
    q.boards.every(b => Array.isArray(b.categories) &&
      b.categories.every(c => typeof c.name === 'string' && Array.isArray(c.clues) && c.clues.length === ROWS));
}

async function loadQuiz() { return (await dbGet('quiz')) || emptyQuiz(); }
async function saveQuiz(quiz) { await dbSet('quiz', quiz); }

// Laufendes Spiel, damit ein Neuladen des Moderatorfensters nichts verliert.
async function loadSession() { return dbGet('session'); }
async function saveSession(session) { await dbSet('session', session); }

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 11;
const COLORS = ['#F2C14E', '#FF5A5F', '#7FD8BE', '#FFFFFF', '#FF9F1C', '#9AD1FF',
  '#E2A0FF', '#C6F68D', '#FFB3C1', '#4EC5F1', '#D9C3A0'];
