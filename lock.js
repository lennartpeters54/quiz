// Passwortsperre für Moderator und Fragen-Editor.
// Das Passwort wird nur als gesalzener Hash in diesem Browser gespeichert. Ohne Server ist das
// eine Sperre gegen neugierige Blicke auf diesem Gerät, kein Schutz gegen Fachleute.
const LOCK_KEY = 'lock';
const UNLOCK_FLAG = 'quiz-unlocked';

async function hashPassword(password, salt) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations: 200000, hash: 'SHA-256' }, key, 256);
  return new Uint8Array(bits);
}

function sameBytes(a, b) { return a.length === b.length && a.every((x, i) => x === b[i]); }

function lockScreen(mode) {
  const setting = mode !== 'enter';
  const form = el('form', { className: 'panel lock' }, [
    el('h1', { textContent: setting ? 'Passwort festlegen' : 'Gesperrt' }),
    el('p', { className: 'muted', textContent: setting
      ? 'Damit niemand an diesem Gerät die Fragen sieht. Das Passwort gilt nur in diesem Browser.'
      : 'Moderator und Fragen-Editor sind mit einem Passwort geschützt.' }),
    el('label', { htmlFor: 'pw1', textContent: setting ? 'Neues Passwort' : 'Passwort' }),
    el('input', { id: 'pw1', type: 'password', required: true, minLength: setting ? 4 : 0, autocomplete: setting ? 'new-password' : 'current-password' }),
    ...(setting ? [
      el('label', { htmlFor: 'pw2', textContent: 'Passwort wiederholen' }),
      el('input', { id: 'pw2', type: 'password', required: true, autocomplete: 'new-password' }),
    ] : []),
    el('p', { id: 'lockMsg', className: 'error', attrs: { role: 'alert' } }),
    el('div', { className: 'row' }, [
      el('button', { className: 'gold', type: 'submit', textContent: setting ? 'Speichern' : 'Entsperren' }),
      mode === 'change' ? el('button', { type: 'button', textContent: 'Abbrechen', onclick: () => overlay.remove() }) : '',
      mode === 'enter' ? el('button', { type: 'button', textContent: 'Passwort vergessen?', onclick: forgot }) : '',
    ]),
  ]);
  const overlay = el('div', { className: 'lock-overlay' }, [form]);
  document.body.append(overlay);
  form.querySelector('input').focus();
  return { overlay, form };
}

async function forgot() {
  if (!confirm('Ohne Passwort geht es nur so: Alle Fragen und das laufende Spiel in diesem Browser werden gelöscht, danach legst du ein neues Passwort fest. Fortfahren?')) return;
  await Promise.all(['quiz', 'session', LOCK_KEY].map(k => dbSet(k, undefined)));
  sessionStorage.removeItem(UNLOCK_FLAG);
  location.reload();
}

function setPassword(mode) {
  return new Promise(resolve => {
    const { overlay, form } = lockScreen(mode);
    form.onsubmit = async e => {
      e.preventDefault();
      const pw = form.querySelector('#pw1').value;
      if (pw !== form.querySelector('#pw2').value) {
        form.querySelector('#lockMsg').textContent = 'Die beiden Passwörter sind verschieden.';
        return;
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      await dbSet(LOCK_KEY, { salt, hash: await hashPassword(pw, salt) });
      sessionStorage.setItem(UNLOCK_FLAG, '1');
      overlay.remove();
      resolve();
    };
  });
}

// Wartet, bis die Seite entsperrt ist. Innerhalb eines Tabs wird nur einmal gefragt.
async function unlock() {
  const lock = await dbGet(LOCK_KEY);
  if (!lock) return setPassword('set');
  if (sessionStorage.getItem(UNLOCK_FLAG)) return;
  return new Promise(resolve => {
    const { overlay, form } = lockScreen('enter');
    form.onsubmit = async e => {
      e.preventDefault();
      const input = form.querySelector('#pw1');
      if (sameBytes(await hashPassword(input.value, lock.salt), lock.hash)) {
        sessionStorage.setItem(UNLOCK_FLAG, '1');
        overlay.remove();
        resolve();
      } else {
        form.querySelector('#lockMsg').textContent = 'Falsches Passwort.';
        input.select();
      }
    };
  });
}
