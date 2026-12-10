// Moderatorfenster: führt das Spiel, verbindet die Handys und versorgt das Fernseherfenster.
let s;            // laufendes Spiel (wird gespeichert)
let quiz;         // Fragen aus dem Editor
let peer;
let peerRetries = 0;
const conns = new Map();   // Spieler-ID → Handy-Verbindung
const screens = new Set();  // verbundene Fernseher
let wakeLock = null;
const $ = id => document.getElementById(id);

function newRoom() {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(crypto.getRandomValues(new Uint8Array(4)), b => letters[b % letters.length]).join('');
}

function newSession() {
  return { room: newRoom(), phase: 'lobby', round: 0, used: {}, turn: 0, players: [], clue: null, quiz: null };
}

// Nach jeder Änderung: speichern, neu zeichnen, Fernseher und Handys informieren.
function update({ render: doRender = true } = {}) {
  saveSession(s).catch(e => setNet('Speichern fehlgeschlagen: ' + e.message));
  if (doRender) render();
  for (const screen of screens) sendToScreen(screen);
  for (const [pid, conn] of conns) if (conn.open) conn.send(phoneState(pid));
}

function setNet(text) { $('net').textContent = text; }

// ---------- Spielregeln ----------

function namedPlayers() { return s.players.filter(p => p.name.trim()); }
function filledClues(round) {
  return quiz.boards[round].categories.reduce((n, c) => n + c.clues.filter(isClueFilled).length, 0);
}

function startGame() {
  s.players = namedPlayers();
  s.players.forEach(p => { p.score = 0; });
  s.quiz = structuredClone(quiz);
  Object.assign(s, { phase: 'board', round: 0, used: {}, turn: 0, clue: null });
  if (filledClues(0) === 0) s.round = 1;
  update();
}

function pick(c, row) {
  s.clue = { c, row, value: clueValue(s.quiz, s.round, c, row), answering: s.players[s.turn].id, wrong: [], buzzOpen: false, revealed: false };
  s.phase = 'clue';
  update();
}

function anyoneLeft() { return s.players.some(p => !s.clue.wrong.includes(p.id)); }

function correct() {
  playerById(s, s.clue.answering).score += s.clue.value;
  Object.assign(s.clue, { revealed: true, buzzOpen: false, zoom: false });
  update();
}

function wrong() {
  playerById(s, s.clue.answering).score -= s.clue.value / 2;
  s.clue.wrong.push(s.clue.answering);
  s.clue.answering = null;
  s.clue.buzzOpen = anyoneLeft();
  update();
}

function releaseBuzzer() {
  Object.assign(s.clue, { answering: null, buzzOpen: anyoneLeft() });
  update();
}

function reveal() {
  Object.assign(s.clue, { revealed: true, buzzOpen: false, answering: null, zoom: false });
  update();
}

function roundDone() {
  return s.quiz.boards[s.round].categories.every((cat, c) =>
    cat.clues.every((clue, row) => !isClueFilled(clue) || s.used[`${s.round}-${c}-${row}`]));
}

function nextRound() {
  s.clue = null;
  if (s.round === 0 && s.quiz.boards[1].categories.some(c => c.clues.some(isClueFilled))) {
    s.round = 1;
    s.phase = 'board';
  } else {
    s.phase = 'end';
  }
}

function backToBoard() {
  s.used[`${s.round}-${s.clue.c}-${s.clue.row}`] = true;
  s.clue = null;
  s.phase = 'board';
  s.turn = (s.turn + 1) % s.players.length;
  if (roundDone()) nextRound();
  update();
}

function buzz(pid) {
  const c = s.clue;
  if (s.phase !== 'clue' || !c.buzzOpen || c.answering || c.revealed || c.wrong.includes(pid)) return;
  c.answering = pid;
  c.buzzOpen = false;
  update();
}

// ---------- Handys ----------

