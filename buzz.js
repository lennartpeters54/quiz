// Handy-Buzzer: verbindet sich direkt mit dem Moderatorfenster.
const $ = id => document.getElementById(id);
let peer;
let conn;
let joined = false;
let retryTimer;
const saved = JSON.parse(localStorage.getItem('buzzer') || '{}');  // { room, name, pid }

$('room').value = (pageParams.get('room') || saved.room || '').toUpperCase();
$('name').value = saved.name || '';

function remember(data) {
  Object.assign(saved, data);
  localStorage.setItem('buzzer', JSON.stringify(saved));
}

function showJoin(msg) {
  joined = false;
  $('game').hidden = true;
  $('joinForm').hidden = false;
  $('joinMsg').textContent = msg || '';
}

function connect() {
  clearTimeout(retryTimer);
  if (conn) conn.close();
  const open = () => {
    conn = peer.connect(PEER_PREFIX + saved.room, { reliable: true });
    conn.on('open', () => conn.send({ t: 'join', name: saved.name, pid: saved.room === saved.pidRoom ? saved.pid : undefined }));
    conn.on('data', onData);
    conn.on('close', lost);
  };
  if (peer && !peer.destroyed && peer.open) return open();
  if (peer) peer.destroy();
  peer = new Peer(peerOptions());
  peer.on('open', open);
  peer.on('error', e => {
    if (e.type === 'peer-unavailable') {
      if (joined) lost();
      else showJoin('Diesen Raum gibt es gerade nicht. Stimmt der Code und ist das Moderatorfenster offen?');
    } else {
      lost();
    }
  });
  peer.on('disconnected', () => { if (!peer.destroyed) peer.reconnect(); });
}

function lost() {
  if (!joined) return;
  $('buzz').disabled = true;
  $('status').textContent = 'Verbindung verloren, verbinde neu …';
  clearTimeout(retryTimer);
  retryTimer = setTimeout(connect, 3000);
}

function onData(msg) {
  if (msg.t === 'error') return showJoin(msg.msg);
  if (msg.t === 'removed' || msg.t === 'gone') {
    remember({ pid: undefined });
    joined = false;
    if (conn) conn.close();
    return showJoin('Du wurdest aus dem Spiel entfernt.');
  }
  if (msg.t !== 'state') return;
  joined = true;
  remember({ pid: msg.pid, pidRoom: saved.room });
  $('joinForm').hidden = true;
  $('game').hidden = false;
  document.body.style.setProperty('--c', msg.color);
  $('myName').textContent = msg.name;
  $('myScore').textContent = msg.score;
  $('label').textContent = msg.label;
  $('status').textContent = msg.status;
  $('buzz').disabled = !msg.canBuzz;
  const mine = msg.status === 'Du bist dran!';
  if (mine && !$('buzz').classList.contains('mine') && navigator.vibrate) navigator.vibrate(200);
  $('buzz').classList.toggle('mine', mine);
}

$('joinForm').onsubmit = e => {
  e.preventDefault();
  remember({ room: $('room').value.trim().toUpperCase(), name: $('name').value.trim() });
  $('joinMsg').textContent = 'Verbinde …';
  connect();
};

// pointerdown statt click: reagiert sofort beim Antippen.
$('buzz').addEventListener('pointerdown', () => {
  if ($('buzz').disabled || !conn || !conn.open) return;
  conn.send({ t: 'buzz' });
  $('buzz').disabled = true;
});
