import { DRUM_KITS, GROUPS, INSTRUMENTS } from './gm.js';
import * as M from './model.js';
import { createEngine, loadSoundBank } from './engine.js';
import { encodeMidi } from './export.js';
import { Player } from './player.js';
import { Roll } from './roll.js';
import { SAMPLES } from './samples.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const n = Object.assign(document.createElement(tag), props); n.append(...kids); return n; };

let project = M.createProject(), selectedId = project.tracks[0].id;
let engine = null, player = null, clipboard = null, fileName = null, exporting = false;
let history = [M.serializeProject(project)], cursor = 0, savedText = history[0];
const track = () => project.tracks.find((t) => t.id === selectedId) ?? null;

function status(text, error = false) { $('status').textContent = text; $('status').classList.toggle('error', error); }

// ── 변경과 실행 취소 ──
/** 화면과 소리에 즉시 반영한다. 기록은 commit이 남긴다. */
function changed() { player?.refresh(); roll.draw(); drawLanes(); syncLoop(); }
function commit() {
  const text = M.serializeProject(project);
  if (text !== history[cursor]) {
    history = history.slice(Math.max(0, cursor - 199), cursor + 1); history.push(text); cursor = history.length - 1;
  }
  syncState();
}
function travel(step) {
  if (!history[cursor + step]) return;
  cursor += step;
  const index = project.tracks.findIndex((t) => t.id === selectedId);
  const count = project.tracks.length;
  replaceProject(M.parseProject(history[cursor]), index);
  if (project.tracks.length !== count) roll.focusTrack();
}
function replaceProject(next, index = 0) {
  const names = new Map(project.tracks.map((t) => [t.channel, t.program]));
  project = next;
  selectedId = (project.tracks[index] ?? project.tracks.at(-1))?.id ?? null;
  if (player) {
    for (const t of project.tracks) if (names.get(t.channel) !== t.program) engine.synth.programChange(t.channel, t.program);
    M.applyMixer(engine.synth, project);
    if (player.position > M.songTicks(project)) player.seek(0);
  }
  roll.selection.clear(); refreshAll(); syncState();
}
function resetTo(next, name) {
  player?.stop(); if (player) player.position = 0;
  replaceProject(next); roll.focusTrack();
  history = [M.serializeProject(project)]; cursor = 0; savedText = history[0]; fileName = name;
  $('scroller').scrollLeft = 0; syncState();
}
function syncState() {
  const dirty = history[cursor] !== savedText;
  $('undo').disabled = cursor === 0; $('redo').disabled = cursor === history.length - 1;
  document.title = `${dirty ? '● ' : ''}${fileName ?? project.title} - 세션 작곡기`;
  window.files.setDirty(dirty);
}
function syncLoop() { $('loop').setAttribute('aria-pressed', project.loop.on); }
function refreshAll() {
  $('title').value = project.title; $('bpm').value = project.bpm; $('beats').value = project.beatsPerBar; $('bars').value = project.bars;
  syncLoop(); renderTracks(); syncTools(); player?.refresh(); roll.layout();
}