function phoneState(pid) {
  const p = playerById(s, pid);
  if (!p) return { t: 'gone' };
  let status = 'Warte auf den Start';
  let label = '';
  let canBuzz = false;
  if (s.phase === 'board') {
    const picker = s.players[s.turn];
    status = picker.id === pid ? 'Du wählst das nächste Feld' : `${picker.name} wählt ein Feld`;
  } else if (s.phase === 'clue') {
    const { cat } = clueOf(s);
    const c = s.clue;
    label = `${cat.name} · ${c.value}`;
    canBuzz = c.buzzOpen && !c.answering && !c.wrong.includes(pid);
    if (c.revealed) status = 'Aufgelöst';
    else if (c.answering === pid) status = 'Du bist dran!';
    else if (c.answering) status = `${playerById(s, c.answering).name} antwortet`;
    else if (c.wrong.includes(pid)) status = 'Bei dieser Frage bist du raus';
    else if (canBuzz) status = 'Tippen, sobald du die Antwort weißt';
    else status = 'Gleich geht es weiter';
  } else if (s.phase === 'end') {
    status = `Spiel vorbei: Platz ${ranking(s).findIndex(x => x.id === pid) + 1}`;
  }
  return { t: 'state', pid, name: p.name, color: p.color, score: p.score, label, status, canBuzz };
}

function onPhoneData(conn, msg) {
  if (msg.t === 'buzz' && conn.pid) return buzz(conn.pid);
  if (msg.t !== 'join') return;
  const name = String(msg.name || '').trim().slice(0, 20);
  let p = playerById(s, msg.pid);
  if (!p && name) {
    const free = q => !(conns.get(q.id) && conns.get(q.id).open);
    p = s.players.find(q => q.name.trim().toLowerCase() === name.toLowerCase() && free(q));
  }
  if (!p) {
    if (!name) return conn.send({ t: 'error', msg: 'Bitte gib deinen Namen ein.' });
    if (s.phase !== 'lobby') return conn.send({ t: 'error', msg: 'Das Spiel läuft schon. Neue Spieler können nur vor dem Start beitreten.' });
    if (s.players.length >= MAX_PLAYERS) return conn.send({ t: 'error', msg: 'Das Spiel ist voll.' });
    p = addPlayer(name);
  }
  conn.pid = p.id;
  conns.set(p.id, conn);
  update();
}

function startPeer() {
  if (peer) peer.destroy();
  setNet('Verbinde mit dem Vermittlungsdienst …');
  peer = new Peer(PEER_PREFIX + s.room, peerOptions());
  peer.on('open', () => { peerRetries = 0; setNet('Handys können beitreten.'); });
  peer.on('connection', conn => {
    conn.on('data', msg => {
      if (msg.t === 'screen') addScreen(conn);
      else if (msg.t === 'video-status') setNet(msg.text);
      else onPhoneData(conn, msg);
    });
    conn.on('close', () => {
      screens.delete(conn);
      if (conns.get(conn.pid) === conn) conns.delete(conn.pid);
      if (s.phase === 'lobby') render();
    });
  });
  peer.on('disconnected', () => { if (!peer.destroyed) setTimeout(() => peer.reconnect(), 2000); });
  peer.on('error', e => {
    if (e.type === 'unavailable-id' && peerRetries++ < 6) {
      // Nach einem Neuladen ist der alte Raum oft noch kurz belegt.
      setNet('Raum noch belegt, neuer Versuch …');
      setTimeout(startPeer, 5000);
    } else if (e.type !== 'peer-unavailable') {
      setNet('Handy-Verbindung gestört: ' + (e.message || e.type) + '. Seite neu laden hilft meist.');
    }
  });
}

// ---------- Fernseher ----------
// Der Fernseher bekommt das Quiz ohne Lösungstexte. Bilder und Videos gehen einzeln hinterher,
// die der aktuellen Frage zuerst. Die Lösung kommt erst mit der Auflösung.

const MEDIA_FIELDS = ['img', 'video', 'aImg', 'aVideo'];

function quizForScreen(quiz) {
  const media = [];
  const boards = quiz.boards.map((b, bi) => ({
    values: b.values,
    categories: b.categories.map((cat, ci) => ({
      name: cat.name,
      values: cat.values,
      clues: cat.clues.map((clue, row) => {
        const out = { q: clue.q, a: '' };
        for (const f of MEDIA_FIELDS) {
          if (!clue[f]) continue;
          const key = `@${bi}-${ci}-${row}-${f}`;
          out[f] = key;
          media.push({ key, value: clue[f], first: s.clue && s.round === bi && s.clue.c === ci && s.clue.row === row });
        }
        return out;
      }),
    })),
  }));
  media.sort((x, y) => y.first - x.first);
  return { quiz: { version: quiz.version, boards }, media };
}

