import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate';
import { FolderAssets, preloadAssets, imagePaths } from '../assets/project.ts';
import { assetPath, parseLayout } from '../model/schema.ts';
import type { Project } from '../model/types.ts';
import { blankRow, compile, type DocumentV2 } from './model.ts';

export type Media = Map<string, File>;
export function fileFor(path: string, data: Uint8Array) {
  const type = (
    {
      png: 'image/png',
      jpg: 'image/jpeg',
      jpeg: 'image/jpeg',
      svg: 'image/svg+xml',
      webp: 'image/webp',
    } as Record<string, string>
  )[path.split('.').pop()!.toLowerCase()];
  if (!type) throw Error('未知素材类型 ' + path);
  return new File([data as Uint8Array<ArrayBuffer>], path, { type });
}
export async function collect(p: Project) {
  const files: Media = new Map();
  await Promise.all(
    imagePaths(p.data, p.layout).map(async (path) => {
      const r = await fetch(p.assets.resolve(path));
      if (!r.ok) throw Error('读取素材失败 ' + path);
      files.set(path, fileFor(path, new Uint8Array(await r.arrayBuffer())));
    }),
  );
  return files;
}
export async function prepare(d: DocumentV2, files: Media): Promise<Project> {
  d.layout = parseLayout(d.layout);
  const data = compile(d);
  const assets = new FolderAssets(files);
  try {
    const layout = structuredClone(d.layout);
    for (const image of [d.openingImage, d.endingImage])
      if (image)
        layout.components.push({
          type: 'image',
          binding: { source: 'fixed', value: image },
          x: 0,
          y: 0,
          width: 1920,
          height: 1080,
          id: 'preload',
          z: 0,
        });
    await preloadAssets(assets, data, layout);
    return {
      manifest: { version: 1, name: d.name, theme: d.theme, data: 'data.json' },
      assets,
      layout: d.layout,
      data,
    };
  } catch (e) {
    assets.dispose();
    throw e;
  }
}
export async function pack(doc: DocumentV2, files: Media, template = false) {
  const d = structuredClone(doc);
  if (template) {
    d.template = true;
    if (d.flat)
      d.flat.pool = d.flat.pool.filter((p) =>
        d.layout.components.some((c) => c.binding.source === 'fixed' && c.binding.value === p),
      );
    d.stageIcons = d.data.records[0]?.rankImages as string[] | undefined;
    d.data.records = [];
  }
  const limit = 512 * 1024 * 1024;
  const entries: Record<string, Uint8Array> = Object.create(null);
  entries['project.json'] = strToU8(JSON.stringify(d));
  let size = entries['project.json'].length;
  if (size > limit) throw Error('工程数据超过 512 MB');
  for (const path of new Set([
    ...imagePaths(d.data, d.layout),
    ...(d.stageIcons ?? []),
    ...(d.flat?.pool ?? []),
    d.openingImage,
    d.endingImage,
  ])) {
    if (!path) continue;
    const file = files.get(assetPath(path));
    if (!file) throw Error('缺少图片 ' + path);
    size += file.size;
    if (size > limit) throw Error('工程解压后超过 512 MB');
    entries['media/' + path] = new Uint8Array(await file.arrayBuffer());
  }
  return zipSync(entries, { level: 1 });
}
export function unpack(bytes: Uint8Array) {
  let size = 0;
  const entries = unzipSync(bytes, {
    filter: (f) => {
      size += f.originalSize;
      if (size > 512 * 1024 * 1024) throw Error('工程解压后超过 512 MB');
      return f.name === 'project.json' || f.name.startsWith('media/');
    },
  });
  if (!entries['project.json']) throw Error('未找到 project.json');
  const doc: DocumentV2 = JSON.parse(strFromU8(entries['project.json']));
  if (doc.version !== 2) throw Error('不支持此工程版本');
  if (doc.template) {
    doc.data.records = doc.flat ? [] : [blankRow(doc.data, 'new-1', '选手 1')];
    if (!doc.flat && doc.stageIcons) doc.data.records[0].rankImages = doc.stageIcons;
    delete doc.stageIcons;
    doc.name += ' · 新作品';
    delete doc.template;
  }
  const files: Media = new Map();
  for (const [key, data] of Object.entries(entries)) {
    if (!key.startsWith('media/')) continue;
    const path = assetPath(key.slice(6));
    files.set(path, fileFor(path, data));
  }
  return { doc, files };
}
export function download(data: Blob, name: string) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(data);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
export async function sheet(file: File): Promise<unknown[][]> {
  if (/\.xlsx?$/i.test(file.name)) {
    const x = await import('@e965/xlsx');
    const book = x.read(await file.arrayBuffer(), { type: 'array', sheets: 0, sheetRows: 10001 });
    return x.utils.sheet_to_json(book.Sheets[book.SheetNames[0]], {
      header: 1,
      defval: '',
      blankrows: false,
    });
  }
  return parseText(await file.text());
}
export async function parseText(text: string) {
  const { default: csv } = await import('papaparse');
  const parsed = csv.parse<string[]>(text, {
    skipEmptyLines: 'greedy',
    delimitersToGuess: [',', '\t', ';'],
  });
  if (
    parsed.errors.some(
      (e) => e.code !== 'UndetectableDelimiter' || parsed.data.some((r) => r.length !== 1),
    )
  )
    throw Error('表格解析失败，请检查分隔符及引号');
  return parsed.data;
}
export async function excel(d: DocumentV2) {
  const x = await import('@e965/xlsx');
  const { dimensions, rankStages, records } = d.data;
  const labels = [
    'ID',
    '姓名',
    '队伍',
    '队伍成绩',
    '标题',
    ...dimensions.map((v) => v.label),
    ...rankStages.map((v) => v.label + '排名'),
  ];
  const rows = records.map((r) => [
    r.id,
    r.name,
    r.team,
    r.teamname,
    r.title,
    ...((r.points as number[]) ?? []),
    ...((r.rank as number[]) ?? []),
  ]);
  const ws = x.utils.aoa_to_sheet([labels, ...rows]);
  ws['!cols'] = labels.map(() => ({ wch: 17 }));
  dimensions.forEach((dim, j) => {
    if (dim.format === 'percent')
      rows.forEach((_, i) => {
        const c = ws[x.utils.encode_cell({ r: i + 1, c: j + 5 })];
        if (c) c.z = '0.00%';
      });
  });
  const book = x.utils.book_new();
  x.utils.book_append_sheet(book, ws, '选手');
  download(new Blob([x.write(book, { type: 'array', bookType: 'xlsx' })]), '雷达数据.xlsx');
}
