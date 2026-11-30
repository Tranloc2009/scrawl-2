const { app, BrowserWindow, Menu, Tray, dialog, ipcMain, safeStorage, shell } = require('electron');
const { fork } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { once } = require('node:events');

app.setName('LOCALFIT Scout');
const profileFlag = app.commandLine.getSwitchValue('scout-profile');
if (profileFlag && path.isAbsolute(profileFlag)) app.setPath('userData', profileFlag);
const profile = app.getPath('userData');
const settingsPath = path.join(profile, 'connection.json');
const engineDir = app.isPackaged ? path.join(process.resourcesPath, 'engine') : path.join(__dirname, '..');
const node = app.isPackaged ? path.join(process.resourcesPath, 'node.exe') : (process.env.SCOUT_DESKTOP_NODE || 'node');

let dashboard;
let settings;
let engine;
let tray;
let origin;
let quitting = false;

function readSettings() {
  if (!fs.existsSync(settingsPath)) return {};
  return JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
}

function writeSettings(value) {
  fs.mkdirSync(profile, { recursive: true });
  const temporary = settingsPath + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(value), { mode: 0o600 });
  fs.renameSync(temporary, settingsPath);
}

function showDashboard() {
  dashboard.show();
  if (dashboard.isMinimized()) dashboard.restore();
  dashboard.focus();
}

function guardedWindow(options, allowed) {
  const window = new BrowserWindow({ ...options, webPreferences: {
    ...options.webPreferences, contextIsolation: true, nodeIntegration: false, sandbox: true,
  } });
  window.webContents.on('will-navigate', (event, url) => {
    if (!allowed(url)) event.preventDefault();
  });
  window.webContents.on('will-redirect', (event, url) => {
    if (!allowed(url)) event.preventDefault();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  return window;
}

function openSettings() {
  if (settings) return settings.focus();
  settings = guardedWindow({
    width: 520, height: 390, resizable: false, parent: dashboard, modal: true,
    autoHideMenuBar: true, title: 'Cài đặt LOCALFIT', webPreferences: { preload: path.join(__dirname, 'settings-preload.cjs') },
  }, () => false);
  settings.removeMenu();
  settings.on('closed', () => { settings = undefined; });
  void settings.loadFile(path.join(__dirname, 'settings.html'));
}

function validateConnection(address, key) {
  if (!address && !key) return '';
  const url = new URL(address);
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (!(url.protocol === 'https:' || (local && url.protocol === 'http:')) || url.username || url.password
      || url.pathname !== '/' || url.search || url.hash || key.length < 24 || key.length > 512) {
    throw new Error('Nhập URL gốc HTTPS và khóa gửi dài ít nhất 24 ký tự.');
  }
  return url.origin;
}

function startEngine() {
  const { address, encryptedKey, port } = readSettings();
  const key = encryptedKey ? safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')) : '';
  const child = fork(path.join(engineDir, app.isPackaged ? 'scout-engine.mjs' : 'server.ts'), [], {
    execPath: node, execArgv: app.isPackaged ? [] : ['--import', 'tsx'], cwd: engineDir, windowsHide: true, silent: true,
    env: { ...process.env, NODE_ENV: 'production', SCOUT_DESKTOP: '1', PORT: String(port || 0),
      SCOUT_DATA_DIR: path.join(profile, 'data'), SCOUT_DB_PATH: '', SCOUT_IMAGE_DIR: '', SCOUT_BACKUP_DIR: '', SCOUT_EXPORT_DIR: '',
      LOCALFIT_SCOUT_URL: address || '', LOCALFIT_SCOUT_IMPORT_KEY: key },
  });
  engine = child;
  const log = fs.createWriteStream(path.join(profile, 'engine.log'));
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  child.once('close', () => log.end());
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => { child.kill(); reject(new Error('Khởi động quá thời gian.')); }, 180_000);
    child.on('error', (error) => { clearTimeout(timeout); reject(error); });
    child.once('exit', () => {
      clearTimeout(timeout);
      reject(new Error('Scout dừng khi khởi động. Xem engine.log trong thư mục dữ liệu.'));
      if (engine === child && !quitting && origin) {
        origin = undefined;
        dialog.showErrorBox('LOCALFIT Scout', 'Scout đã dừng. Mở lại ứng dụng để tiếp tục.');
        app.quit();
      }
    });
    child.once('message', (message) => {
      clearTimeout(timeout);
      if (!Number.isInteger(message?.port)) return reject(new Error('Không xác định được cổng Scout.'));
      writeSettings({ ...readSettings(), port: message.port });
      origin = 'http://127.0.0.1:' + message.port;
      resolve(origin);
    });
  });
}

