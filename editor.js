const MAX_CATEGORIES = 6;
const IMAGE_MAX_SIDE = 1600;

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

function renderClue(clue, row) {
  const wrap = el('div', { className: 'clue' });
  const q = el('textarea', { value: clue.q, placeholder: 'Frage', oninput: () => { clue.q = q.value; scheduleSave(); } });
  const a = el('input', { type: 'text', value: clue.a, placeholder: 'Lösung', oninput: () => { clue.a = a.value; scheduleSave(); } });
  const imgRow = el('div', { className: 'row' });

  function renderImage() {
    imgRow.replaceChildren();
    if (clue.img) {
      imgRow.append(
        el('img', { src: clue.img, alt: 'Bild zur Frage' }),
        el('button', { className: 'small', textContent: 'Bild entfernen', onclick: () => { clue.img = ''; renderImage(); scheduleSave(); } }),
      );
    } else {
      const input = el('input', { type: 'file', accept: 'image/*' });
      input.onchange = async () => {
        if (!input.files[0]) return;
        try {
          clue.img = await readImage(input.files[0]);
          renderImage();
          scheduleSave();
        } catch (e) {
          setStatus(e.message, true);
        }
      };
      imgRow.append(el('label', { textContent: 'Bild: ' }, [input]));
    }
  }
  renderImage();

  wrap.append(el('strong', { textContent: clueValue(board, row) + ' Punkte' }), q, imgRow, a);
  return wrap;
}

function render() {
  $('tab0').disabled = board === 0;
  $('tab1').disabled = board === 1;
  $('boardTitle').textContent = board === 0 ? 'Board 1' : 'Board 2 (doppelte Punkte)';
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

$('tab0').onclick = () => { board = 0; render(); };
$('tab1').onclick = () => { board = 1; render(); };
$('addCategory').onclick = () => {
  quiz.boards[board].categories.push(emptyCategory());
  render();
  scheduleSave();
};

$('export').onclick = () => {
  const blob = new Blob([JSON.stringify(quiz)], { type: 'application/json' });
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
  quiz = data;
  board = 0;
  render();
  await saveQuiz(quiz);
  setStatus('Importiert');
};

loadQuiz().then(q => { quiz = q; render(); });