async function sendQuiz(screen) {
  screen.sentQuiz = s.quiz;
  if (!s.quiz) return;
  const { quiz, media } = quizForScreen(s.quiz);
  screen.send({ t: 'quiz', quiz });
  for (const m of media) {
    if (!screen.open || screen.sentQuiz !== s.quiz) return;
    const data = typeof m.value === 'string' ? m.value : await m.value.arrayBuffer();
    screen.send({ t: 'media', key: m.key, data, type: typeof m.value === 'string' ? '' : m.value.type });
  }
}

function sendToScreen(screen) {
  if (!screen.open) return;
  if (screen.sentQuiz !== s.quiz) sendQuiz(screen);
  const answer = s.phase === 'clue' && s.clue.revealed ? clueOf(s).clue.a : '';
  screen.send({ t: 'state', s: Object.assign({}, s, { quiz: null }), answer, joinUrl: joinUrl(s.room) });
}

function addScreen(conn) {
  screens.add(conn);
  conn.sentQuiz = undefined;
  sendToScreen(conn);
  if (s.phase === 'lobby') render();
}

function videoCommand(action) {
  for (const screen of screens) if (screen.open) screen.send({ t: 'video', action });
}

function showUrl() {
  const url = new URL('tv.html', location.href);
  url.search = location.search;
  url.searchParams.set('room', s.room);
  return url.href;
}

// Kurze Adresse zum Eintippen auf dem Fernseher (GitHub Pages findet tv.html auch ohne Endung).
function tvAddress() {
  const url = new URL('tv', location.href);
  return url.host + url.pathname;
}

function openShow() { window.open(showUrl(), 'quiz-show'); }

// Moderator-Handy: Bildschirm wach halten, solange die Seite sichtbar ist.
async function keepAwake() {
  if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try { wakeLock = await navigator.wakeLock.request('screen'); } catch (e) { /* nicht erlaubt, egal */ }
}
document.addEventListener('visibilitychange', keepAwake);

// ---------- Lobby ----------

function addPlayer(name = '') {
  const used = new Set(s.players.map(p => p.color));
  const p = { id: crypto.randomUUID(), name, color: COLORS.find(c => !used.has(c)) || COLORS[0], score: 0 };
  s.players.push(p);
  return p;
}

function movePlayer(i, delta) {
  const [p] = s.players.splice(i, 1);
  s.players.splice(i + delta, 0, p);
  update();
}

function shufflePlayers() {
  const p = s.players;
  for (let i = p.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [p[i], p[j]] = [p[j], p[i]];
  }
  update();
}

function renderLobby() {
  const players = s.players;
  const list = el('ol', { className: 'players' }, players.map((p, i) => {
    const name = el('input', { type: 'text', value: p.name, placeholder: 'Name', maxLength: 20, attrs: { 'aria-label': `Name Spieler ${i + 1}` } });
    name.oninput = () => { p.name = name.value; renderStartState(); update({ render: false }); };
    const color = el('input', { type: 'color', value: p.color, attrs: { 'aria-label': `Farbe Spieler ${i + 1}` } });
    color.oninput = () => { p.color = color.value; update({ render: false }); };
    const online = conns.get(p.id) && conns.get(p.id).open;
    return el('li', {}, [
      el('span', { className: 'num', textContent: i + 1 }),
      name,
      el('span', { className: 'phone' + (online ? ' on' : ''), textContent: online ? 'Handy verbunden' : 'ohne Handy' }),
      el('span', { className: 'tools' }, [
        color,
        el('button', { className: 'small', textContent: '↑', disabled: i === 0, onclick: () => movePlayer(i, -1), attrs: { 'aria-label': 'nach oben' } }),
        el('button', { className: 'small', textContent: '↓', disabled: i === players.length - 1, onclick: () => movePlayer(i, 1), attrs: { 'aria-label': 'nach unten' } }),
        el('button', { className: 'small', textContent: 'Entfernen', onclick: () => {
          players.splice(i, 1);
          const conn = conns.get(p.id);
          if (conn && conn.open) conn.send({ t: 'removed' });
          setTimeout(() => conn && conn.close(), 300);
          update();
        } }),
      ]),
    ]);
  }));

  const url = joinUrl(s.room);
  $('app').replaceChildren(
    el('h1', { textContent: 'Spiel einrichten' }),
    el('div', { className: 'lobby' }, [
      el('div', { className: 'panel' }, [
        el('h2', { textContent: 'Spieler' }),
        el('p', { className: 'muted', textContent: 'Die Reihenfolge der Liste ist die Reihenfolge der Feldwahl. Wer per Handy beitritt, erscheint automatisch.' }),
        list,
        el('div', { className: 'row' }, [
          el('button', { textContent: 'Spieler hinzufügen', disabled: players.length >= MAX_PLAYERS, onclick: () => { addPlayer(); update(); $('app').querySelector('.players li:last-child input').focus(); } }),
          el('button', { textContent: 'Reihenfolge zufällig', disabled: players.length < 2, onclick: shufflePlayers }),
        ]),
      ]),
      el('div', { className: 'panel join' }, [
        el('h2', { textContent: 'Beitreten' }),
        qrImage(url),
        el('div', { className: 'code', textContent: s.room }),
        el('a', { className: 'url', href: url, target: '_blank', textContent: url }),
        el('h2', { textContent: 'Fernseher' }),
        el('p', { className: 'muted', textContent: 'Im Browser des Fernsehers öffnen und den Raumcode eingeben:' }),
        el('div', { className: 'tvaddr', textContent: tvAddress() }),
        el('div', { className: 'muted', textContent: screens.size ? `${screens.size} Fernseher verbunden` : 'Noch kein Fernseher verbunden' }),
      ]),
    ]),
    el('div', { className: 'row' }, [
      el('button', { id: 'start', className: 'gold', textContent: 'Spiel starten', onclick: startGame }),
      el('button', { textContent: 'Fernseher hier öffnen', onclick: openShow }),
      el('span', { id: 'startHint', className: 'muted' }),
    ]),
  );
  renderStartState();
}

