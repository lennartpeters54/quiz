const MAX_CATEGORIES = 6;
const IMAGE_MAX_SIDE = 1600;
const VIDEO_MAX_MB = 50;

let quiz;
let board = 0;
let saveTimer;

const $ = id => document.getElementById(id);

function setStatus(text, isError) {
  $('status').textContent = text;
  $('status').className = isError ? 'error' : 'muted';
}

function scheduleSave() {
  setStatus('Ungespeichert …');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(async () => {
    try {
      await saveQuiz(quiz);
      setStatus('Gespeichert');
    } catch (e) {
      setStatus('Speichern fehlgeschlagen: ' + e.message, true);
    }
  }, 300);
}

// Bild verkleinern, damit Speicher und Exportdatei klein bleiben.
function readImage(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.width, img.height));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(img.width * scale);
      canvas.height = Math.round(img.height * scale);
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      URL.revokeObjectURL(img.src);
      resolve(canvas.toDataURL('image/jpeg', 0.85));
    };
    img.onerror = () => reject(new Error('Bild konnte nicht gelesen werden'));
    img.src = URL.createObjectURL(file);
  });
}

// Video prüfen: nicht zu groß und vom Browser abspielbar.
function readVideo(file) {
  if (file.size > VIDEO_MAX_MB * 1024 * 1024) {
    return Promise.reject(new Error(`Das Video ist größer als ${VIDEO_MAX_MB} MB. Bitte kürzen oder kleiner speichern.`));
  }
  return new Promise((resolve, reject) => {
    const video = document.createElement('video');
    const url = URL.createObjectURL(file);
    video.preload = 'metadata';
    video.onloadedmetadata = () => { URL.revokeObjectURL(url); resolve(new Blob([file], { type: file.type })); };
    video.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Dieses Videoformat kann der Browser nicht abspielen. Am sichersten ist MP4.')); };
    video.src = url;
  });
}

function renderClue(clue, row) {
  const wrap = el('div', { className: 'clue' });
  const q = el('textarea', { value: clue.q, placeholder: 'Frage', oninput: () => { clue.q = q.value; scheduleSave(); } });
  const a = el('input', { type: 'text', value: clue.a, placeholder: 'Lösung', oninput: () => { clue.a = a.value; scheduleSave(); } });
  const mediaRow = el('div', { className: 'row' });

  // Pro Feld entweder ein Bild oder ein Video.
  function renderMedia() {
    mediaRow.replaceChildren();
    const remove = label => el('button', { className: 'small', textContent: label, onclick: () => {
      clue.img = '';
      delete clue.video;
      renderMedia();
      scheduleSave();
    } });
    if (clue.img) {
      mediaRow.append(el('img', { src: clue.img, alt: 'Bild zur Frage' }), remove('Bild entfernen'));
    } else if (clue.video) {
      mediaRow.append(el('video', { src: mediaUrl(clue.video), controls: true, muted: true, preload: 'metadata' }), remove('Video entfernen'));
    } else {
      const input = el('input', { type: 'file', accept: 'image/*,video/*' });
      input.onchange = async () => {
        const file = input.files[0];
        if (!file) return;
        try {
          if (file.type.startsWith('video/')) clue.video = await readVideo(file);
          else clue.img = await readImage(file);
          renderMedia();
          scheduleSave();
        } catch (e) {
          input.value = '';
          setStatus(e.message, true);
        }
      };
      mediaRow.append(el('label', { textContent: 'Bild oder Video: ' }, [input]));
    }
  }
  renderMedia();

  wrap.append(el('strong', { textContent: clueValue(quiz, board, row) + ' Punkte' }), q, mediaRow, a);
  return wrap;
}

