import { fresh, used, missing, numeric, resolveImage, title, importRows } from './flat.ts';
import { configure, labels } from './configure.ts';
import { assetPath } from '../model/schema.ts';
import { checkStaticImage } from '../assets/static-image.ts';
import { decodeImage } from '../assets/project.ts';
import type { ComponentType } from '../model/types.ts';
import './studio.css';
import type { Application } from '../app/application.ts';
import { importFolder, loadWork } from '../assets/project.ts';
import { parseDataset } from '../model/schema.ts';
import { durationOf, recordStart } from '../model/timeline.ts';
import {
  blankRow,
  fromProject,
  move,
  moveAxis,
  safeNumber,
  scales,
  tableDataset,
  type DocumentV2,
} from './model.ts';
import {
  pack,
  unpack,
  prepare,
  collect,
  download,
  excel,
  parseText,
  sheet,
  type Media,
} from './files.ts';
import type { RenderOptions } from './bridge.ts';

const desktop = window.desktop;
const $ = <T extends HTMLElement = HTMLElement>(selector: string) =>
  document.querySelector<T>(selector)!;
const esc = (x: unknown) =>
  String(x ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
const btn = (key: string, label: string, cls = '') =>
  `<button class="${cls}" data-act="${key}">${label}</button>`;
const input = (key: string, value: unknown, kind = 'text') =>
  `<input data-key="${esc(key)}" type="${kind}" value="${esc(value)}" ${kind === 'number' ? 'step="any"' : ''}>`;
const select = (key: string, value: string, options: Record<string, string>) =>
  `<select data-key="${esc(key)}">${Object.entries(options)
    .map(
      ([v, label]) =>
        `<option value="${esc(v)}" ${v === value ? 'selected' : ''}>${esc(label)}</option>`,
    )
    .join('')}</select>`;
const check = (key: string, label: string, value: boolean) =>
  `<label class="tick"><input type="checkbox" data-key="${esc(key)}" ${value ? 'checked' : ''}>${label}</label>`;
const logo = `<svg width="34" height="34" viewBox="0 0 36 36" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 2 32 10V26L18 34 4 26V10Z"/><path d="M18 8 26 14 31 25 15 28 9 22 12 15Z" fill="currentColor" fill-opacity=".32"/><circle cx="18" cy="8" r="2" fill="currentColor"/></svg>`;
const clock = (ms: number) =>
  Math.floor(ms / 60000) + ':' + ((ms % 60000) / 1000).toFixed(1).padStart(4, '0');
const arrows = (k: string, i: number) => btn(k + 'Up:' + i, '↑') + btn(k + 'Down:' + i, '↓');
const tabs = ['数据', '素材', '图表', '编排', '设计', '导出'];
function pick(accept: string, multiple = false, folder = false) {
  return new Promise<File[]>((resolve) => {
    const el = document.createElement('input');
    el.type = 'file';
    el.accept = accept;
    el.multiple = multiple;
    el.webkitdirectory = folder;
    el.onchange = () => resolve(Array.from(el.files ?? []));
    el.oncancel = () => resolve([]);
    el.click();
  });
}
export async function start(app: Application) {
  await app.ready;
  app.pause();
  document.title = 'RadarStandard Studio';
  document.body.classList.add('studio');
  const root = $('#app'),
    workspace = $('.workspace');
  root.insertAdjacentHTML(
    'afterbegin',
    `<div class="top"><button data-act="home" class="brand">${logo}RadarStandard <small>STUDIO</small></button><div id="filebar"></div></div><nav id="tabs"></nav><div id="home"></div><div id="page"></div>`,
  );
  const page = $('#page'),
    home = $('#home'),
    bar = $('#filebar'),
    nav = $('#tabs');
  $('.screen-toolbar').innerHTML =
    `<div id="jump"></div><div>${btn('play', '播放')} ${btn('preview', '全屏预览')}</div>`;
  const jump = $('#jump');
  const pickImage = async (file: File) =>
    new File([await file.arrayBuffer()], file.name, { type: file.type });
  $('#restore-btn').hidden = true;
  $('.sidebar section .hint').hidden = true;
  $('#play-btn').hidden = true;
  $('#present-btn').hidden = true;
  $('.sidebar section:nth-of-type(2) h2').textContent = '时间轴与主题';
  $('.sidebar section:nth-of-type(1) h2').textContent = '画面布局';
  $('.sidebar section:nth-of-type(2) label').hidden = true;
  for (const id of ['folder-btn', 'example-btn', 'folder-input']) $('#' + id).hidden = true;
  let doc: DocumentV2,
    files: Media = new Map(),
    tab = -1,
    dirty = false,
    timer = 0,
    revision = 0;
  let output: RenderOptions = { kind: 'video', scale: 1, start: 0, end: 0, quality: 18 };
  let executing = false;
  let queue = Promise.resolve();
  const run = (action: () => Promise<void>) => {
    if (executing) return Promise.resolve();
    queue = queue.then(action).catch(app.report);
    return queue;
  };
  function flatPage() {
    const cols = used(doc),
      flat = doc.flat!,
      rows = doc.data.records;
    const unused = flat.columns.filter((f) => !cols.includes(f));
    const table = (keys: string[], lines: string[]) =>
      '<div class="scroll"><table><thead><tr>' +
      keys.map((k) => '<th>' + esc(k) + '</th>').join('') +
      '</tr></thead><tbody>' +
      lines.join('') +
      '</tbody></table></div>';
    const tr = (s: string[]) => '<tr>' + s.map((v) => '<td>' + v + '</td>').join('') + '</tr>';
    if (tab === 0)
      return (
        '<h1>记录数据</h1><p>按表头匹配字段，多余列会忽略。图片列可填写文件名，也可以稍后在素材页指定。</p>' +
        '<div class="tools">' +
        btn('read', '导入 Excel / CSV', 'main') +
        btn('clipboard', '粘贴表格') +
        btn('sample', '导出 Excel 样表') +
        btn('newRow', '＋ 记录') +
        '记录名称' +
        select('display', flat.display ?? '', {
          '': '自动编号',
          ...Object.fromEntries(cols.filter((c) => c.kind !== 'image').map((c) => [c.id, c.label])),
        }) +
        '</div>' +
        (cols.length
          ? ''
          : '<p>当前没有字段。可在「设计」添加动态组件，或仅添加记录控制播放时长。</p>') +
        table(
          ['序号', ...cols.map((f) => f.label + (f.kind === 'image' ? ' · 图片' : '')), '操作'],
          rows.map((r, i) =>
            tr([
              String(i + 1),
              ...cols.map((f) => input('cell:' + i + ':' + f.id, r[f.id])),
              btn('delRow:' + i, '删除'),
            ]),
          ),
        ) +
        (unused.length
          ? '<details><summary>未使用字段 · ' +
            unused.length +
            '（保留原始数据，可在设计中重新选用）</summary>' +
            unused
              .map(
                (f) =>
                  '<div class="tools">' +
                  esc(f.label) +
                  btn('purge:' + f.id, '清理字段') +
                  '</div>',
              )
              .join('') +
            '</details>'
          : '')
      );
    const pictures = cols.filter((f) => f.kind === 'image');
    const pool = flat.pool;
    const url = (p: string) => esc(app.project!.assets.resolve(p));
    return (
      '<h1>素材库</h1><p>可以提前导入图片。表格中的图片文件名会自动匹配，同一张图片可重复使用。相同文件名会替换原图。</p><div class="tools">' +
      btn('library', '导入图片', 'main') +
      btn('directory', '导入文件夹') +
      '共 ' +
      pool.length +
      ' 张</div>' +
      '<div class="shelf">' +
      pool
        .map(
          (p) =>
            '<figure><img src="' +
            url(p) +
            '"><figcaption>' +
            esc(p.slice(6)) +
            '</figcaption></figure>',
        )
        .join('') +
      '</div>' +
      (pictures.length
        ? '<h2>逐行指定图片</h2>' +
          table(
            ['记录', ...pictures.map((f) => f.label)],
            rows.map((r, i) =>
              tr([
                esc(title(doc, r, i)),
                ...pictures.map((f) => {
                  const p = resolveImage(doc, r[f.id]);
                  return (
                    '<div class="file">' +
                    (p ? '<img src="' + url(p) + '">' : '') +
                    select('cell:' + i + ':' + f.id, p, {
                      '': r[f.id] && !p ? '缺失 · ' + r[f.id] : '未选择',
                      ...Object.fromEntries(pool.map((p) => [p, p.slice(6)])),
                    }) +
                    '</div>'
                  );
                }),
              ]),
            ),
          )
        : '<p>尚无动态图片字段，已导入的图片仍可用于固定组件。</p>')
    );
  }
  async function flatAction(kind: string, id: string) {
    const d = structuredClone(doc),
      flat = d.flat!,
      media = new Map(files);
    if (kind === 'configure') {
      const old = d.layout.components.find((c) => c.id === id);
      const type = old?.type ?? ($<HTMLSelectElement>('#component-type').value as ComponentType);
      const selected = await configure(d, type, old);
      if (!selected) return;
      await apply(d);
      mark();
      paint();
      app.select(selected);
      $('#inspector').scrollIntoView({ block: 'nearest' });
      return;
    }
    if (kind === 'read' || kind === 'clipboard') {
      let rows: unknown[][];
      if (kind === 'read') {
        const [f] = await pick('.xlsx,.xls,.csv,.tsv');
        if (!f) return;
        rows = await sheet(f);
      } else rows = await parseText(await navigator.clipboard.readText());
      importRows(d, rows);
      if (
        doc.data.records.length &&
        !confirm(
          '用 ' + d.data.records.length + ' 条新记录替换当前表格？包含未使用字段的数据也会被替换。',
        )
      )
        return;
    } else if (kind === 'sample') {
      const cols = used(d);
      if (!cols.length) throw Error('请先创建字段');
      const x = await import('@e965/xlsx');
      const book = x.utils.book_new();
      const ws = x.utils.aoa_to_sheet([
        cols.map((f) => f.label),
        ...d.data.records.map((r) => cols.map((f) => r[f.id] ?? '')),
      ]);
      ws['!cols'] = cols.map(() => ({ wch: 20 }));
      x.utils.book_append_sheet(book, ws, '记录');
      download(new Blob([x.write(book, { type: 'array', bookType: 'xlsx' })]), '数据样表.xlsx');
      return;
    } else if (kind === 'newRow') d.data.records.push({ id: crypto.randomUUID() });
    else if (kind === 'delRow') d.data.records.splice(Number(id), 1);
    else if (kind === 'purge') {
      if (used(d).some((c) => c.id === id) || !confirm('永久删除此列及其中的全部数据？')) return;
      flat.columns = flat.columns.filter((f) => f.id !== id);
      d.data.records.forEach((r) => delete r[id]);
    } else if (kind === 'library' || kind === 'directory') {
      const list = (await pick('image/*', true, kind === 'directory')).filter((f) =>
        /\.(png|jpg|jpeg|svg|webp)$/i.test(f.name),
      );
      if (!list.length) return;
      for (const file of list) {
        const path = assetPath('media/' + file.name);
        const copy = await pickImage(file);
        const url = URL.createObjectURL(copy);
        try {
          await checkStaticImage(url, path);
          await decodeImage(url);
        } finally {
          URL.revokeObjectURL(url);
        }
        if (!flat.pool.includes(path)) flat.pool.push(path);
        media.set(path, copy);
      }
    }
    await apply(d, media);
    mark();
    paint();
    if (kind === 'read' || kind === 'clipboard') seek(Number(!!(doc.opening || doc.openingImage)));
    if (kind === 'newRow') $('.scroll').scrollTop = 1e8;
  }

  $('#add-btn').addEventListener(
    'click',
    (e) => {
      if (!doc?.flat) return;
      e.stopImmediatePropagation();
      void run(() => action('configure'));
    },
    true,
  );
  function sync() {
    if (!doc) return;
    doc.layout = structuredClone(app.layout);
    doc.theme = app.stage.theme.id;
    if (doc.flat) {
      const live = new Set(
        doc.layout.components.filter((c) => c.binding.source === 'field').map((c) => c.id),
      );
      for (const id in doc.flat.links) if (!live.has(id)) delete doc.flat.links[id];
      if (!used(doc).some((f) => f.id === doc.flat!.display)) doc.flat.display = undefined;
    }
  }
  function mark(value = true) {
    dirty = value;
    desktop?.dirty(value);
    revision++;
    const key = revision;
    clearTimeout(timer);
    if (value && desktop)
      timer = window.setTimeout(async () => {
        try {
          sync();
          const data = await pack(doc, files);
          if (key === revision) await desktop.save(data, doc.name, 'backup');
        } catch (e) {
          app.report(e);
        }
      }, 1200);
    if ($('#saved')) $('#saved').textContent = dirty ? '未保存' : '已就绪';
  }
  app.onEdit = () => {
    if (tab >= 0) {
      sync();
      mark();
    }
  };
  async function apply(next: DocumentV2, media = files, replacement = false) {
    const t = app.timeMs;
    await app.load(() => prepare(next, media));
    doc = next;
    files = media;
    if (replacement) seek(Number(!!(doc.opening || doc.openingImage)) + (doc.intro ? 3 : 0));
    else app.seek(Math.min(t, durationOf(app.project!.data) - 1));
    $('.notice').hidden = true;
    if (replacement || output.end > durationOf(app.project!.data)) {
      output.start = 0;
      output.end = 0;
    }
  }
  function confirmLeave() {
    return !dirty || confirm('当前工程有未保存的修改，确定离开？');
  }
  async function open(key: string) {
    if (!confirmLeave()) return;
    let next: DocumentV2, media: Media;
    if (key === 'new') {
      next = fresh();
      media = new Map();
    } else if (['demo', 'legacy'].includes(key)) {
      const list = key === 'legacy' ? await pick('', true, true) : [];
      if (key === 'legacy' && !list.length) return;
      const p = list.length ? await importFolder(list) : await loadWork('example');
      try {
        next = fromProject(p, !list.length);
        media = await collect(p);
      } finally {
        p.assets.dispose();
      }
    } else {
      let bytes: Uint8Array;
      if (desktop) {
        const result = await desktop.open(key);
        if (!result) return;
        bytes = result.bytes;
      } else {
        const [file] = await pick('.radar,.radartpl');
        if (!file) return;
        bytes = new Uint8Array(await file.arrayBuffer());
      }
      ({ doc: next, files: media } = unpack(bytes));
    }
    await apply(next, media, true);
    if (desktop)
      await desktop.save(
        new Uint8Array(),
        next.name,
        ['new', 'demo', 'legacy'].includes(key) ? 'detach' : 'accept',
      );
    mark(false);
    show(key === 'demo' || next.flat ? 4 : 0);
  }
  async function save(mode: string) {
    sync();
    const template = mode === 'template';
    const data = await pack(doc, files, template);
    if (desktop) {
      if (!(await desktop.save(data, doc.name, mode))) return;
    } else download(new Blob([data as BlobPart]), doc.name + (template ? '.radartpl' : '.radar'));
    if (!template) mark(false);
    app.message(template ? '已保存布局、规则和通用素材' : '工程已保存');
  }
  async function welcome() {
    if (!confirmLeave()) return;
    app.pause();
    mark(false);
    tab = -1;
    workspace.hidden = page.hidden = nav.hidden = true;
    home.hidden = false;
    bar.innerHTML = '';
    const history = (await desktop?.history()) ?? [];
    home.innerHTML = `<div class="landing"><div class="hero"><div><div class="overline">RADAR STANDARD　 /　 02</div><h1>制作雷达图动画</h1><p>添加组件，绑定字段，再导入数据和素材。</p><div class="tools">${btn('new', '＋　新建工程', 'main')}${btn('open', '打开工程或模板')}</div></div><svg viewBox="0 0 400 320" width="400" height="320">${[1, 0.8, 0.6, 0.4, 0.2].map((s) => `<path d="M0 -135 95 -95 135 0 95 95 0 135 -95 95 -135 0 -95 -95Z" fill="none" stroke="#36585d" transform="translate(200,160) scale(${s})"/>`).join('')}<path d="M200 25V295 M65 160H335 M105 65L295 255 M105 255L295 65" stroke="#36585d"/><path d="M200 47 266 94 349 160 269 229 200 252 92 268 135 160 120 80Z" fill="#4edbc433" stroke="#64e2c2" stroke-width="3"/><path d="M200 81 280 80 261 160 286 246 200 218 155 205 86 160 161 121Z" fill="none" stroke="#efb575" stroke-width="2"/><circle r="5" cx="349" cy="160" fill="#64e2c2"/></svg></div>
 <div class="tools links">${btn('demo', '查看赛季示例 · 旧版流程')}${btn('legacy', '导入 v1 作品文件夹')}${desktop ? btn('recover', '恢复自动备份') : ''}</div>
 <h2>最近打开</h2>${history.length ? history.map((p, i) => btn('recent:' + i, esc(p), 'recent')).join('') : '<p>保存或打开过的工程会显示在这里。</p>'}</div>`;
  }
  function show(i: number) {
    tab = i;
    app.pause();
    home.hidden = true;
    nav.hidden = false;
    root.dataset.tab = String(tab);
    workspace.hidden = tab < 2;
    page.hidden = tab === 4;
    bar.innerHTML =
      input('name', doc.name) +
      '<small id="saved">' +
      (dirty ? '未保存' : '已就绪') +
      '</small>' +
      btn('save', '保存', 'main') +
      btn('as', '另存为') +
      btn('template', '保存模板');
    root.classList.toggle('flat', !!doc.flat);
    $('#add-binding').parentElement!.hidden = !!doc.flat;
    $('#add-btn').textContent = doc.flat ? '配置并添加组件' : '＋ 添加到画布';
    for (const opt of $<HTMLSelectElement>('#component-type').options)
      opt.textContent = labels[opt.value as ComponentType];
    nav.innerHTML =
      (doc.flat ? [4, 0, 1, 3, 5] : [0, 1, 2, 3, 4, 5])
        .map((j, n) => btn('tab:' + j, '0' + (n + 1) + '　' + tabs[j], j === tab ? 'active' : ''))
        .join('') + '<span id="stats"></span>';
    paint();
  }
  function paint() {
    const data = doc.data,
      rows = data.records,
      rendered = app.project!.data;
    const legacy = !data.fields.points || data.fields.points.kind !== 'numbers';
    const duration = durationOf(rendered);
    $('#stats').textContent =
      (doc.flat && !rows.length && used(doc).length ? '模拟预览　' : '') +
      rows.length +
      ' 条数据　 /　' +
      (doc.flat ? used(doc).length + ' 字段' : data.dimensions.length + ' 维') +
      '　 /　' +
      clock(duration);
    jump.innerHTML = select(
      'jump',
      '',
      Object.fromEntries(
        rendered.records.map((r, i) => [i, String(i + 1) + ' · ' + String(r.name || r.id)]),
      ),
    );
    const before = page.querySelector('.scroll');
    const pos = [before?.scrollTop ?? 0, before?.scrollLeft ?? 0];
    const table = (cols: string[], lines: string[]) =>
      `<div class="scroll"><table><thead><tr>${cols.map((c) => '<th>' + esc(c) + '</th>').join('')}</tr></thead><tbody>${lines.join('')}</tbody></table></div>`;
    const tr = (fields: string[]) =>
      '<tr>' + fields.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
    const header = (title: string, note: string) => `<h1>${title}</h1><p>${note}</p>`;
    let html = '';
    if (doc.flat && tab < 2) html = flatPage();
    else if (tab === 0) {
      const texts = Object.keys(data.fields)
        .filter((k) => data.fields[k].kind === 'text')
        .sort((a, b) => Number(b === 'name') - Number(a === 'name'));
      html =
        header(
          '选手数据',
          '首行为表头。保留「姓名」，以「排名」结尾的列作为赛事阶段，其余数值列作为雷达指标。百分比可填 25% 或 0.25。',
        ) +
        '<div class="tools">' +
        btn('import', '导入 Excel / CSV / JSON', 'main') +
        btn('paste', '粘贴表格') +
        btn('excel', '导出 Excel 样表') +
        (legacy ? '' : btn('append', '＋ 选手') + btn('axis', '＋ 指标')) +
        '</div>' +
        table(
          [
            '序号',
            ...texts.map((k) => data.fields[k].label),
            ...data.dimensions.map((x) => x.label),
            ...data.rankStages.map((x) => x.label + '排名'),
            '操作',
          ],
          rows.map((r, i) =>
            tr([
              String(i + 1),
              ...texts.map((k) => input('text:' + i + ':' + k, r[k])),
              ...((r.points ?? []) as number[]).map((v, j) => input('point:' + i + ':' + j, v)),
              ...((r.rank ?? []) as number[]).map((v, j) =>
                input('rank:' + i + ':' + j, v, 'number'),
              ),
              btn('remove:' + i, '删除'),
            ]),
          ),
        );
    } else if (tab === 1) {
      const mediaButton = (key: string, path: unknown) =>
        `<div class="file">${path ? '<img src="' + esc(app.project!.assets.resolve(String(path))) + '">' : ''}${btn(key, path ? '更换' : '选择图片')}${path ? btn('clear:' + key, '×') : ''}</div>`;
      html =
        header(
          '素材匹配',
          '使用选手姓名、ID、队名或阶段名称作为文件名。队标按队伍共享，阶段图标按阶段共享。支持 PNG、JPEG、WebP、静态 SVG。',
        ) +
        '<div class="tools">' +
        btn('match', '批量匹配图片', 'main') +
        btn('folder', '匹配整个文件夹') +
        btn('asset', '添加固定装饰图') +
        '<span>照片 ' +
        rows.filter((r) => r.photo).length +
        '/' +
        rows.length +
        '　队标 ' +
        rows.filter((r) => r.logo).length +
        '/' +
        rows.length +
        '</span></div>' +
        '<div class="tools">' +
        data.rankStages
          .map(
            (s, i) =>
              esc(s.label) + mediaButton('stage:' + i, (rows[0].rankImages as string[])?.[i]),
          )
          .join('') +
        '</div>' +
        table(
          ['选手', '选手照片', '队伍', '队标'],
          rows.map((r, i) =>
            tr([
              esc(r.name),
              mediaButton('photo:' + i, r.photo),
              esc(r.team || '—'),
              mediaButton('logo:' + i, r.logo),
            ]),
          ),
        );
    } else if (tab === 2) {
      html =
        header('雷达刻度', '经典模式将最低表现放在 20%，最高表现放在 120%。反向指标的低值向外。') +
        select('mode', doc.mode, {
          classic: '经典 · 20% — 120%',
          standard: '标准 · 0% — 100%',
          manual: '手动指定上下限与均值',
        }) +
        '<div class="tools">' +
        check('average', '均值轮廓', doc.average) +
        check('highlight', '高值高亮', data.highlight !== false) +
        '网格层数 ' +
        input('grid', data.grid ?? 5, 'number') +
        '</div>' +
        scales(doc)
          .map(
            (s, i) =>
              `<div class="axis"><div class="tools">${input('label:' + i, s.label)}${arrows('axis', i)}${btn('dropAxis:' + i, '×')}</div><div class="tools">${select('fmt:' + i, s.format || 'number', { number: '数值', percent: '百分比' })} 小数 ${input('decimals:' + i, s.decimals ?? 1, 'number')} ${check('reverse:' + i, '反向', !!s.reverse)}</div><div class="bounds">${(['min', 'max', 'average'] as const).map((k, j) => '<label>' + ['下限', '上限', '均值'][j] + (doc.mode === 'manual' ? input('bound:' + i + ':' + k, s[k], 'number') : '<b>' + Number(s[k].toFixed(5)) + '</b>') + '</label>').join('')}</div></div>`,
          )
          .join('');
    } else if (tab === 3) {
      html =
        header(
          '播放编排',
          '按行顺序播放。可指定单人时长，留空时使用默认值。所有时间均以秒为单位。',
        ) +
        '<div class="bounds"><label>每人' +
        input('duration', data.defaultDuration / 1000, 'number') +
        '</label><label>数值形变' +
        input('morph', (data.morphMs ?? app.stage.theme.morphMs) / 1000, 'number') +
        '</label>' +
        (doc.flat
          ? '</div>'
          : '<label>说明每页' +
            input('introMs', doc.introMs / 1000, 'number') +
            '</label></div>' +
            check('intro', '自动生成最小刻度、最大刻度和均值说明', doc.intro)) +
        '<label>入场动画' +
        select(
          'entrance',
          doc.entrance,
          doc.flat
            ? { first: '仅首条完整入场', all: '每条完整入场' }
            : {
                team: '首位及换队时完整入场',
                first: '仅首位完整入场',
                all: '每人完整入场',
                original: '保留原记录设置',
              },
        ) +
        '</label>' +
        '<div class="bounds"><label>开场标题' +
        input('opening', doc.opening) +
        '</label><label>片尾标题' +
        input('ending', doc.ending) +
        '</label><label>标题时长' +
        input('cardMs', doc.cardMs / 1000, 'number') +
        '</label></div>' +
        '<div class="tools">' +
        btn('openingImage', doc.openingImage ? '更换片头图' : '添加片头图') +
        (doc.openingImage ? btn('clear:openingImage', '×') : '') +
        btn('endingImage', doc.endingImage ? '更换片尾图' : '添加片尾图') +
        (doc.endingImage ? btn('clear:endingImage', '×') : '') +
        '</div>' +
        '<div class="tools">' +
        (doc.flat ? '' : btn('group', '按队伍分组') + btn('sort', '按首项指标排序')) +
        '</div>' +
        rows
          .map(
            (r, i) =>
              `<div class="line">${btn('seek:' + i, esc(doc.flat ? title(doc, r, i) : r.name || r.id))}<small>${esc(r.team)}</small>${input('time:' + i, r.duration ? r.duration / 1000 : '', 'number')}${arrows('row', i)}</div>`,
          )
          .join('');
    } else if (tab === 5) {
      html =
        header('导出作品', '逐帧渲染 · 60 FPS · 无音频。导出期间可以暂停或取消。') +
        '<label>格式' +
        select('kind', output.kind, {
          video: 'MP4 · H.264',
          png: '当前画面 PNG',
          players: '每位选手一张 PNG',
          frames: '连续 PNG 序列',
        }) +
        '</label><label>输出分辨率' +
        select('scale', String(output.scale), { '1': '1920 × 1080', '2': '3840 × 2160' }) +
        '</label>' +
        (output.kind === 'video'
          ? '<label>编码质量' +
            select('quality', String(output.quality), {
              '18': '高画质',
              '23': '均衡',
              '28': '较小文件',
            }) +
            '</label>'
          : '') +
        (['video', 'frames'].includes(output.kind)
          ? '<div class="bounds"><label>起点（秒）' +
            input('start', output.start / 1000, 'number') +
            '</label><label>终点（秒）' +
            input('end', (output.end || duration) / 1000, 'number') +
            '</label></div>'
          : '') +
        '<p>总时长 ' +
        clock(duration) +
        '　·　' +
        doc.layout.components.length +
        ' 个组件　·　' +
        files.size +
        ' 个素材</p><div class="tools">' +
        btn('render', '选择位置并导出', 'main') +
        btn('pause', '暂停 / 继续') +
        btn('cancel', '取消') +
        '</div><p id="status"></p>';
    }
    page.innerHTML = doc.flat && tab === 5 ? html.replace('每位选手', '每条记录') : html;
    if ($('.scroll')) $('.scroll').scrollTo(pos[1], pos[0]);
  }

  function seek(i: number) {
    app.pause();
    app.seek(
      recordStart(app.project!.data, i) +
        Math.max(
          0,
          Math.min(1800, (app.project!.data.records[i].duration ?? doc.data.defaultDuration) - 1),
        ),
    );
  }
  async function edit(key: string, el: HTMLInputElement) {
    const [kind, a, b] = key.split(':'),
      i = Number(a),
      j = Number(b),
      v = el.value;
    if (kind === 'jump') {
      seek(Number(v));
      return;
    }
    if (['start', 'end', 'scale', 'quality', 'kind'].includes(kind)) {
      if (kind === 'kind') output.kind = v as RenderOptions['kind'];
      else
        Object.assign(output, { [kind]: Number(v) * (['start', 'end'].includes(kind) ? 1000 : 1) });
      if (kind === 'kind') paint();
      return;
    }
    sync();
    const d = structuredClone(doc),
      data = d.data,
      r = data.records[i],
      dim = data.dimensions[i];
    const num = () => safeNumber(v, '此处');
    const seconds = () => {
      const n = Math.round(num() * 1000);
      if (n < 1) throw Error('时间必须大于零');
      return n;
    };
    if (d.flat && kind === 'display') {
      d.flat.display = v;
      await apply(d);
      mark();
      paint();
      return;
    }
    if (d.flat && kind === 'cell') {
      const f = d.flat.columns.find((x) => x.id === b)!;
      r[b] =
        f.kind === 'number'
          ? numeric(v, f.label)
          : f.kind === 'image'
            ? v.replace(/^media\//, '')
            : v;
      await apply(d);
      mark();
      if (tab === 1) paint();
      return;
    }
    switch (kind) {
      case 'text':
        if (b === 'name' && !v.trim()) throw Error('姓名不能为空');
        r[key.split(':').slice(2).join(':')] = v;
        break;
      case 'point':
        (r.points as number[])[j] = num();
        break;
      case 'rank':
        (r.rank as number[])[j] = num();
        break;
      case 'time':
        r.duration = v ? seconds() : undefined;
        break;
      case 'duration':
        data.defaultDuration = seconds();
        break;
      case 'morph':
        data.morphMs = seconds();
        break;
      case 'introMs':
      case 'cardMs':
        d[kind] = seconds();
        break;
      case 'intro':
      case 'average':
        d[kind] = el.checked;
        break;
      case 'highlight':
        data.highlight = el.checked;
        break;
      case 'grid':
        if (!Number.isInteger(num()) || num() < 1 || num() > 20) throw Error('网格层数为 1 至 20');
        data.grid = num();
        break;
      case 'opening':
      case 'ending':
      case 'name':
        d[kind] = v;
        break;
      case 'entrance':
        d.entrance = v as DocumentV2['entrance'];
        break;
      case 'mode':
        if (v === 'manual') data.dimensions = scales(d);
        d.mode = v as DocumentV2['mode'];
        break;
      case 'label':
        dim.label = v;
        break;
      case 'fmt':
        dim.format = v as 'number' | 'percent';
        break;
      case 'reverse':
        dim.reverse = el.checked;
        break;
      case 'decimals':
        dim.decimals = num();
        break;
      case 'bound':
        Object.assign(dim, { [b]: num() });
        break;
      default:
        return;
    }
    await apply(d);
    mark();
    if (tab >= 2 && kind !== 'name') {
      if (
        [
          'mode',
          'reverse',
          'intro',
          'fmt',
          'duration',
          'cardMs',
          'opening',
          'ending',
          'introMs',
          'time',
        ].includes(kind)
      )
        paint();
    }
  }
  async function images(key: string) {
    const clear = key.startsWith('clear:');
    const [kind, id] = key.replace('clear:', '').split(':');
    const batch = kind === 'match' || kind === 'folder';
    const incoming = clear
      ? []
      : (await pick('image/*', batch, kind === 'folder')).filter((f) =>
          /\.(svg|jpe?g|png|webp)$/i.test(f.name),
        );
    if (!clear && !incoming.length) return;
    const d = structuredClone(doc),
      media = new Map(files);
    const rows = d.data.records;
    const normalized = (v: unknown) =>
      String(v || '')
        .toLowerCase()
        .replace(/\s/g, '');
    let n = 0;
    for (const file of clear ? [null] : incoming) {
      const path = file ? 'images/' + crypto.randomUUID() + '.' + file.name.split('.').pop() : '';
      const stem = normalized(file?.name.replace(/\.[^.]+$/, ''));
      const target = rows[Number(id)];
      let used = false;
      if (kind === 'openingImage' || kind === 'endingImage') {
        d[kind] = path;
        used = true;
      }
      for (const r of rows) {
        if (
          batch
            ? stem && [normalized(r.id), normalized(r.name)].includes(stem)
            : kind === 'photo' && r === target
        ) {
          r.photo = path;
          used = true;
        }
        if (
          batch
            ? stem && stem === normalized(r.team)
            : kind === 'logo' && (r === target || (!!r.team && r.team === target.team))
        ) {
          r.logo = path;
          used = true;
        }
        d.data.rankStages.forEach((s, j) => {
          if (batch ? stem === normalized(s.label) : kind === 'stage' && j === Number(id)) {
            const arr = (r.rankImages ??= d.data.rankStages.map(() => '')) as string[];
            arr[j] = path;
            used = true;
          }
        });
      }
      if (used && file) {
        media.set(path, await pickImage(file));
        n++;
      }
    }
    await apply(d, media);
    mark();
    paint();
    if (kind === 'openingImage' && !clear) seek(0);
    if (kind === 'endingImage' && !clear) seek(app.project!.data.records.length - 1);
    if (batch) app.message('已匹配 ' + n + ' 张，未匹配 ' + (incoming.length - n) + ' 张');
  }
  async function action(key: string) {
    const [kind, id] = key.split(':'),
      i = Number(id);
    if (['open', 'new', 'demo', 'legacy', 'recover', 'recent'].includes(kind)) return open(key);
    if (kind === 'home') return welcome();
    sync();
    if (
      doc.flat &&
      [
        'configure',
        'newRow',
        'delRow',
        'purge',
        'sample',
        'read',
        'clipboard',
        'library',
        'directory',
      ].includes(kind)
    )
      return flatAction(kind, id);
    if (kind === 'tab') {
      if (
        i === 4 &&
        app.project?.data.records[Number($<HTMLSelectElement>('#record-select').value)]
          ?.studioCard !== undefined
      )
        seek(Number(!!(doc.opening || doc.openingImage)) + (doc.intro ? 3 : 0));
      show(i);
      return;
    }
    if (['save', 'as', 'template'].includes(kind)) return save(kind);
    if (kind === 'preview') {
      app.seek(0);
      app.setPresentation(true);
      if (!app.playing) $('#play-btn').click();
      return;
    }
    if (kind === 'play') {
      $('#play-btn').click();
      return;
    }
    if (kind === 'excel') return excel(doc);
    if (kind === 'asset') {
      const [file] = await pick('image/*');
      if (!file) return;
      if (!/\.(svg|jpe?g|png|webp)$/i.test(file.name)) throw Error('请使用 PNG、JPEG、WebP 或 SVG');
      const d = structuredClone(doc),
        media = new Map(files);
      const path = 'images/' + crypto.randomUUID() + '.' + file.name.split('.').pop();
      media.set(path, await pickImage(file));
      d.layout.components.push({
        id: crypto.randomUUID(),
        type: 'image',
        x: 740,
        y: 320,
        width: 440,
        height: 440,
        z: Math.max(0, ...d.layout.components.map((c) => c.z)) + 1,
        binding: { source: 'fixed', value: path },
      });
      await apply(d, media);
      mark();
      show(4);
      return;
    }
    if (kind === 'seek') {
      seek(app.project!.data.records.findIndex((r) => r.id === doc.data.records[i].id));
      return;
    }
    if (
      [
        'match',
        'photo',
        'logo',
        'stage',
        'clear',
        'folder',
        'openingImage',
        'endingImage',
      ].includes(kind)
    )
      return images(key);
    if (kind === 'render') {
      if (!desktop) throw Error('请使用桌面程序导出');
      if (doc.flat && missing(doc)) throw Error(missing(doc));
      if (!doc.layout.components.length) throw Error('画布为空，请先添加组件');
      const end = output.end || durationOf(app.project!.data);
      const start = output.kind === 'png' ? app.timeMs : output.start;
      if (
        ['frames', 'video'].includes(output.kind) &&
        (start < 0 || end <= start || end > durationOf(app.project!.data))
      )
        throw Error('导出区间无效');
      app.pause();
      executing = true;
      const locked = root.querySelectorAll<HTMLInputElement>(
        '#page input,#page select,button:not([data-act=pause],[data-act=cancel]):enabled,#filebar input',
      );
      locked.forEach((el) => (el.disabled = true));
      try {
        $('#status').textContent = '准备导出…';
        const result = await desktop.export(await pack(doc, files), { ...output, start, end });
        $('#status').textContent = result ? '已导出至 ' + result : '已取消';
      } finally {
        executing = false;
        locked.forEach((el) => (el.disabled = false));
      }
      return;
    }
    const d = structuredClone(doc),
      data = d.data,
      rows = data.records;
    switch (kind) {
      case 'paste': {
        const text = await navigator.clipboard.readText();
        d.data = tableDataset(await parseText(text), data);
        if (!confirm('用粘贴的 ' + d.data.records.length + ' 条数据替换当前数据？')) return;
        break;
      }
      case 'import': {
        const [f] = await pick('.xlsx,.xls,.csv,.tsv,.json');
        if (!f) return;
        if (f.name.toLowerCase().endsWith('.json')) {
          d.data = parseDataset(JSON.parse(await f.text()));
          d.mode = 'manual';
          d.intro = false;
          d.entrance = 'original';
        } else d.data = tableDataset(await sheet(f), data);
        if (!confirm('导入 ' + d.data.records.length + ' 条数据，替换当前数据？')) return;
        break;
      }
      case 'append':
        rows.push(blankRow(data, crypto.randomUUID(), '选手 ' + (rows.length + 1)));
        break;
      case 'remove':
        if (rows.length === 1) throw Error('至少保留一位选手');
        rows.splice(i, 1);
        break;
      case 'axis':
        data.dimensions.push({
          label: '指标 ' + (data.dimensions.length + 1),
          min: 0,
          max: 1,
          average: 0,
        });
        rows.forEach((r) => (r.points as number[]).push(0));
        break;
      case 'dropAxis':
        if (data.dimensions.length <= 3) throw Error('至少保留三个指标');
        if (!confirm('删除该指标及其所有数据？')) return;
        data.dimensions.splice(i, 1);
        rows.forEach((r) => (r.points as number[]).splice(i, 1));
        break;
      case 'axisUp':
      case 'axisDown':
        moveAxis(d, i, i + (kind === 'axisUp' ? -1 : 1));
        break;
      case 'rowUp':
      case 'rowDown':
        move(rows, i, i + (kind === 'rowUp' ? -1 : 1));
        break;
      case 'group': {
        const teams = [...new Set(rows.map((r) => r.team))];
        rows.sort((a, b) => teams.indexOf(a.team) - teams.indexOf(b.team));
        break;
      }
      case 'sort':
        rows.sort(
          (a, b) =>
            ((b.points as number[])[0] - (a.points as number[])[0]) *
            (data.dimensions[0].reverse ? -1 : 1),
        );
        break;
      default:
        return;
    }
    await apply(d);
    mark();
    paint();
    if (kind === 'import' || kind === 'paste')
      seek(Number(!!(doc.opening || doc.openingImage)) + (doc.intro ? 3 : 0));
    if (kind === 'append') $('.scroll').scrollTop = 1e8;
    if (kind === 'axis') $('.scroll').scrollLeft = 1e8;
  }
  root.addEventListener('click', (e) => {
    const key = (e.target as Element).closest<HTMLElement>('[data-act]')?.dataset.act;
    if (!key) return;
    if (key === 'pause' || key === 'cancel') {
      if (executing) desktop?.control(key);
      return;
    }
    void run(() => action(key));
  });
  root.addEventListener('change', (e) => {
    const el = e.target as HTMLInputElement;
    const key = el.dataset.key;
    if (!key) return;
    void run(async () => {
      try {
        await edit(key, el);
      } catch (e) {
        show(tab);
        throw e;
      }
    });
  });
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey && e.key.toLowerCase() === 's' && tab >= 0) {
      e.preventDefault();
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      void run(() => save(e.shiftKey ? 'as' : 'save'));
    }
  });
  desktop?.progress((msg) => {
    if ($('#status')) $('#status').textContent = msg;
  });
  const update = () => {
    if (doc && tab >= 2) {
      const sel = $<HTMLSelectElement>('#jump select');
      if (sel && document.activeElement !== sel)
        sel.value = $<HTMLSelectElement>('#record-select').value;
      $('[data-act=play]').textContent = app.playing ? '暂停' : '播放';
    }
  };
  setInterval(update, 200);
  await welcome();
  if (desktop) await run(() => open('startup'));
}