// ── 세션 목록 ──
function instrumentSelect(t) {
  const s = el('select', { title: '악기' });
  s.setAttribute('aria-label', `${t.name} 악기`);
  if (t.drum) for (const [k, name] of Object.entries(DRUM_KITS)) s.append(new Option(name, k));
  else GROUPS.forEach(([group, names], g) => { const o = el('optgroup', { label: group }); names.forEach((n, i) => o.append(new Option(n, g * 8 + i))); s.append(o); });
  s.value = t.program;
  s.onchange = () => { t.program = +s.value; engine?.synth.programChange(t.channel, t.program); select(t.id); preview(t.drum ? 38 : 60); commit(); };
  return s;
}
function toggle(t, key, label, title) {
  const b = el('button', { textContent: label, title, className: key });
  b.setAttribute('aria-pressed', t[key]); b.setAttribute('aria-label', `${t.name} ${title}`);
  b.onclick = (e) => { e.stopPropagation(); t[key] = !t[key]; b.setAttribute('aria-pressed', t[key]); mixer(); drawLanes(); commit(); };
  return b;
}
function renderTracks() {
  const keep = $('tracks').scrollTop;
  $('tracks').replaceChildren(...project.tracks.map((t) => {
    const name = el('input', { className: 'name', value: t.name, maxLength: 60, spellcheck: false });
    name.setAttribute('aria-label', '세션 이름');
    name.onchange = () => { t.name = name.value.trim() || (t.drum ? '드럼' : INSTRUMENTS[t.program]); name.value = t.name; syncTools(); commit(); };
    const vol = el('input', { type: 'range', min: 0, max: 127, value: t.volume });
    vol.oninput = () => { t.volume = +vol.value; mixer(); }; vol.onchange = commit;
    const del = el('button', { textContent: '×', title: '세션 삭제' });
    del.setAttribute('aria-label', `${t.name} 세션 삭제`);
    del.onclick = (e) => { e.stopPropagation(); removeTrack(t); };
    const head = el('div', { className: 'head' }, name, toggle(t, 'mute', 'M', '음소거'), toggle(t, 'solo', 'S', '이 세션만 듣기'), del, instrumentSelect(t), el('label', { className: 'vol' }, '음량', vol));
    const lane = el('canvas');
    lane.onclick = (e) => seek(Math.floor((e.offsetX / lane.clientWidth) * project.bars) * M.barTicks(project));
    const row = el('div', { className: `track${t.id === selectedId ? ' selected' : ''}` }, head, lane);
    row.dataset.id = t.id; row.style.setProperty('--c', t.color);
    row.addEventListener('pointerdown', () => select(t.id));
    return row;
  }));
  $('tracks').scrollTop = keep;
  $('addTrack').disabled = project.tracks.length >= M.MAX_TRACKS;
  drawLanes();
}
function drawLanes() {
  const end = M.songTicks(project);
  for (const row of $('tracks').children) {
    const t = project.tracks.find((x) => x.id === +row.dataset.id), c = row.querySelector('canvas'), W = c.clientWidth, H = c.clientHeight;
    if (!t || !W) continue;
    const r = devicePixelRatio; if (c.width !== Math.round(W * r)) { c.width = Math.round(W * r); c.height = Math.round(H * r); }
    const g = c.getContext('2d'); g.setTransform(r, 0, 0, r, 0, 0); g.clearRect(0, 0, W, H);
    const every = Math.max(1, Math.ceil(8 / (W / project.bars)));
    for (let b = 0; b <= project.bars; b += every) { g.fillStyle = b % 4 ? '#ffffff12' : '#ffffff2b'; g.fillRect(Math.round((b / project.bars) * W), 0, 1, H); }
    if (project.loop.on) { g.fillStyle = '#e5b93c14'; g.fillRect((project.loop.start / end) * W, 0, ((project.loop.end - project.loop.start) / end) * W, H); }
    let lo = 127, hi = 0; for (const n of t.notes) { lo = Math.min(lo, n.pitch); hi = Math.max(hi, n.pitch); }
    const span = Math.max(12, hi - lo), mid = (lo + hi) / 2;
    g.globalAlpha = M.isAudible(project, t) ? 1 : 0.28; g.fillStyle = t.color;
    for (const n of t.notes) g.fillRect((n.start / end) * W, H / 2 - ((n.pitch - mid) / span) * (H - 14) - 1.5, Math.max(1.5, (n.len / end) * W - 0.5), 3);
    g.globalAlpha = 1; g.fillStyle = '#ff5566'; g.fillRect(((player?.currentTick() ?? 0) / end) * W, 0, 1.5, H);
  }
}
function select(id) {
  if (id === selectedId) return;
  selectedId = id;
  for (const r of $('tracks').children) r.classList.toggle('selected', +r.dataset.id === id);
  syncTools(); roll.focusTrack();
}
function syncTools() {
  const t = track();
  $('selName').textContent = t?.name ?? '세션 없음'; $('selName').style.color = t?.color ?? '';
  for (const k of ['pan', 'reverb']) { $(k).disabled = !t; if (t) $(k).value = t[k]; }
}
function mixer() { if (engine) M.applyMixer(engine.synth, project); }
function preview(pitch, vel) { const t = track(); if (engine && t) { engine.resume(); engine.preview(t.channel, pitch, vel); } }

