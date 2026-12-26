import { _electron as electron } from 'playwright-core';
import { mkdtemp } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
const dir = await mkdtemp(path.join(tmpdir(), 'radar-'));
const instance = await electron.launch({
  executablePath: process.env.ELECTRON_PATH,
  args: [
    ...(process.env.PACKAGED ? [] : ['.']),
    '--user-data-dir=' + dir,
    ...(process.env.HEADLESS ? ['--ozone-platform=headless', '--no-sandbox', '--disable-gpu'] : []),
  ],
  timeout: 15000,
});
try {
  const p = await instance.firstWindow();
  const act = (k) => p.locator('[data-act="' + k + '"]');
  const field = (k) => p.locator('[data-key="' + k + '"]');
  p.setDefaultTimeout(12000);
  p.on('console', (m) => console.log(m.text()));
  p.on('pageerror', (e) => console.error(e));
  await instance.evaluate(({ dialog }, dir) => {
    dialog.showSaveDialog = async (_, opts) => ({ filePath: dir + '/' + opts.defaultPath });
    dialog.showOpenDialog = async () => ({ filePaths: [dir + '/赛季回顾 · 示例.radar'] });
    dialog.showMessageBoxSync = () => 1;
  }, dir);
  console.log('desktop', dir);
  await act('new').click();
  await act('tab:0').waitFor();
  assert.equal(await p.locator('.component').count(), 0);
  assert.equal(await p.locator('#tabs button').count(), 5);
  const add = async (type, fields) => {
    await p.selectOption('#component-type', type);
    await p.click('#add-btn');
    await p.fill('[name=names]', fields);
    await p.click('dialog .main');
    await p.waitForSelector('dialog', { state: 'detached' });
  };
  const choose = async (k, file) => {
    const wait = p.waitForEvent('filechooser');
    await act(k).click();
    await (await wait).setFiles(file);
  };
  await add('radar', '通算总分，一位率，连对率，避四率，单场最高分，半庄数，打点效率，铳点损失');
  await add('text', '姓名');
  await add('image', '照片');
  await add('radar', '一位率，连对率，避四率');
  await act('tab:0').click();
  await choose('read', path.join('work', 'sample', 'records.xlsx'));
  await p.waitForSelector('tbody tr:nth-child(40)');
  assert.equal(await p.locator('tbody tr:first-child input').count(), 10);
  await act('tab:1').click();
  await choose('directory', path.resolve('work/sample/images'));
  await p.waitForSelector('.shelf figure:nth-child(45)');
  assert.equal(await p.locator('.file img').count(), 40);
  await act('tab:4').click();
  assert.equal(await p.locator('.radar-canvas').count(), 2);
  await act('save').click();
  await p.waitForSelector('#saved:text("已就绪")');
  await act('home').click();
  await act('recent:0').click();
  await act('tab:5').click();
  await field('kind').selectOption('png');
  await act('render').click();
  await p.waitForSelector('#status:text("已导出至")');
  await act('tab:4').click();
  await p.locator('#component-list button').filter({ hasText: '照片' }).first().click();
  await p.click('#inspector .danger');
  await act('tab:0').click();
  await p.waitForSelector('summary:text("未使用字段")');
  await act('save').click();
  await p.waitForSelector('#saved:text("已就绪")');
  await act('home').click();
  await act('new').click();
  await p.selectOption('#component-type', 'text');
  await p.click('#add-btn');
  await p.selectOption('dialog [name=source]', 'fixed');
  await p.fill('dialog .fixed input', '静态文字');
  await p.click('dialog .main');
  await act('tab:5').click();
  await field('kind').selectOption('png');
  await act('render').click();
  await p.waitForSelector('#status:text("已导出至")');
  console.log(
    'External workbook and 45 images, dual radar, reopen, unused column and fixed-only export passed',
  );
} catch (e) {
  const p = instance.windows()[0];
  if (p)
    console.error(
      await p.locator('.notice').textContent(),
      (await p.locator('body').innerText()).slice(-450),
    );
  throw e;
} finally {
  await instance.close();
}