function render() {
  $('tab0').disabled = board === 0;
  $('tab1').disabled = board === 1;
  $('boardTitle').textContent = board === 0 ? 'Board 1' : 'Board 2 (doppelte Punkte)';
  renderValues();
  const cats = quiz.boards[board].categories;
  $('categories').replaceChildren(...cats.map((cat, ci) => {
    const name = el('input', { type: 'text', value: cat.name, placeholder: 'Name der Kategorie',
      oninput: () => { cat.name = name.value; scheduleSave(); } });
    const remove = el('button', { className: 'small', textContent: 'Kategorie löschen', disabled: cats.length <= 1, onclick: () => {
      if (!confirm(`Kategorie „${cat.name || ci + 1}“ mit allen Fragen löschen?`)) return;
      cats.splice(ci, 1);
      render();
      scheduleSave();
    } });
    return el('fieldset', { className: 'panel' }, [
      el('legend', { textContent: 'Kategorie ' + (ci + 1) }),
      el('div', { className: 'row' }, [name, remove]),
      ...cat.clues.map(renderClue),
    ]);
  }));
  $('addCategory').disabled = cats.length >= MAX_CATEGORIES;
}

// Punkte pro Zeile: auf Board 1 frei wählbar, auf Board 2 fest.
function renderValues() {
  const values = quiz.boards[board].values;
  if (board === 1) {
    $('values').replaceChildren(el('span', { className: 'muted', textContent: `Punkte pro Zeile: ${values.join(' · ')}` }));
    return;
  }
  $('values').replaceChildren(el('span', { className: 'muted', textContent: 'Punkte pro Zeile:' }), ...values.map((v, row) => {
    const input = el('input', { type: 'number', min: 10, step: 10, value: v, required: true, attrs: { 'aria-label': `Punkte Zeile ${row + 1}` } });
    input.onchange = () => {
      const n = Math.round(Number(input.value) / 10) * 10;
      if (!(n >= 10)) { input.value = values[row]; return setStatus('Punkte müssen mindestens 10 sein.', true); }
      values[row] = n;
      input.value = n;
      document.querySelectorAll('#categories .clue strong').forEach((label, i) => {
        if (i % values.length === row) label.textContent = n + ' Punkte';
      });
      scheduleSave();
    };
    return input;
  }));
}

$('tab0').onclick = () => { board = 0; render(); };
$('tab1').onclick = () => { board = 1; render(); };
$('addCategory').onclick = () => {
  quiz.boards[board].categories.push(emptyCategory(quiz.boards[board].values.length));
  render();
  scheduleSave();
};

// Videos stecken in der Exportdatei als Text (data-URL), damit alles in einer Datei bleibt.
function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function mapVideos(q, convert) {
  for (const b of q.boards) for (const c of b.categories) for (const clue of c.clues) {
    if (clue.video) clue.video = await convert(clue.video);
  }
  return q;
}

$('export').onclick = async () => {
  setStatus('Exportiere …');
  const data = await mapVideos(structuredClone(quiz), blobToDataUrl);
  const blob = new Blob([JSON.stringify(data)], { type: 'application/json' });
  setStatus('Exportiert');
  const a = el('a', { href: URL.createObjectURL(blob), download: 'quiz.json' });
  a.click();
  URL.revokeObjectURL(a.href);
};

$('import').onchange = async () => {
  const file = $('import').files[0];
  $('import').value = '';
  if (!file) return;
  let data;
  try {
    data = JSON.parse(await file.text());
  } catch {
    return setStatus('Die Datei ist keine Quiz-Datei.', true);
  }
  if (!isValidQuiz(data)) return setStatus('Die Datei ist keine Quiz-Datei.', true);
  if (!confirm('Alle aktuellen Fragen durch die Datei ersetzen?')) return;
  quiz = await mapVideos(upgradeQuiz(data), v => typeof v === 'string' ? fetch(v).then(r => r.blob()) : v);
  board = 0;
  render();
  await saveQuiz(quiz);
  setStatus('Importiert');
};

$('changePassword').onclick = () => setPassword('change');

unlock().then(loadQuiz).then(q => { quiz = q; render(); });
