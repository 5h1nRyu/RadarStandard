const { app, BrowserWindow, ipcMain, dialog, protocol, net, Menu } = require('electron');
const path = require('node:path');
const fs = require('node:fs/promises');
const { pathToFileURL } = require('node:url');
const { randomUUID } = require('node:crypto');
const { render } = require('./output.cjs');
const url = 'radar://studio/index.html';
app.setName('RadarStandard');
protocol.registerSchemesAsPrivileged([
  {
    scheme: 'radar',
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);
let main,
  job,
  active,
  pending,
  dirty = false;
const history = [];
const user = (file) => path.join(app.getPath('userData'), file);
async function atomic(file, bytes) {
  const tmp = file + '.' + randomUUID() + '.tmp';
  try {
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
async function remember(file) {
  if (!file) return;
  const index = history.indexOf(file);
  if (index >= 0) history.splice(index, 1);
  history.unshift(file);
  history.splice(10);
  await atomic(user('recent.json'), JSON.stringify(history));
}
function windowFor(rendering) {
  const win = new BrowserWindow({
    width: rendering ? 1920 : 1460,
    height: rendering ? 1080 : 920,
    useContentSize: true,
    minWidth: 1050,
    minHeight: 660,
    show: !rendering,
    backgroundColor: '#10161e',
    webPreferences: {
      offscreen: rendering,
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      backgroundThrottling: false,
    },
  });
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  return win;
}
function handle(name, fn) {
  ipcMain.handle(name, (e, ...args) => {
    if (e.sender !== main.webContents) throw Error('无效的窗口');
    return fn(...args);
  });
}
handle('history', () => history);
handle('open', async (key) => {
  let file;
  if (key === 'startup') file = process.argv.slice(1).find((s) => /\.radar(tpl)?$/i.test(s));
  else if (key === 'recover') {
    file = user('backup.radar');
    try {
      await fs.access(file);
    } catch {
      throw Error('暂时没有自动备份');
    }
  } else if (/^recent:\d+$/.test(key)) file = history[Number(key.split(':')[1])];
  else
    file = (
      await dialog.showOpenDialog(main, {
        properties: ['openFile'],
        filters: [{ name: '工程与模板', extensions: ['radar', 'radartpl'] }],
      })
    ).filePaths[0];
  if (!file) return null;
  if ((await fs.stat(file)).size > 540 * 1024 * 1024) throw Error('工程文件过大');
  const bytes = await fs.readFile(file);
  pending = key === 'recover' || /\.radartpl$/i.test(file) ? undefined : file;
  return { bytes, path: file };
});
handle('save', async (bytes, name, mode) => {
  if (mode === 'accept' || mode === 'detach') {
    active = mode === 'accept' ? pending : undefined;
    await remember(active);
    return null;
  }
  if (mode === 'backup') {
    await atomic(user('backup.radar'), bytes);
    return null;
  }
  const ext = mode === 'template' ? 'radartpl' : 'radar';
  let file = mode === 'save' ? active : undefined;
  if (!file) {
    file = (
      await dialog.showSaveDialog(main, {
        defaultPath: name.replace(/[\\/:*?"<>|]/g, '_') + '.' + ext,
        filters: [{ name: 'RadarStandard', extensions: [ext] }],
      })
    ).filePath;
    if (!file) return null;
    if (!file.toLowerCase().endsWith('.' + ext)) file += '.' + ext;
  }
  await atomic(file, bytes);
  if (mode !== 'template') {
    active = file;
    await remember(file);
  }
  return file;
});
ipcMain.on('dirty', (e, v) => {
  if (e.sender === main.webContents) dirty = v;
});
ipcMain.on('control', (e, cmd) => {
  if (!job || e.sender !== main.webContents) return;
  if (cmd === 'cancel') job.cancel = true;
  if (cmd === 'pause') job.paused = !job.paused;
});
ipcMain.handle('source', (e) => {
  if (!job || e.sender !== job.window.webContents) throw Error('无效的导出请求');
  return job.bytes;
});
handle('export', async (bytes, opts) => {
  if (job) throw Error('已有导出任务');
  const output = opts.kind === 'video' ? 'mp4' : 'png';
  let file;
  if (['players', 'frames'].includes(opts.kind)) {
    const dir = (
      await dialog.showOpenDialog(main, { properties: ['openDirectory', 'createDirectory'] })
    ).filePaths[0];
    if (dir) file = await fs.mkdtemp(path.join(dir, 'RadarStandard-'));
  } else
    file = (
      await dialog.showSaveDialog(main, {
        defaultPath: 'RadarStandard.' + output,
        filters: [{ name: output, extensions: [output] }],
      })
    ).filePath;
  if (!file) return null;
  job = { window: windowFor(true), bytes };
  try {
    await job.window.loadURL(url + '?render');
    return await render(job, file, opts, (msg) => main.webContents.send('progress', msg));
  } finally {
    job.window.destroy();
    job = null;
  }
});
app.whenReady().then(async () => {
  const root = path.resolve(__dirname, '../dist');
  protocol.handle('radar', (req) => {
    const parsed = new URL(req.url);
    const file = path.resolve(root, '.' + decodeURIComponent(parsed.pathname));
    if (parsed.host !== 'studio' || !file.startsWith(root + path.sep))
      return new Response(null, { status: 403 });
    return net.fetch(pathToFileURL(file).href).then((response) => {
      const headers = new Headers(response.headers);
      headers.set(
        'Content-Security-Policy',
        "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob: data:; object-src 'none'; base-uri 'none'; frame-src 'none'",
      );
      return new Response(response.body, { status: response.status, headers });
    });
  });
  Menu.setApplicationMenu(null);
  try {
    const list = JSON.parse(await fs.readFile(user('recent.json'), 'utf8'));
    history.push(...list.filter((x) => typeof x === 'string').slice(0, 10));
  } catch {}
  main = windowFor(false);
  main.on('close', (e) => {
    if (job) {
      e.preventDefault();
      dialog.showMessageBoxSync(main, { message: '请先取消导出或等待完成。' });
      return;
    }
    if (
      dirty &&
      dialog.showMessageBoxSync(main, {
        message: '当前工程尚未保存，仍要退出吗？',
        buttons: ['返回编辑', '放弃修改'],
        cancelId: 0,
      }) !== 1
    )
      e.preventDefault();
  });
  await main.loadURL(url);
});
app.on('window-all-closed', () => app.quit());
