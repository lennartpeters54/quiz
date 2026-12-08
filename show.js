// Fernseherfenster: zeigt nur an, was das Moderatorfenster schickt (ohne Lösung bis zur Auflösung).
const channel = new BroadcastChannel('quiz');
const $ = id => document.getElementById(id);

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

function renderClue(s) {
  const c = s.clue;
  const { cat, clue } = clueOf(s);
  const answering = c.answering && playerById(s, c.answering);
  const parts = [el('div', { className: 'label', textContent: `${cat.name} · ${c.value}` })];
  if (clue.q) parts.push(el('div', { className: 'question', textContent: clue.q }));
  // Nach der Auflösung ersetzt ein Lösungsbild oder -video das Bild/Video der Frage.
  const key = `${s.round}-${c.c}-${c.row}`;
  const answerMedia = c.revealed && (clue.aImg || clue.aVideo);
  const img = answerMedia ? clue.aImg : clue.img;
  const vid = answerMedia ? clue.aVideo : clue.video;
  if (img) parts.push(el('img', { src: img, alt: '' }));
  if (vid) parts.push(videoFor(key + (answerMedia ? '-a' : ''), vid));
  if (answering) {
    const who = el('div', { className: 'who', textContent: c.revealed ? `${answering.name}: richtig!` : `${answering.name} antwortet` });
    who.style.setProperty('--c', answering.color);
    parts.push(who);
  }
  if (c.revealed) parts.push(el('div', { className: 'solution' }, [el('b', { textContent: clue.a || '–' })]));
  return el('div', { className: 'clue' + (img || vid ? ' with-img' : '') }, parts);
}

// Das Videoelement bleibt pro Frage dasselbe, damit ein Buzz die Wiedergabe nicht unterbricht.
let video = null;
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
  } catch {
    // Ohne vorherigen Klick im Fernseherfenster erlaubt der Browser nur stumme Wiedergabe.
    video.muted = true;
    await video.play();
    channel.postMessage({ type: 'video-status', text: 'Video läuft ohne Ton: einmal ins Fernseherfenster klicken (z. B. auf „Vollbild“), dann geht es mit Ton.' });
  }
}

channel.addEventListener('message', e => {
  if (e.data.type !== 'video' || !video || !video.isConnected) return;
  if (e.data.action === 'pause') video.pause();
  else {
    if (e.data.action === 'restart') video.currentTime = 0;
    playVideo();
  }
});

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

function render(s, url) {
  const playing = s.phase === 'board' || s.phase === 'clue';
  $('title').textContent = s.phase === 'lobby' ? 'Quiz' : s.phase === 'end' ? 'Spiel vorbei' : roundTitle(s);
  $('info').replaceChildren(...(playing ? ['Am Zug: ', el('b', { textContent: s.players[s.turn].name }), ' · '] : []),
    'Raum ', el('b', { textContent: s.room }));
  const main = s.phase === 'lobby' ? renderLobby(s, url)
    : s.phase === 'board' ? renderBoard(s)
      : s.phase === 'clue' ? renderClue(s) : renderEnd(s);
  $('main').replaceChildren(main);
  $('scores').replaceChildren(s.phase === 'end' ? '' : renderScores(s));
}

channel.onmessage = e => { if (e.data.type === 'state') render(e.data.s, e.data.joinUrl); };
channel.postMessage({ type: 'hello' });
$('fullscreen').onclick = () => document.documentElement.requestFullscreen();
