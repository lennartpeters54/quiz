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
  if (clue.img) parts.push(el('img', { src: clue.img, alt: '' }));
  if (answering) {
    const who = el('div', { className: 'who', textContent: c.revealed ? `${answering.name}: richtig!` : `${answering.name} antwortet` });
    who.style.setProperty('--c', answering.color);
    parts.push(who);
  }
  if (c.revealed) parts.push(el('div', { className: 'solution' }, [el('b', { textContent: clue.a || '–' })]));
  return el('div', { className: 'clue' + (clue.img ? ' with-img' : '') }, parts);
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