async function stopEngine() {
  const child = engine;
  engine = undefined;
  origin = undefined;
  if (!child || child.exitCode !== null || child.signalCode) return;
  const exited = once(child, 'exit');
  if (child.connected) child.disconnect();
  const timer = setTimeout(() => child.kill(), 3000);
  try { await exited; } finally { clearTimeout(timer); }
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (dashboard) showDashboard(); });
  app.on('window-all-closed', () => {});
  app.on('before-quit', (event) => {
    if (quitting) return;
    event.preventDefault();
    quitting = true;
    void stopEngine().finally(() => app.quit());
  });

  app.whenReady().then(async () => {
    fs.mkdirSync(profile, { recursive: true });
    dashboard = guardedWindow({ width: 1360, height: 900, minWidth: 880, minHeight: 640,
      title: 'LOCALFIT Scout', backgroundColor: '#f6f4ef', show: false },
    (url) => Boolean(origin && new URL(url).origin === origin));
    dashboard.webContents.on('page-title-updated', (event) => event.preventDefault());
    dashboard.on('close', (event) => {
      if (!quitting) { event.preventDefault(); dashboard.hide(); }
    });
    dashboard.once('ready-to-show', showDashboard);
    await dashboard.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(
      '<!doctype html><html lang="vi"><meta charset="utf-8"><title>LOCALFIT Scout</title>' +
      '<main style="font:16px Segoe UI,sans-serif;color:#345341;padding:48px">' +
      '<h1>LOCALFIT Scout</h1><p role="status">Đang khởi động Scout…</p></main></html>'));
    await startEngine();
    const actions = [
      { label: 'Mở Scout', click: showDashboard },
      { label: 'Cài đặt LOCALFIT', click: openSettings },
      { label: 'Mở thư mục dữ liệu', click: () => void shell.openPath(path.join(profile, 'data')) },
      { label: 'Thoát Scout', click: () => app.quit() },
    ];
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ label: 'Scout', submenu: actions }]));
    tray = new Tray(await app.getFileIcon(process.execPath));
    tray.setToolTip('LOCALFIT Scout');
    tray.setContextMenu(Menu.buildFromTemplate(actions));
    tray.on('double-click', showDashboard);

    ipcMain.handle('scout:settings', (event) => {
      if (event.sender !== settings?.webContents) throw new Error('Cửa sổ không hợp lệ.');
      const { address, encryptedKey } = readSettings();
      return { address: address || '', hasKey: Boolean(encryptedKey) };
    });
    ipcMain.handle('scout:save-settings', async (event, input) => {
      if (event.sender !== settings?.webContents) throw new Error('Cửa sổ không hợp lệ.');
      const previous = readSettings();
      const address = String(input.address || '').trim();
      const key = String(input.key || '').trim();
      const encryptedKey = key ? safeStorage.encryptString(key).toString('base64') : previous.encryptedKey;
      const savedKey = encryptedKey ? safeStorage.decryptString(Buffer.from(encryptedKey, 'base64')) : '';
      const nextAddress = validateConnection(address, address ? savedKey : key);
      if (!key && nextAddress && previous.address !== nextAddress) throw new Error('Nhập khóa gửi cho website mới.');
      writeSettings({ ...previous, address: nextAddress, encryptedKey: nextAddress ? encryptedKey : undefined });
      await stopEngine();
      try {
        await dashboard.loadURL(await startEngine());
      } catch (error) {
        await stopEngine();
        writeSettings(previous);
        await dashboard.loadURL(await startEngine());
        throw error;
      }
      settings?.close();
    });
    await dashboard.loadURL(origin);
  }).catch((error) => {
    dialog.showErrorBox('LOCALFIT Scout', String(error.message || error));
    app.quit();
  });
}
