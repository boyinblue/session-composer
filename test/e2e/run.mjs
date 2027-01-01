import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import electron from 'electron';

const dir = mkdtempSync(path.join(tmpdir(), 'composer-e2e-')), shots = process.argv[2] ?? dir, port = 9347;
const child = spawn(electron, ['--remote-debugging-port=' + port, path.resolve('test/e2e/main.cjs')], { env: { ...process.env, E2E_DIR: dir }, stdio: ['ignore', 'ignore', 'pipe'] });
let stderr = ''; child.stderr.on('data', (d) => { stderr += d; });
const exited = new Promise((r) => child.on('exit', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(60)) { try { const v = await fn(); if (v) return v; } catch {} } throw new Error(`시간 초과: ${what}`); };
const errors = [];
try {
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('app:')), '창');
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) { const w = wait.get(m.id); wait.delete(m.id); m.error ? w[1](new Error(m.error.message)) : w[0](m.result); }
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
    if (m.method === 'Log.entryAdded' && m.params.entry.level === 'error') errors.push(m.params.entry.text);
  };
  const cdp = (method, params = {}) => new Promise((r, j) => { wait.set(++id, [r, j]); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  await cdp('Runtime.enable'); await cdp('Log.enable'); await cdp('Page.enable');
  // 스피커로 나가는 소리를 잴 수 있게 측정기를 끼우고 다시 연다
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: `{ const c = AudioNode.prototype.connect; AudioNode.prototype.connect = function (d, ...a) { if (d instanceof AudioDestinationNode) { const m = window.__meter = this.context.createAnalyser(); m.fftSize = 32768; c.call(this, m); } return c.call(this, d, ...a); }; }` });
  await cdp('Page.reload'); await sleep(300);
  const level = () => js(`(() => { const a = new Float32Array(32768); window.__meter.getFloatTimeDomainData(a); return Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length); })()`);
  const text = (q) => js(`document.querySelector('${q}').textContent`);
  const click = async (q) => { const [x, y] = await js(`(() => { const r = document.querySelector('${q}').getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await mouse(x, y); };
  const mouse = async (x, y, x2 = x, y2 = y, { button = 'left', modifiers = 0 } = {}) => {
    const s = (type, x, y) => cdp('Input.dispatchMouseEvent', { type, x, y, button, buttons: type === 'mouseReleased' ? 0 : button === 'left' ? 1 : 2, clickCount: 1, modifiers });
    await s('mousePressed', x, y); if (x2 !== x || y2 !== y) for (let i = 1; i <= 4; i++) await s('mouseMoved', x + ((x2 - x) * i) / 4, y + ((y2 - y) * i) / 4); await s('mouseReleased', x2, y2);
  };
  const key = async (code, k, vk, modifiers = 0) => { for (const type of ['rawKeyDown', 'keyUp']) await cdp('Input.dispatchKeyEvent', { type, code, key: k, windowsVirtualKeyCode: vk, modifiers }); };
  const shot = async (name) => writeFileSync(path.join(shots, name), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
  const saved = async () => { await js(`document.querySelector('#status').textContent=''`); await key('KeyS', 's', 83, 2); await until(async () => (await text('#status')).includes('저장했습니다'), '저장'); return JSON.parse(readFileSync(path.join(dir, 'out.scomp'), 'utf8')); };
  const step = (s) => console.log('✔', s);

  await until(async () => (await text('#status')).startsWith('준비'), '음원 준비'); step('음원 준비');
  const o = await js(`(() => { const r = document.querySelector('#roll').getBoundingClientRect(); return [r.x, r.y]; })()`);
  const at = (tick, row) => [o[0] + 104 + tick * 0.75, o[1] + 24 + row * 17 + 8];

  await mouse(...at(5, 4)); let p = await saved();
  assert.equal(p.tracks[0].notes.length, 1); const first = p.tracks[0].notes[0]; assert.equal(first.start, 0); assert.equal(first.len, 48); step('클릭으로 음 추가');
  await mouse(...at(20, 4), ...at(20 + 96, 6)); p = await saved();
  assert.deepEqual([p.tracks[0].notes[0].start, p.tracks[0].notes[0].pitch], [96, first.pitch - 2]); step('끌어서 이동');
  await mouse(...at(96 + 46, 6), ...at(96 + 90, 6)); p = await saved(); assert.equal(p.tracks[0].notes[0].len, 96); step('오른쪽 끝을 끌어 길이 변경');
  await key('KeyD', 'd', 68, 2); await key('ArrowUp', 'ArrowUp', 38); p = await saved();
  assert.deepEqual(p.tracks[0].notes.map((n) => [n.start, n.pitch]), [[96, first.pitch - 2], [192, first.pitch - 1]]); step('이어 붙이기와 방향키');
  await key('KeyZ', 'z', 90, 2); await key('KeyZ', 'z', 90, 2); assert.equal((await saved()).tracks[0].notes.length, 1);
  await key('KeyY', 'y', 89, 2); assert.equal((await saved()).tracks[0].notes.length, 2); step('실행 취소와 다시 실행');
  await mouse(...at(60, 2), ...at(400, 9), { modifiers: 8 }); await key('Delete', 'Delete', 46); assert.equal((await saved()).tracks[0].notes.length, 0); step('상자 선택과 삭제');
  await key('KeyZ', 'z', 90, 2); await mouse(...at(100, 6), ...at(100, 6), { button: 'right' }); assert.equal((await saved()).tracks[0].notes.length, 1); step('우클릭 삭제');

  await click('#addTrack'); await js(`[...document.querySelectorAll('#pickerBody button')].find((b) => b.textContent === '바이올린').click()`);
  p = await saved(); assert.equal(p.tracks.length, 5); assert.equal(p.tracks[4].program, 40); step('세션 추가');

  await click('#demo'); await sleep(150); await shot('samples.png'); await click('#samplesBody button'); await until(async () => (await text('#status')).startsWith('샘플'), '샘플 곡'); await sleep(3000); // 바이올린 미리듣기의 잔향이 사라질 때까지
  assert.ok(await level() < 1e-4, '정지 중에는 조용해야 한다');
  await key('Space', ' ', 32); await sleep(1500); const loud = await level(); assert.ok(loud > 0.003, `재생 음량 ${loud}`);
  assert.equal(await text('#playText'), '정지'); await shot('playing.png');
  await js(`document.querySelectorAll('.mute').forEach((b) => b.click())`); await sleep(1300); const muted = await level(); assert.ok(muted < loud / 20, `음소거 음량 ${muted}`);
  await js(`document.querySelectorAll('.mute').forEach((b) => b.click())`); await sleep(900); assert.ok(await level() > 0.003); step(`재생·음소거 (음량 ${loud.toFixed(3)} → ${muted.toFixed(5)})`);
  await key('Space', ' ', 32); await sleep(1300); assert.ok(await level() < 1e-3, '정지하면 조용해야 한다'); step('정지');

  await click('#exportWav'); await until(() => { try { return readFileSync(path.join(dir, 'out.wav')).length; } catch { return 0; } }, 'WAV', 40000);
  const wav = readFileSync(path.join(dir, 'out.wav')); assert.equal(wav.toString('latin1', 0, 4), 'RIFF'); assert.ok(wav.length > 3e6); step(`WAV 내보내기 (${(wav.length / 1e6).toFixed(1)}MB)`);
  await click('#exportMidi'); await until(() => { try { return readFileSync(path.join(dir, 'out.mid')).length; } catch { return 0; } }, 'MIDI'); step('MIDI 내보내기');

  const before = await saved(); await click('#new'); await until(async () => (await text('#status')).startsWith('새 곡'), '새 곡');
  await click('#open'); await until(async () => (await text('#status')).includes('열었습니다'), '열기');
  assert.equal(await js(`document.querySelector('#title').value`), before.title); assert.deepEqual(await saved(), before); step('새 곡, 다시 열기');
  await js(`(() => { const b = document.querySelector('#bars'); b.value = 2; b.dispatchEvent(new Event('change')); })()`);
  p = await saved(); assert.equal(p.bars, 2); assert.ok(p.tracks.every((t) => t.notes.every((n) => n.start + n.len <= 768))); await key('KeyZ', 'z', 90, 2); assert.deepEqual((await saved()).tracks, before.tracks); step('마디 줄이기와 되돌리기');
  await js(`document.querySelectorAll('.track')[3].dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))`); await sleep(150); await shot('drums.png');
  await click('#addTrack'); await sleep(150); await shot('picker.png'); await js(`document.querySelector('#closePicker').click()`);
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 620, deviceScaleFactor: 1, mobile: false }); await sleep(300); await shot('small.png');
  assert.deepEqual(errors, []); step('화면 오류 없음');
  cdp('Browser.close').catch(() => {}); await Promise.race([exited, sleep(4000)]);
} catch (e) { console.error('✖', e.message, '\n', errors.join('\n'), '\n', stderr.slice(-1500)); process.exitCode = 1; }
finally { if (child.exitCode === null) { child.kill(); await exited; } await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch {} }
