const path = require('node:path');
const fs = require('node:fs/promises');
const { spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { setTimeout: delay } = require('node:timers/promises');

function encoder(file, quality) {
  const exe = path.join(
    process.resourcesPath,
    'ffmpeg' + (process.platform === 'win32' ? '.exe' : ''),
  );
  const child = spawn(
    exe,
    [
      '-hide_banner',
      '-loglevel',
      'error',
      '-f',
      'image2pipe',
      '-framerate',
      '60',
      '-vcodec',
      'png',
      '-i',
      'pipe:0',
      '-an',
      '-c:v',
      'libx264',
      '-pix_fmt',
      'yuv420p',
      '-crf',
      String(quality),
      '-preset',
      'fast',
      '-movflags',
      '+faststart',
      '-f',
      'mp4',
      file,
    ],
    { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] },
  );
  let log = '';
  child.stderr.on('data', (s) => {
    log = (log + s).slice(-1000);
  });
  child.stdin.on('error', (err) => {
    log += ' ' + err.message;
  });
  const closed = new Promise((resolve) => {
    child.once('error', (e) => resolve(e.message));
    child.once('close', (code) => resolve(code === 0 ? '' : log || '编码器退出 ' + code));
  });
  return { closed, child };
}
exports.render = async (job, file, opts, report) => {
  const { kind, scale, start, end, quality } = opts;
  if (
    ![1, 2].includes(scale) ||
    !['video', 'frames', 'png', 'players'].includes(kind) ||
    ![start, end, quality].every(Number.isFinite)
  )
    throw Error('无效的导出参数');
  const wc = job.window.webContents;
  const run = (code) => wc.executeJavaScript(code);
  const { duration, players } = await run('window.studioReady');
  const first = Math.ceil((start * 60) / 1000);
  const count =
    kind === 'players' ? players.length : kind === 'png' ? 1 : Math.ceil((end * 60) / 1000) - first;
  if (start < 0 || start > duration || count < 1 || end > duration) throw Error('导出时间无效');
  const cdp = wc.debugger;
  cdp.attach();
  await cdp.sendCommand('Emulation.setDeviceMetricsOverride', {
    width: 1920,
    height: 1080,
    deviceScaleFactor: scale,
    mobile: false,
  });
  await run(
    'new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve(true))))',
  );
  const tmp = file + '.' + randomUUID() + '.tmp';
  const movie = kind === 'video' ? encoder(tmp, quality) : null;
  try {
    for (let i = 0; i < count; i++) {
      while (job.paused && !job.cancel) {
        report('已暂停 · ' + i + ' / ' + count);
        await delay(180);
      }
      if (job.cancel) return null;
      const time =
        kind === 'players' ? players[i] : kind === 'png' ? start : ((first + i) * 1000) / 60;
      await run('window.renderAt(' + JSON.stringify(time) + ')');
      const result = await cdp.sendCommand('Page.captureScreenshot', {
        format: 'png',
        fromSurface: true,
        optimizeForSpeed: true,
      });
      const png = Buffer.from(result.data, 'base64');
      if (png.readUInt32BE(16) !== 1920 * scale || png.readUInt32BE(20) !== 1080 * scale)
        throw Error('渲染尺寸不匹配');
      if (movie) {
        await new Promise((ok, fail) =>
          movie.child.stdin.write(png, (err) => (err ? fail(err) : ok())),
        );
      } else if (kind === 'png') await fs.writeFile(tmp, png);
      else
        await fs.writeFile(
          path.join(
            file,
            (kind === 'players' ? 'player-' : 'frame-') + String(i + 1).padStart(7, '0') + '.png',
          ),
          png,
        );
      if (i % 5 === 0 || i === count - 1) report('已渲染 ' + (i + 1) + ' / ' + count);
    }
    if (movie) {
      report('正在完成编码…');
      movie.child.stdin.end();
      const error = await movie.closed;
      if (error) throw Error(error);
    }
    if (job.cancel) return null;
    if (movie || kind === 'png') await fs.rename(tmp, file);
    return file;
  } finally {
    if (movie) {
      if (movie.child.exitCode === null) movie.child.kill();
      await movie.closed;
    }
    await fs.rm(tmp, { force: true });
  }
};