function renderStartState() {
  const named = namedPlayers().length;
  const clues = filledClues(0) + filledClues(1);
  let hint = `${named} Spieler bereit.`;
  if (clues === 0) hint = 'Im Fragen-Editor sind noch keine Fragen eingetragen.';
  else if (named < MIN_PLAYERS) hint = `Noch ${MIN_PLAYERS - named} Spieler mit Namen nötig.`;
  $('start').disabled = clues === 0 || named < MIN_PLAYERS;
  $('startHint').textContent = hint;
}

// ---------- Spiel ----------

function renderTop() {
  const picker = s.players[s.turn];
  const isLast = s.round === 1;
  return el('div', { className: 'top' }, [
    el('div', { className: 'row' }, [
      el('h1', { textContent: s.phase === 'end' ? 'Endstand' : roundTitle(s) }),
      s.phase === 'end' ? '' : el('span', { className: 'muted' }, ['Am Zug: ', el('b', { textContent: picker.name })]),
    ]),
    el('div', { className: 'row' }, [
      el('button', { textContent: 'Fernseher hier öffnen', onclick: openShow }),
      s.phase === 'board' ? el('button', { textContent: isLast ? 'Spiel beenden' : 'Weiter zu Board 2', onclick: () => {
        if (!confirm(isLast ? 'Spiel jetzt beenden und Rangliste zeigen?' : 'Board 1 beenden und zu Board 2 wechseln?')) return;
        nextRound();
        update();
      } }) : '',
      el('button', { textContent: 'Neues Spiel', onclick: () => {
        if (s.phase !== 'end' && !confirm('Das laufende Spiel beenden? Die Punkte gehen verloren.')) return;
        Object.assign(s, { phase: 'lobby', round: 0, used: {}, turn: 0, clue: null, quiz: null });
        s.players.forEach(p => { p.score = 0; });
        update();
      } }),
    ]),
  ]);
}

