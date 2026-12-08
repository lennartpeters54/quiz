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

// Quiz: 2 Boards. Board 1: 4 Zeilen mit frei wählbaren Punkten, Board 2: 5 Zeilen mit 200–1000.
// Jede Kategorie hat pro Zeile ein Feld (Frage, Bild, Lösung).
const DEFAULT_CATEGORIES = 5;
const BOARD1_VALUES = [100, 200, 300, 400];
const BOARD2_VALUES = [200, 400, 600, 800, 1000];

function emptyClue() { return { q: '', img: '', a: '' }; }

function emptyCategory(rows) {
  return { name: '', clues: Array.from({ length: rows }, emptyClue) };
}

function emptyQuiz() {
  return {
    version: 2,
    boards: [BOARD1_VALUES, BOARD2_VALUES].map(values => ({
      values: [...values],
      categories: Array.from({ length: DEFAULT_CATEGORIES }, () => emptyCategory(values.length)),
    })),
  };
}

function clueValue(quiz, boardIndex, row) {
  return quiz.boards[boardIndex].values[row];
}

// Ein Feld zählt nur, wenn es eine Frage, ein Bild oder ein Video hat.
function isClueFilled(clue) {
  return Boolean(clue.q.trim() || clue.img || clue.video);
}

function isValidQuiz(q) {
  return Boolean(q && Array.isArray(q.boards) && q.boards.length === 2 &&
    q.boards.every(b => Array.isArray(b.categories) &&
      b.categories.every(c => typeof c.name === 'string' && Array.isArray(c.clues))));
}

// Ältere Quizze (5 Zeilen auf beiden Boards, feste Werte) ins neue Format bringen.
// Steht auf Board 1 schon etwas in der 5. Zeile, bleibt sie erhalten (mit 500 Punkten).
function upgradeQuiz(q) {
  if (q.version >= 2) return q;
  const [b1, b2] = q.boards;
  const fifthUsed = b1.categories.some(c => c.clues[4] && isClueFilled(c.clues[4]));
  b1.values = fifthUsed ? [...BOARD1_VALUES, 500] : [...BOARD1_VALUES];
  b1.categories.forEach(c => { c.clues = c.clues.slice(0, b1.values.length); });
  b2.values = [...BOARD2_VALUES];
  q.version = 2;
  return q;
}

async function loadQuiz() { const q = await dbGet('quiz'); return q ? upgradeQuiz(q) : emptyQuiz(); }
async function saveQuiz(quiz) { await dbSet('quiz', quiz); }

// Laufendes Spiel, damit ein Neuladen des Moderatorfensters nichts verliert.
async function loadSession() {
  const session = await dbGet('session');
  if (session && session.quiz) upgradeQuiz(session.quiz);
  return session;
}
async function saveSession(session) { await dbSet('session', session); }

const MIN_PLAYERS = 2;
const MAX_PLAYERS = 11;
const COLORS = ['#F2C14E', '#FF5A5F', '#7FD8BE', '#FFFFFF', '#FF9F1C', '#9AD1FF',
  '#E2A0FF', '#C6F68D', '#FFB3C1', '#4EC5F1', '#D9C3A0'];
