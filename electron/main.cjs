const { app, BrowserWindow, Menu, dialog, ipcMain, net, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createUpdater } = require('./updater.cjs');

const ROOT = path.join(__dirname, '..', 'dist');
const SONG_FILTER = [{ name: '세션 작곡기 곡', extensions: ['scomp'] }];
let win = null, currentPath = null, openedPath = null, dirty = false, allowClose = false;

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true } }]);

const safeName = (s) => String(s || '제목 없음').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/[. ]+$/, '').slice(0, 80) || '제목 없음';

// 저장 도중 꺼져도 원본이 깨지지 않게 임시 파일에 쓴 뒤 바꾼다
async function writeSafely(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  try { await fs.writeFile(tmp, data); await fs.rename(tmp, file); }
  catch (e) { await fs.rm(tmp, { force: true }).catch(() => {}); throw e; }
}
const handle = (name, fn) => ipcMain.handle(name, async (_e, arg) => {
  try { return await fn(arg); } catch (e) { return { error: e.code === 'EPERM' || e.code === 'EACCES' ? '이 위치에 접근할 권한이 없습니다. 다른 폴더를 골라 주세요.' : e.message }; }
});

const askDirty = async () => (await dialog.showMessageBox(win, {
  type: 'question', message: '저장하지 않은 변경 내용이 있습니다.', detail: '저장할까요?', buttons: ['저장', '저장 안 함', '취소'], defaultId: 0, cancelId: 2, noLink: true,
})).response;

handle('open', async () => {
  const r = await dialog.showOpenDialog(win, { filters: SONG_FILTER, properties: ['openFile'] });
  if (r.canceled) return null;
  const text = await fs.readFile(r.filePaths[0], 'utf8');
  openedPath = r.filePaths[0];
  return { text, name: path.basename(r.filePaths[0]) };
});
handle('save', async ({ text, title, saveAs }) => {
  let file = currentPath;
  if (!file || saveAs) {
    const r = await dialog.showSaveDialog(win, { filters: SONG_FILTER, defaultPath: file ?? path.join(app.getPath('documents'), `${safeName(title)}.scomp`) });
    if (r.canceled) return null;
    file = r.filePath;
  }
  await writeSafely(file, text);
  currentPath = file;
  return { name: path.basename(file) };
});
handle('export', async ({ kind, bytes, title }) => {
  const ext = kind === 'midi' ? 'mid' : 'wav';
  const r = await dialog.showSaveDialog(win, { filters: [{ name: kind === 'midi' ? 'MIDI 파일' : 'WAV 오디오', extensions: [ext] }], defaultPath: path.join(app.getPath('music'), `${safeName(title)}.${ext}`) });
  if (r.canceled) return null;
  await writeSafely(r.filePath, bytes);
  return { name: path.basename(r.filePath) };
});
// 새 곡을 만들거나 파일을 연 뒤, 다음 저장이 갈 위치를 바꾼다
handle('adopt', async (opened) => { currentPath = opened ? openedPath : null; });
handle('confirm-discard', async () => (dirty ? ['save', 'discard', 'cancel'][await askDirty()] : 'discard'));
ipcMain.on('dirty', (_e, v) => { dirty = !!v; });
ipcMain.on('close-now', () => { allowClose = true; win?.close(); });

const updater = createUpdater((state) => { if (win && !win.isDestroyed()) win.webContents.send('update-state', state); });
handle('app-version', () => app.getVersion());
ipcMain.on('update-start', () => updater.start());
ipcMain.on('update-check', () => updater.check(true));
// 저장 여부는 화면에서 이미 물었으므로 여기서는 바로 닫는다
handle('update-install', () => { allowClose = true; const ok = updater.install(); if (!ok) allowClose = false; return ok; });

function createWindow() {
  win = new BrowserWindow({
    width: 1400, height: 880, minWidth: 1000, minHeight: 640, backgroundColor: '#17191f', title: '세션 작곡기', show: false,
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, sandbox: true, nodeIntegration: false, backgroundThrottling: false, autoplayPolicy: 'no-user-gesture-required' },
  });
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', async (e) => {
    if (allowClose || !dirty) return;
    e.preventDefault();
    const answer = await askDirty();
    if (answer === 0) win.webContents.send('save-and-close');
    if (answer === 1) { allowClose = true; win.close(); }
  });
  win.loadURL('app://composer/index.html');
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  protocol.handle('app', (req) => {
    const file = path.join(ROOT, path.normalize(decodeURIComponent(new URL(req.url).pathname)));
    if (!file.startsWith(ROOT + path.sep)) return new Response('not found', { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  createWindow();
});
app.on('window-all-closed', () => app.quit());