function addTrack(program, drum) {
  const t = M.createTrack(project, { program, drum, name: drum ? '드럼' : INSTRUMENTS[program] });
  if (!t) { status(drum ? '드럼 세션은 한 곡에 하나만 넣을 수 있습니다.' : '세션을 더 넣을 수 없습니다. 드럼을 뺀 악기는 15개까지입니다.', true); return; }
  selectedId = t.id; engine?.synth.programChange(t.channel, program); mixer();
  renderTracks(); syncTools(); roll.focusTrack(); player?.refresh(); commit(); preview(drum ? 38 : 60);
  $('tracks').lastElementChild.scrollIntoView({ block: 'nearest' });
  status(`${t.name} 세션을 추가했습니다.`);
}
function removeTrack(t) {
  const i = project.tracks.indexOf(t);
  project.tracks.splice(i, 1);
  engine?.synth.controllerChange(t.channel, 7, 0);
  if (selectedId === t.id) selectedId = (project.tracks[i] ?? project.tracks[i - 1])?.id ?? null;
  mixer(); renderTracks(); syncTools(); roll.focusTrack(); player?.refresh(); commit();
  status(`${t.name} 세션을 삭제했습니다. Ctrl+Z로 되돌릴 수 있습니다.`);
}
function openPicker() {
  const button = (name, fn) => { const b = el('button', { textContent: name }); b.onclick = () => { $('picker').close(); fn(); }; return b; };
  const rows = GROUPS.map(([group, names], g) => el('div', { className: 'family' }, el('span', { textContent: group }), el('div', {}, ...names.map((n, i) => button(n, () => addTrack(g * 8 + i, false))))));
  const drums = Object.entries(DRUM_KITS).map(([k, n]) => button(n, () => addTrack(+k, true)));
  if (project.tracks.some((t) => t.drum)) drums.forEach((b) => { b.disabled = true; b.title = '드럼 세션은 한 곡에 하나만 넣을 수 있습니다.'; });
  rows.unshift(el('div', { className: 'family' }, el('span', { textContent: '드럼' }), el('div', {}, ...drums)));
  $('pickerBody').replaceChildren(...rows); $('picker').showModal();
}
function openSamples() {
  $('samplesBody').replaceChildren(...SAMPLES.map((s) => {
    const song = s.make(), sec = Math.round(M.songTicks(song) * M.tickSeconds(song));
    const b = el('button', {}, el('strong', { textContent: s.title }), el('small', { textContent: `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}` }), el('small', { textContent: s.about }));
    b.onclick = () => { $('samples').close(); startNew(s.make, `샘플 곡 ‘${s.title}’입니다. Space를 눌러 들어 보세요.`); };
    return b;
  }));
  $('samples').showModal();
}

// ── 재생 ──
function showPlaying() {
  const on = !!player?.playing;
  $('playText').textContent = on ? '정지' : '재생';
  $('playIcon').setAttribute('d', on ? 'M3 3h10v10H3z' : 'M4 2.5v11L13 8z');
}
function togglePlay() {
  if (!player) return;
  engine.resume();
  player.playing ? player.stop() : player.play();
  showPlaying(); paintPosition();
}
function seek(tick) { player?.seek(tick); paintPosition(); }
function paintPosition() {
  const tick = player?.currentTick() ?? 0, bar = M.barTicks(project);
  $('position').textContent = `${Math.floor(tick / bar) + 1}마디 ${Math.floor((tick % bar) / M.PPQ) + 1}박`;
  roll.draw(); drawLanes();
}
(function frame() { if (player?.playing) { roll.follow(); paintPosition(); } requestAnimationFrame(frame); })();

