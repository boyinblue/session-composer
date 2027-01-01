// 시험용 진입점: 파일 대화상자만 가짜로 바꾸고 실제 앱을 그대로 실행한다
const { app, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const dir = process.env.E2E_DIR;
app.setPath('userData', path.join(dir, 'profile'));
dialog.showSaveDialog = async (_w, o) => ({ canceled: false, filePath: path.join(dir, `out.${o.filters[0].extensions[0]}`) });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [path.join(dir, 'out.scomp')] });
let asked = 0;
dialog.showMessageBox = async () => { // answer 파일이 있으면 그 번호의 단추를 누른 것으로 친다
  fs.writeFileSync(path.join(dir, 'asked'), String(++asked));
  const f = path.join(dir, 'answer'); return { response: fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 1 };
};
if (process.env.E2E_UPDATE_URL) { // 업데이트 시험: 시험용 서버를 보게 하고, 설치 프로그램 실행만 기록으로 바꾼다
  const { autoUpdater } = require('electron-updater'), yml = path.join(dir, 'app-update.yml');
  fs.writeFileSync(yml, `provider: generic\nurl: ${process.env.E2E_UPDATE_URL}\nupdaterCacheDirName: e2e-updater\n`);
  autoUpdater.forceDevUpdateConfig = true; autoUpdater.updateConfigPath = yml;
  autoUpdater.quitAndInstall = (...a) => fs.writeFileSync(path.join(dir, 'installed'), JSON.stringify(a));
  app.on('will-quit', () => { autoUpdater.autoInstallOnAppQuit = false; });
}
// 사용자의 실제 마우스가 시험에 끼어들지 않게 한다
app.on('browser-window-created', (_e, w) => w.setIgnoreMouseEvents(true));
require('../../electron/main.cjs');
