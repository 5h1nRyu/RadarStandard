import { _electron as electron } from 'playwright-core';
import { mkdtemp, stat } from 'node:fs/promises';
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
  await act('demo').click();
  await act('tab:0').click();
  assert.equal(await p.locator('tbody tr').count(), 40);
  await field('text:0:name').fill('测试选手');
  await field('text:0:name').press('Tab');
  await p.waitForSelector('#saved:text("未保存")');
  await act('save').click();
  await p.waitForSelector('#saved:text("已就绪")');
  await act('home').click();
  await act('open').click();
  await field('text:0:name').waitFor();
  assert.equal(await field('text:0:name').inputValue(), '测试选手');
  await act('tab:2').click();
  await field('mode').selectOption('standard');
  await p.waitForSelector('#saved:text("未保存")');
  await act('tab:3').click();
  await act('tab:4').click();
  await p.selectOption('#theme-select', 'nasa-punk');
  await p.waitForSelector('.stage[data-theme="nasa-punk"]');
  await act('tab:5').click();
  await field('kind').selectOption('png');
  await field('scale').selectOption('2');
  await act('render').click();
  await p.waitForSelector('#status:text("已导出至")');
  const img = await stat(path.join(dir, 'RadarStandard.png'));
  assert(img.size > 10000);
  await field('kind').selectOption('video');
  await field('scale').selectOption('1');
  await field('end').fill('0.2');
  await field('end').press('Tab');
  await act('render').click();
  await p.waitForSelector('#status:text("已导出至")');
  assert((await stat(path.join(dir, 'RadarStandard.mp4'))).size > 1000);
  console.log('Desktop roundtrip and exports passed');
  await act('template').click();
  await p.waitForSelector('.notice:text("已保存布局")');
  await act('save').click();
  await p.waitForSelector('#saved:text("已就绪")');
  await act('home').click();
  await instance.evaluate(({ dialog }, dir) => {
    dialog.showOpenDialog = async () => ({ filePaths: [dir + '/赛季回顾 · 示例.radartpl'] });
  }, dir);
  await act('open').click();
  await field('text:0:name').waitFor();
  assert.equal(await p.locator('tbody tr').count(), 1);
  const x = await import('@e965/xlsx');
  const book = x.utils.book_new();
  x.utils.book_append_sheet(
    book,
    x.utils.aoa_to_sheet([
      ['姓名', '队伍', '一位率', '局数', '总分'],
      ['小明', '甲', '25%', 10, 23],
      ['小张', '乙', '15%', 15, -15],
    ]),
    '数据',
  );
  const input = path.join(dir, 'data.xlsx');
  await import('node:fs/promises').then((fs) =>
    fs.writeFile(input, x.write(book, { bookType: 'xlsx', type: 'buffer' })),
  );
  await p.evaluate(() => {
    window.confirm = () => true;
  });
  const choose = async (k, files) => {
    const wait = p.waitForEvent('filechooser');
    await act(k).click();
    await (await wait).setFiles(files);
  };
  await choose('import', input);
  await field('text:1:name').waitFor();
  assert.equal(await field('point:0:0').inputValue(), '0.25');
  await act('tab:1').click();
  const svg = Buffer.from(
    '<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="blue"/></svg>',
  );
  await choose('match', [{ name: '小明.svg', mimeType: 'image/svg+xml', buffer: svg }]);
  await p.waitForSelector('.file img');
  await act('tab:3').click();
  await choose('openingImage', [{ name: 'intro.svg', mimeType: 'image/svg+xml', buffer: svg }]);
  await p.waitForSelector('[data-act="clear:openingImage"]');
  await act('save').click();
  await p.waitForSelector('#saved:text("已就绪")');
  console.log('Template, Excel, image matching and opening slide passed');
} catch (e) {
  const p = instance.windows()[0];
  if (p)
    console.error(
      await p.locator('.notice').textContent(),
      await p.locator('#status').allTextContents(),
    );
  await instance.evaluate(({ app }) => app.exit()).catch(() => {});
  throw e;
} finally {
  await instance.close();
}
