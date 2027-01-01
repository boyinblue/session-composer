// 자동 업데이트 시험: 내 컴퓨터 안의 가짜 배포 서버로 오류 → 최신 → 새 버전 → 설치 흐름을 확인한다
import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import electron from 'electron';

const dir = mkdtempSync(path.join(tmpdir(), 'composer-upd-')), shots = process.argv[2] ?? dir, port = 9348;
const setup = randomBytes(3e6), good = createHash('sha512').update(setup).digest('base64');
let feed = null, downloads = 0; // feed가 없으면 서버가 404를 준다
const server = createServer((q, s) => {
  if (q.url.startsWith('/latest.yml') && feed) return s.end(`version: ${feed.version}\nfiles:\n  - url: Setup.exe\n    sha512: ${feed.sha}\n    size: ${setup.length}\npath: Setup.exe\nsha512: ${feed.sha}\nreleaseDate: '2027-01-01T00:00:00.000Z'\n`);
  if (q.url.startsWith('/Setup.exe') && !q.url.includes('blockmap')) { downloads++; return s.end(setup); }
  s.statusCode = 404; s.end();
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const child = spawn(electron, ['--remote-debugging-port=' + port, path.resolve('test/e2e/main.cjs')], {
  env: { ...process.env, E2E_DIR: dir, LOCALAPPDATA: dir, E2E_UPDATE_URL: `http://127.0.0.1:${server.address().port}` }, stdio: 'ignore' });
const exited = new Promise((r) => child.on('exit', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const until = async (fn, what, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(50)) { try { const v = await fn(); if (v) return v; } catch {} } throw new Error(`시간 초과: ${what}`); };
const step = (s) => console.log('✔', s);
try {
  const target = await until(async () => (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find((t) => t.type === 'page' && t.url.startsWith('app:')), '창');
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((r) => { ws.onopen = r; });
  let id = 0; const wait = new Map();
  ws.onmessage = ({ data }) => { const m = JSON.parse(data); if (m.id) { wait.get(m.id)(m.result); wait.delete(m.id); } };
  const cdp = (method, params = {}) => new Promise((r) => { wait.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const js = async (expression) => { const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description); return r.result.value; };
  const text = (q) => js(`document.querySelector('${q}').textContent`), click = (q) => js(`document.querySelector('${q}').click()`);
  const hidden = () => js(`document.querySelector('#updateNotice').hidden`);
  const file = (n) => path.join(dir, n);

  await until(async () => (await text('#status')).startsWith('준비'), '음원 준비');
  await until(async () => (await text('#updateCheck')).includes('업데이트 확인') && !(await js(`document.querySelector('#updateCheck').disabled`)), '첫 확인');
  assert.ok((await text('#status')).startsWith('준비')); assert.ok(await hidden()); step('저절로 확인하다 실패하면 조용히 넘어간다');
  await click('#updateCheck'); await until(async () => (await text('#status')).includes('못했습니다'), '오류 안내'); step('직접 확인하다 실패하면 알린다');
  feed = { version: '0.0.1', sha: good };
  await click('#updateCheck'); await until(async () => (await text('#status')).includes('최신'), '최신 안내'); assert.equal(downloads, 0); step('낮은 버전은 받지 않는다');
  feed = { version: '98.0.0', sha: createHash('sha512').update('x').digest('base64') };
  await js(`document.querySelector('#status').textContent = ''`);
  await click('#updateCheck'); await until(async () => (await text('#status')).includes('못했습니다'), '손상 안내'); assert.ok(await hidden()); step('내용이 다른 설치 파일은 거부한다');
  feed = { version: '99.0.0', sha: good };
  await click('#updateCheck'); await until(async () => !(await hidden()), '준비 안내'); assert.match(await text('#updateText'), /99\.0\.0/); step('새 버전을 받고 알린다');
  await cdp('Emulation.setDeviceMetricsOverride', { width: 1000, height: 620, deviceScaleFactor: 1, mobile: false }); await sleep(300);
  writeFileSync(path.join(shots, 'update.png'), Buffer.from((await cdp('Page.captureScreenshot')).data, 'base64'));
  await click('#updateLater'); assert.ok(await hidden()); assert.match(await text('#status'), /끌 때/);
  await click('#updateCheck'); await until(async () => !(await hidden()), '다시 안내'); step('나중에를 고른 뒤에도 다시 부를 수 있다');
  await js(`{ const t = document.querySelector('#title'); t.value = '바꾼 제목'; t.dispatchEvent(new Event('change')); }`);
  writeFileSync(file('answer'), '2'); await click('#updateNow'); await until(() => existsSync(file('asked')), '저장 확인 창'); await sleep(300);
  assert.ok(!existsSync(file('installed'))); step('저장하지 않은 곡이 있으면 묻고, 취소하면 설치하지 않는다');
  writeFileSync(file('answer'), '0'); await click('#updateNow'); await until(() => existsSync(file('installed')), '설치');
  assert.equal(JSON.parse(readFileSync(file('out.scomp'), 'utf8')).title, '바꾼 제목'); assert.equal(readFileSync(file('installed'), 'utf8'), '[true,true]'); step('저장한 뒤 설치한다');
  cdp('Browser.close'); await Promise.race([exited, sleep(4000)]);
} catch (e) { console.error('✖', e.message); process.exitCode = 1; }
finally { server.close(); if (child.exitCode === null) { child.kill(); await exited; } await sleep(300); try { rmSync(dir, { recursive: true, force: true }); } catch {} }