function renderClue() {
  const c = s.clue;
  const { cat, clue } = clueOf(s);
  const answering = c.answering && playerById(s, c.answering);
  let who;
  if (answering) who = el('div', { className: 'who player', textContent: c.wrong.length || answering.id !== s.players[s.turn].id ? `${answering.name} hat gebuzzert` : `${answering.name} antwortet` });
  else if (c.revealed) who = el('div', { className: 'who', textContent: 'Aufgelöst' });
  else if (c.buzzOpen) who = el('div', { className: 'who', textContent: 'Buzzer offen …' });
  else who = el('div', { className: 'who', textContent: 'Niemand mehr übrig' });
  if (answering) who.style.setProperty('--c', answering.color);
  if (c.revealed && answering) who.textContent = `${answering.name}: richtig!`;

  const judging = Boolean(answering) && !c.revealed;
  // Das Bild, das der Fernseher gerade zeigt (nach der Auflösung ersetzt Lösungsbild/-video das der Frage).
  const tvImg = c.revealed && (clue.aImg || clue.aVideo) ? clue.aImg : clue.img;
  return el('div', { className: 'clue-view panel' }, [
    el('div', { className: 'side' }, [
      el('div', { className: 'label', textContent: `${cat.name} · ${c.value}` }),
      clue.q ? el('div', { className: 'question', textContent: clue.q }) : '',
      clue.img ? el('img', { src: clue.img, alt: 'Bild zur Frage' }) : '',
      clue.video && !(c.revealed && (clue.aImg || clue.aVideo)) ? el('div', { className: 'row' }, [
        el('span', { className: 'muted', textContent: 'Video auf dem Fernseher:' }),
        el('button', { textContent: 'Abspielen', onclick: () => videoCommand('play') }),
        el('button', { textContent: 'Pause', onclick: () => videoCommand('pause') }),
        el('button', { textContent: 'Von vorn', onclick: () => videoCommand('restart') }),
      ]) : '',
      el('div', { className: 'solution' }, [el('span', { className: 'muted', textContent: 'Lösung: ' }), el('b', { textContent: clue.a || '–' })]),
      clue.aImg ? el('img', { src: clue.aImg, alt: 'Bild zur Lösung' }) : '',
      clue.aVideo ? el('div', { className: 'row' }, [
        el('span', { className: 'muted', textContent: c.revealed ? 'Lösungsvideo auf dem Fernseher:' : 'Lösungsvideo (nach dem Auflösen)' }),
        ...(c.revealed ? [
          el('button', { textContent: 'Abspielen', onclick: () => videoCommand('play') }),
          el('button', { textContent: 'Pause', onclick: () => videoCommand('pause') }),
          el('button', { textContent: 'Von vorn', onclick: () => videoCommand('restart') }),
        ] : []),
      ]) : '',
    ]),
    el('div', { className: 'side' }, [
      who,
      tvImg ? el('button', { textContent: c.zoom ? 'Bild klein' : 'Bild groß', attrs: { 'aria-pressed': String(Boolean(c.zoom)) }, onclick: () => { c.zoom = !c.zoom; update(); } }) : '',
      el('div', { className: 'row' }, [
        el('button', { className: 'ok', textContent: `Richtig +${c.value}`, disabled: !judging, onclick: correct }),
        el('button', { className: 'bad', textContent: `Falsch −${c.value / 2}`, disabled: !judging, onclick: wrong }),
      ]),
      el('div', { className: 'row' }, [
        el('button', { textContent: 'Buzzer frei', disabled: c.revealed || c.buzzOpen || !anyoneLeft(), onclick: releaseBuzzer }),
        el('button', { textContent: 'Auflösen', disabled: c.revealed, onclick: reveal }),
      ]),
      el('button', { className: 'gold', textContent: 'Zurück zum Board', disabled: !c.revealed, onclick: backToBoard }),
    ]),
  ]);
}

function renderGameScores() {
  const assignable = s.phase === 'clue' && s.clue.buzzOpen && !s.clue.answering;
  const adj = p => el('div', { className: 'adj' }, [
    el('button', { textContent: '−100', onclick: () => { p.score -= 100; update(); }, attrs: { 'aria-label': `${p.name} 100 Punkte abziehen` } }),
    el('button', { textContent: '+100', onclick: () => { p.score += 100; update(); }, attrs: { 'aria-label': `${p.name} 100 Punkte geben` } }),
    assignable && !s.clue.wrong.includes(p.id)
      ? el('button', { textContent: 'antwortet', onclick: () => buzz(p.id), attrs: { 'aria-label': `${p.name} antwortet (ohne Handy)` } })
      : '',
  ]);
  return el('div', { className: 'host-scores' }, [renderScores(s, adj)]);
}

function renderEnd() {
  return el('div', { className: 'panel' }, [
    el('ol', { className: 'ranking' }, ranking(s).map(p => el('li', {}, [`${p.name} `, el('b', { textContent: p.score })]))),
  ]);
}

function render() {
  if (s.phase === 'lobby') return renderLobby();
  const main = s.phase === 'board' ? el('div', { className: 'host-board' }, [renderBoard(s, pick)])
    : s.phase === 'clue' ? renderClue() : renderEnd();
  $('app').replaceChildren(el('div', { className: 'page', style: 'padding:0' }, [renderTop(), main, renderGameScores()]));
}

(async () => {
  await unlock();
  quiz = await loadQuiz();
  s = (await loadSession()) || newSession();
  update();
  startPeer();
  keepAwake();
})();