// ── 편집 명령 ──
function copy() {
  const s = roll.selected(); if (!s.length) return false;
  const start = Math.min(...s.map((n) => n.start));
  clipboard = { notes: s.map((n) => ({ ...n, start: n.start - start })), span: Math.max(...s.map((n) => n.start + n.len)) - start };
  status(`음 ${s.length}개를 복사했습니다.`);
  return true;
}
function insert(notes, at) {
  const t = track(); if (!t || !notes.length) return;
  const need = Math.ceil(Math.max(...notes.map((n) => at + n.start + n.len)) / M.barTicks(project));
  if (need > 400) { status('곡은 400마디까지 만들 수 있습니다.', true); return; }
  if (need > project.bars) { project.bars = need; $('bars').value = need; status(`자리가 모자라 곡을 ${need}마디로 늘렸습니다.`); }
  const [lo, hi] = roll.range;
  const added = notes.filter((n) => n.pitch >= lo && n.pitch <= hi).map((n) => ({ ...n, id: M.newId(), start: at + n.start }));
  t.notes.push(...added); roll.selection = new Set(added.map((n) => n.id));
  roll.layout(); changed(); commit();
}
const paste = () => clipboard && insert(clipboard.notes, Math.round((player?.currentTick() ?? 0) / roll.grid) * roll.grid);
/** 고른 음을 바로 뒤에 이어 붙인다. 간격은 박 단위로 맞춘다. */
function duplicate() {
  const s = roll.selected(); if (!s.length) return;
  const start = Math.min(...s.map((n) => n.start)), end = Math.max(...s.map((n) => n.start + n.len));
  const from = Math.floor(start / M.PPQ) * M.PPQ, span = Math.ceil((end - from) / M.PPQ) * M.PPQ;
  insert(s.map((n) => ({ ...n })), span);
}
/** 곡 길이를 바꾸고 밖으로 나간 음을 정리한다 */
function resizeSong(fn) {
  fn();
  const end = M.songTicks(project); let cut = 0;
  for (const t of project.tracks) {
    const before = t.notes.length;
    t.notes = t.notes.filter((n) => n.start < end); cut += before - t.notes.length;
    for (const n of t.notes) n.len = Math.min(n.len, end - n.start);
  }
  const l = project.loop; l.end = Math.min(l.end, end); if (l.start >= l.end) { l.start = 0; l.end = end; }
  if (player && player.currentTick() >= end) player.seek(0);
  roll.layout(); changed(); commit(); paintPosition();
  if (cut) status(`곡 끝을 벗어난 음 ${cut}개를 지웠습니다. Ctrl+Z로 되돌릴 수 있습니다.`);
}
const number = (input, apply) => { input.onchange = () => { const v = Math.round(Number(input.value)); if (input.value && Number.isFinite(v)) apply(Math.min(+input.max, Math.max(+input.min, v))); refreshAll(); }; };

// ── 파일 ──
async function guarded(fn) { try { await fn(); } catch (e) { status(e.message || String(e), true); } }
const unwrap = (r) => { if (r?.error) throw new Error(r.error); return r; };
async function save(saveAs = false) {
  document.activeElement?.blur?.(); // 입력 중인 값을 먼저 반영한다
  const text = M.serializeProject(project), r = unwrap(await window.files.save(text, project.title, saveAs));
  if (!r) return false;
  savedText = text; fileName = r.name; syncState(); status(`${r.name}에 저장했습니다.`);
  return true;
}
/** 지금 곡을 닫아도 되는지 묻는다 */
async function mayLeave() {
  document.activeElement?.blur?.();
  const answer = unwrap(await window.files.confirmDiscard());
  return answer === 'discard' || (answer === 'save' && (await save()));
}
const startNew = (make, message) => guarded(async () => { if (!(await mayLeave())) return; unwrap(await window.files.adopt(false)); resetTo(make(), null); status(message); });
const openFile = () => guarded(async () => {
  if (!(await mayLeave())) return;
  const r = unwrap(await window.files.open()); if (!r) return;
  const next = M.parseProject(r.text);
  unwrap(await window.files.adopt(true)); resetTo(next, r.name); status(`${r.name}을(를) 열었습니다.`);
});
const hasNotes = () => { if (M.compileNotes(project, { audibleOnly: true }).length) return true; status('내보낼 음이 없습니다. 음을 먼저 그려 주세요.', true); return false; };
const exportMidi = () => guarded(async () => {
  if (!hasNotes()) return;
  const r = unwrap(await window.files.exportFile('midi', encodeMidi(project), project.title)); if (r) status(`${r.name}으로 내보냈습니다.`);
});
const exportWav = () => guarded(async () => {
  if (exporting || !hasNotes()) return;
  exporting = true; $('exportWav').disabled = true;
  const title = project.title;
  const worker = new Worker(new URL('./render-worker.js', import.meta.url), { type: 'module' });
  try {
    const soundBank = await loadSoundBank();
    const wav = await new Promise((resolve, reject) => {
      worker.onmessage = ({ data }) => { if (data.type === 'progress') status(`WAV를 만드는 중입니다… ${data.value}%`); else if (data.type === 'done') resolve(data.wav); else reject(new Error(`WAV를 만들지 못했습니다: ${data.message}`)); };
      worker.onerror = (e) => reject(new Error(`WAV를 만들지 못했습니다: ${e.message}`));
      worker.postMessage({ project: JSON.parse(JSON.stringify(project)), soundBank }, [soundBank]);
    });
    const r = unwrap(await window.files.exportFile('wav', wav, title)); status(r ? `${r.name}으로 내보냈습니다.` : 'WAV 내보내기를 취소했습니다.');
  } finally { worker.terminate(); exporting = false; $('exportWav').disabled = false; }
});

