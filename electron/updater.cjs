// 자동 업데이트: 새 버전을 뒤에서 내려받고, 설치 시점은 화면에서 사용자가 정한다.
// '나중에'를 고르면 프로그램을 끌 때 설치된다(autoInstallOnAppQuit).
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

const CHECK_EVERY = 4 * 60 * 60 * 1000;

/** send(state)는 화면에 상태를 알린다. state: idle | checking | latest | downloading | ready | error */
function createUpdater(send) {
  const enabled = () => app.isPackaged || autoUpdater.forceDevUpdateConfig;
  let state = { kind: 'idle' }, manual = false;
  const set = (next) => { state = { ...next, manual }; send(state); };

  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.allowDowngrade = false;
  autoUpdater.logger = null;
  autoUpdater.on('update-not-available', () => set({ kind: 'latest' }));
  autoUpdater.on('update-available', (i) => set({ kind: 'downloading', version: i.version, percent: 0 }));
  autoUpdater.on('download-progress', (p) => set({ kind: 'downloading', version: state.version, percent: Math.floor(p.percent) }));
  autoUpdater.on('update-downloaded', (i) => set({ kind: 'ready', version: i.version }));
  autoUpdater.on('error', () => set({ kind: 'error' }));

  async function check(byUser = false) {
    if (!enabled()) { manual = byUser; set({ kind: 'dev' }); return; }
    // 이미 받았거나 받는 중이면 다시 시작하지 않고 지금 상태만 알린다
    if (['ready', 'downloading', 'checking'].includes(state.kind)) { manual = manual || byUser; set(state); return; }
    manual = byUser; set({ kind: 'checking' });
    try { await autoUpdater.checkForUpdates(); } catch { /* 'error' 사건에서 알린다 */ }
  }
  return {
    check,
    start() {
      if (!enabled()) return;
      check();
      setInterval(check, CHECK_EVERY).unref();
    },
    /** 설치 프로그램을 띄우고 앱을 끈다. 저장 확인은 부르는 쪽이 먼저 끝낸다. */
    install() {
      if (state.kind !== 'ready') return false;
      autoUpdater.quitAndInstall(true, true);
      return true;
    },
  };
}
module.exports = { createUpdater };
