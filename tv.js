// Fernseher: verbindet sich per Raumcode mit dem Moderator und zeigt an, was er schickt.
// Bewusst schlichtes JavaScript, damit es auch in älteren TV-Browsern läuft.
const $ = id => document.getElementById(id);
const media = {};          // '@board-kat-zeile-feld' → Bild (Text) oder Video (Blob)
let quiz = null;
let last = null;           // letzte Nachricht mit Spielstand
let peer = null;
let conn = null;
let retryTimer = null;
let video = null;

// ---------- Verbindung ----------

function setStatus(text) { $('joinMsg').textContent = text; }

function connect(room) {
  clearTimeout(retryTimer);
  localStorage.setItem('tvRoom', room);
  if (conn) conn.close();
  const open = () => {
    conn = peer.connect(PEER_PREFIX + room, { reliable: true });
    conn.on('open', () => conn.send({ t: 'screen' }));
    conn.on('data', onData);
    conn.on('close', retry);
  };
  if (peer && !peer.destroyed && peer.open) return open();
  if (peer) peer.destroy();
  peer = new Peer(peerOptions());
  peer.on('open', open);
  peer.on('error', e => {
    if (e.type === 'peer-unavailable' && !last) setStatus('Raum nicht gefunden. Ist das Moderatorfenster offen? Neuer Versuch …');
    retry();
  });
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
}

function retry() {
  clearTimeout(retryTimer);
  if (last) $('info').textContent = 'Verbindung verloren, verbinde neu …';
  retryTimer = setTimeout(() => connect(localStorage.getItem('tvRoom')), 3000);
}

function onData(msg) {
  if (msg.t === 'quiz') {
    quiz = msg.quiz;
  } else if (msg.t === 'media') {
    media[msg.key] = msg.type ? new Blob([msg.data], { type: msg.type }) : msg.data;
    if (last) render();
  } else if (msg.t === 'state') {
    last = msg;
    $('joinForm').hidden = true;
    $('tv').hidden = false;
    render();
  } else if (msg.t === 'video') {
    videoCommand(msg.action);
  }
}

$('joinForm').onsubmit = e => {
  e.preventDefault();
  const room = $('room').value.trim().toUpperCase();
  if (!room) return;
  setStatus('Verbinde …');
  connect(room);
};

// ---------- Anzeige ----------

function renderLobby(s, url) {
  return el('div', { className: 'lobby' }, [
    qrImage(url),
    el('div', { className: 'text' }, [
      el('h1', { textContent: 'Mitspielen' }),
      el('div', { className: 'muted', textContent: 'QR-Code scannen oder öffnen und Raumcode eingeben:' }),
      el('div', { className: 'code', textContent: s.room }),
      el('div', { className: 'url', textContent: url }),
    ]),
  ]);
}

function loading() { return el('div', { className: 'wait', textContent: 'Lädt …' }); }

function renderClue(s) {
  const c = s.clue;
  const cat = s.quiz.boards[s.round].categories[c.c];
  const clue = cat.clues[c.row];
  const answering = c.answering && playerById(s, c.answering);
  const parts = [el('div', { className: 'label', textContent: `${cat.name} · ${c.value}` })];
  if (clue.q) parts.push(el('div', { className: 'question', textContent: clue.q }));
  // Nach der Auflösung ersetzt ein Lösungsbild oder -video das Bild/Video der Frage.
  const answerMedia = c.revealed && (clue.aImg || clue.aVideo);
  const imgKey = answerMedia ? clue.aImg : clue.img;
  const vidKey = answerMedia ? clue.aVideo : clue.video;
  if (imgKey) parts.push(media[imgKey] ? el('img', { src: media[imgKey], alt: '' }) : loading());
  if (vidKey) parts.push(media[vidKey] ? videoFor(vidKey, media[vidKey]) : loading());
  let who = null;
  if (answering) {
    who = el('div', { className: 'who', textContent: c.revealed ? `${answering.name}: richtig!` : `${answering.name} antwortet` });
    who.style.setProperty('--c', answering.color);
    parts.push(who);
  }
  if (c.revealed) parts.push(el('div', { className: 'solution' }, [el('b', { textContent: last.answer || '–' })]));
  // Großansicht vom Moderator: nur das Bild, darüber höchstens der Name, wer antwortet.
  if (c.zoom && imgKey && media[imgKey]) {
    const big = [el('img', { src: media[imgKey], alt: '' })];
    if (who) big.push(who);
    return el('div', { className: 'clue zoom' }, big);
  }
  return el('div', { className: 'clue' + (imgKey || vidKey ? ' with-img' : '') }, parts);
}

function renderEnd(s) {
  return el('div', { className: 'end' }, [
    el('h1', { textContent: 'Endstand' }),
    el('ol', {}, ranking(s).map((p, i) => {
      const li = el('li', {}, [el('span', { textContent: `${i + 1}. ${p.name}` }), el('b', { textContent: p.score })]);
      li.style.setProperty('--c', p.color);
      return li;
    })),
  ]);
}

function setContent(node, children) {
  while (node.firstChild) node.removeChild(node.firstChild);
  node.append.apply(node, children);
}

function render() {
  const s = Object.assign({}, last.s, { quiz });
  const playing = s.phase === 'board' || s.phase === 'clue';
  if (playing && !quiz) return setContent($('main'), [loading()]);
  $('title').textContent = s.phase === 'lobby' ? 'Quiz' : s.phase === 'end' ? 'Spiel vorbei' : roundTitle(s);
  setContent($('info'), (playing ? ['Am Zug: ', el('b', { textContent: s.players[s.turn].name }), ' · '] : [])
    .concat(['Raum ', el('b', { textContent: s.room })]));
  const main = s.phase === 'lobby' ? renderLobby(s, last.joinUrl)
    : s.phase === 'board' ? renderBoard(s)
      : s.phase === 'clue' ? renderClue(s) : renderEnd(s);
  setContent($('main'), [main]);
  $('tv').className = main.classList.contains('zoom') ? 'zoomed' : '';
  setContent($('scores'), s.phase === 'end' ? [] : [renderScores(s)]);
}

// ---------- Video ----------

// Das Videoelement bleibt pro Video dasselbe, damit ein Buzz die Wiedergabe nicht unterbricht.
function videoFor(key, blob) {
  if (!video || video.dataset.key !== key) {
    if (video) URL.revokeObjectURL(video.src);
    video = el('video', { src: URL.createObjectURL(blob), preload: 'auto', playsInline: true });
    video.dataset.key = key;
  }
  return video;
}

async function playVideo() {
  try {
    video.muted = false;
    await video.play();
  } catch (e) {
    // Ohne vorherigen Klick auf dem Fernseher erlaubt der Browser nur stumme Wiedergabe.
    video.muted = true;
    await video.play();
    if (conn && conn.open) conn.send({ t: 'video-status', text: 'Video läuft ohne Ton: einmal auf dem Fernseher „Vollbild“ drücken, dann geht es mit Ton.' });
  }
}

function videoCommand(action) {
  if (!video || !video.isConnected) return;
  if (action === 'pause') return video.pause();
  if (action === 'restart') video.currentTime = 0;
  playVideo();
}

$('fullscreen').onclick = () => {
  const root = document.documentElement;
  (root.requestFullscreen || root.webkitRequestFullscreen || function () {}).call(root);
};

// Raumcode aus dem Link, sonst der zuletzt benutzte.
const startRoom = (pageParams.get('room') || localStorage.getItem('tvRoom') || '').toUpperCase();
$('room').value = startRoom;
if (startRoom) connect(startRoom);
else $('room').focus();