// ── 업데이트 ──
let version = '';
function showUpdate(s) {
  const button = $('updateCheck');
  button.disabled = s.kind === 'checking' || s.kind === 'downloading';
  button.textContent = s.kind === 'checking' ? '업데이트 확인 중…' : s.kind === 'downloading' ? `${s.version} 내려받는 중 ${s.percent}%` : `버전 ${version} · 업데이트 확인`;
  $('updateNotice').hidden = s.kind !== 'ready';
  if (s.kind === 'ready') $('updateText').textContent = `새 버전 ${s.version}이 준비되었습니다.`;
  // 저절로 확인했을 때는 새 버전이 있을 때만 알린다
  if (!s.manual) return;
  if (s.kind === 'checking') status('새 버전이 있는지 확인하는 중입니다…');
  if (s.kind === 'ready') status('새 버전을 내려받았습니다.');
  if (s.kind === 'latest') status('지금 쓰는 버전이 최신입니다.');
  if (s.kind === 'error') status('업데이트를 확인하거나 내려받지 못했습니다. 인터넷 연결을 확인한 뒤 다시 눌러 주세요.', true);
  if (s.kind === 'dev') status('설치한 프로그램에서만 업데이트를 확인할 수 있습니다.');
}
const installUpdate = () => guarded(async () => {
  if (exporting) { status('WAV를 만드는 중입니다. 끝난 뒤에 다시 시작해 주세요.', true); return; }
  if (!(await mayLeave())) return;
  player?.stop(); showPlaying();
  if (!unwrap(await window.updates.install())) status('업데이트를 설치하지 못했습니다. 다시 확인해 주세요.', true);
});

// ── 연결 ──
const roll = new Roll({
  canvas: $('roll'), scroller: $('scroller'), spacer: $('spacer'), getProject: () => project, getTrack: track,
  getTick: () => player?.currentTick() ?? 0, isPlaying: () => !!player?.playing, preview, seek, commit, changed,
});
roll.onZoom = (z) => { $('zoom').value = z; };

