// Gemeinsame Teile für Moderator, Fernseher und Handy.

function el(tag, props = {}, children = []) {
  const node = Object.assign(document.createElement(tag), props);
  for (const [k, v] of Object.entries(props.attrs || {})) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

// Verbindung der Handys: WebRTC über den kostenlosen PeerJS-Vermittlungsdienst.
// Zum Testen lässt sich ein eigener Vermittlungsserver per ?peerhost=…&peerport=… angeben.
const PEER_PREFIX = 'tannenquiz-';
const pageParams = new URLSearchParams(location.search);

function peerOptions() {
  const host = pageParams.get('peerhost');
  return host ? { host, port: Number(pageParams.get('peerport')), path: '/', secure: false } : {};
}

function joinUrl(room) {
  const url = new URL('buzz.html', location.href);
  url.search = '';
  url.searchParams.set('room', room);
  for (const k of ['peerhost', 'peerport']) if (pageParams.has(k)) url.searchParams.set(k, pageParams.get(k));
  return url.href;
}

function qrImage(text) {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return el('img', { src: qr.createDataURL(8, 2), alt: 'QR-Code zum Beitreten', className: 'qr' });
}

// Gespeicherte Videos (Blobs) als abspielbare Adresse, je Video nur einmal erzeugt.
const mediaUrls = new WeakMap();
function mediaUrl(blob) {
  if (!mediaUrls.has(blob)) mediaUrls.set(blob, URL.createObjectURL(blob));
  return mediaUrls.get(blob);
}

function playerById(s, id) { return s.players.find(p => p.id === id); }

function clueOf(s) {
  const cat = s.quiz.boards[s.round].categories[s.clue.c];
  return { cat, clue: cat.clues[s.clue.row] };
}

function roundTitle(s) { return s.round === 0 ? 'Runde 1' : 'Runde 2 · doppelte Punkte'; }

// Board als Raster. onPick macht die Felder klickbar (Moderator).
function renderBoard(s, onPick) {
  const cats = s.quiz.boards[s.round].categories;
  const rows = s.quiz.boards[s.round].values.length;
  const board = el('div', { className: 'board' });
  board.style.gridTemplateColumns = `repeat(${cats.length}, minmax(0, 1fr))`;
  board.style.gridTemplateRows = `auto repeat(${rows}, minmax(0, 1fr))`;
  cats.forEach(cat => board.append(el('div', { className: 'cat', textContent: cat.name })));
  for (let row = 0; row < rows; row++) {
    cats.forEach((cat, c) => {
      const open = isClueFilled(cat.clues[row]) && !s.used[`${s.round}-${c}-${row}`];
      const value = clueValue(s.quiz, s.round, row);
      const cell = el(onPick ? 'button' : 'div', {
        className: 'cell' + (open ? '' : ' used'),
        textContent: open ? value : '',
      });
      if (onPick) {
        cell.disabled = !open;
        cell.setAttribute('aria-label', `${cat.name || 'Kategorie ' + (c + 1)} für ${value}`);
        cell.onclick = () => onPick(c, row);
      }
      board.append(cell);
    });
  }
  return board;
}

// Punktestand als gleich breite Kacheln. Wer antwortet, bekommt die volle Farbe.
function renderScores(s, extra) {
  const wrap = el('div', { className: 'scores' });
  wrap.style.gridTemplateColumns = `repeat(${Math.max(s.players.length, 1)}, minmax(0, 1fr))`;
  s.players.forEach((p, i) => {
    const tile = el('div', {
      className: 'score' + (s.clue && s.clue.answering === p.id ? ' active' : '') +
        (s.phase === 'board' && i === s.turn ? ' turn' : ''),
    }, [
      el('div', { className: 'name', textContent: p.name || '–' }),
      el('div', { className: 'pts', textContent: p.score }),
    ]);
    tile.style.setProperty('--c', p.color);
    if (extra) tile.append(extra(p));
    wrap.append(tile);
  });
  return wrap;
}

function ranking(s) {
  return [...s.players].sort((a, b) => b.score - a.score);
}
