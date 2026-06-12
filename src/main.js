import { initEditor2d } from './editor2d.js';
import { initScene3d, activate3d, deactivate3d } from './scene3d.js';
import {
  serialize, deserialize, clearProject, loadDemo, tryRestoreAutosave,
  undo, redo,
} from './state.js';

initEditor2d();
initScene3d();

// ---------- mode switching ----------

const btn2d = document.getElementById('mode-2d');
const btn3d = document.getElementById('mode-3d');

function setMode(mode) {
  const is3d = mode === '3d';
  btn2d.classList.toggle('active', !is3d);
  btn3d.classList.toggle('active', is3d);
  document.getElementById('view-2d').classList.toggle('active', !is3d);
  document.getElementById('view-3d').classList.toggle('active', is3d);
  if (is3d) activate3d();
  else deactivate3d();
  // canvases need a resize tick after becoming visible
  window.dispatchEvent(new Event('resize'));
}

btn2d.addEventListener('click', () => setMode('2d'));
btn3d.addEventListener('click', () => setMode('3d'));

// ---------- project actions ----------

document.getElementById('btn-new').addEventListener('click', () => {
  if (confirm('Start a new empty project? Unsaved work is kept in this browser only.')) {
    clearProject();
    setMode('2d');
  }
});

document.getElementById('btn-demo').addEventListener('click', async () => {
  await loadDemo();
  setMode('3d');
});

document.getElementById('btn-save').addEventListener('click', () => {
  const blob = new Blob([JSON.stringify(serialize(), null, 1)], { type: 'application/json' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `room-design-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
});

document.getElementById('load-input').addEventListener('change', async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    await deserialize(data);
    setMode('2d');
  } catch {
    alert('Could not read this file — is it a RoomDesign project (.json)?');
  }
});

// ---------- undo / redo ----------

window.addEventListener('keydown', e => {
  const tag = e.target.tagName;
  if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
  if (!(e.ctrlKey || e.metaKey)) return;
  const k = e.key.toLowerCase();
  if (k === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
  } else if (k === 'y') {
    e.preventDefault();
    redo();
  }
});

// ---------- startup ----------

tryRestoreAutosave();