$('new').onclick = () => startNew(M.createProject, '새 곡을 만들었습니다.');
$('demo').onclick = openSamples; $('closeSamples').onclick = () => $('samples').close();
$('open').onclick = openFile;
$('save').onclick = () => guarded(() => save());
$('saveAs').onclick = () => guarded(() => save(true));
$('exportMidi').onclick = exportMidi; $('exportWav').onclick = exportWav;
$('play').onclick = togglePlay; $('rewind').onclick = () => seek(0);
const toggleLoop = () => { project.loop.on = !project.loop.on; changed(); commit(); };
$('loop').onclick = toggleLoop;
$('undo').onclick = () => travel(-1); $('redo').onclick = () => travel(1);
$('addTrack').onclick = openPicker; $('closePicker').onclick = () => $('picker').close();
$('title').onchange = () => { project.title = $('title').value.trim() || '제목 없음'; $('title').value = project.title; commit(); };
number($('bpm'), (v) => { project.bpm = v; commit(); });
number($('bars'), (v) => resizeSong(() => { project.bars = v; }));
$('beats').onchange = () => resizeSong(() => { project.beatsPerBar = +$('beats').value; });
$('grid').onchange = () => { roll.grid = +$('grid').value; roll.draw(); };
$('zoom').oninput = () => roll.setZoom(+$('zoom').value);
for (const k of ['pan', 'reverb']) { $(k).oninput = () => { track()[k] = +$(k).value; mixer(); }; $(k).onchange = commit; }
// 마우스로 쓴 뒤에는 초점을 놓아 Space와 방향키가 편집 화면으로 가게 한다
document.addEventListener('change', (e) => { if (e.target.matches('select, input[type=range]')) e.target.blur(); });
new ResizeObserver(drawLanes).observe($('tracks'));
$('updateCheck').onclick = () => window.updates.check();
$('updateNow').onclick = installUpdate;
$('updateLater').onclick = () => { $('updateNotice').hidden = true; status('프로그램을 끌 때 새 버전이 설치됩니다.'); };
window.updates.onState(showUpdate);
window.updates.version().then((v) => { version = v; showUpdate({ kind: 'idle' }); window.updates.start(); });
window.files.onSaveAndClose(() => guarded(async () => { if (await save()) window.files.closeNow(); }));

document.addEventListener('keydown', (e) => {
  if (document.querySelector('dialog[open]')) return;
  const typing = e.target.matches('input, select'), ctrl = e.ctrlKey || e.metaKey, key = e.key.toLowerCase();
  const run = (fn) => { e.preventDefault(); fn(); };
  if (ctrl && key === 's') return run(() => guarded(() => save(e.shiftKey)));
  if (ctrl && key === 'o') return run(openFile);
  if (ctrl && key === 'n') return run(() => $('new').click());
  if (typing) { if (e.key === 'Enter') e.target.blur(); return; }
  if (roll.drag) return;
  if (ctrl && e.code === 'KeyZ') return run(() => travel(e.shiftKey ? 1 : -1));
  if (ctrl && e.code === 'KeyY') return run(() => travel(1));
  if (ctrl && e.code === 'KeyC') return run(copy);
  if (ctrl && e.code === 'KeyX') return run(() => { if (copy()) { roll.remove(roll.selected()); commit(); } });
  if (ctrl && e.code === 'KeyV') return run(paste);
  if (ctrl && e.code === 'KeyD') return run(duplicate);
  if (ctrl && e.code === 'KeyA') return run(() => { roll.selection = new Set(track()?.notes.map((n) => n.id)); roll.draw(); });
  if (ctrl) return;
  if (e.code === 'Space') { if (e.target.matches('button:focus-visible')) return; return run(togglePlay); }
  if (e.code === 'KeyL') return run(toggleLoop);
  if (e.key === 'Home') return run(() => seek(0));
  if (e.key === 'Escape') return run(() => { roll.selection.clear(); roll.draw(); });
  if (e.key === 'Delete' || e.key === 'Backspace') return run(() => { roll.remove(roll.selected()); commit(); });
  if (roll.selection.size && e.key.startsWith('Arrow')) run(() => roll.nudge({ ArrowLeft: -roll.grid, ArrowRight: roll.grid }[e.key] ?? 0, ({ ArrowUp: 1, ArrowDown: -1 }[e.key] ?? 0) * (e.shiftKey ? 12 : 1)));
});

refreshAll(); roll.focusTrack(); syncState();
createEngine().then((ready) => {
  engine = ready;
  player = new Player({ synth: engine.synth, now: engine.now, silence: engine.silence, getProject: () => project });
  player.onEnd = () => { showPlaying(); paintPosition(); };
  M.applyPrograms(engine.synth, project); mixer(); player.refresh();
  $('play').disabled = false; $('exportWav').disabled = false;
  status('준비되었습니다. 빈칸을 클릭해 음을 그리거나 ‘샘플 곡’을 들어 보세요.');
}).catch((e) => status(`소리를 준비하지 못했습니다: ${e.message}`, true));
