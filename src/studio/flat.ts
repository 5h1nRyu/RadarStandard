import type { Dataset, Dimension, PlayerRecord } from '../model/types.ts';
import { COMPONENTS } from '../model/registry.ts';
import { emptyLayout, parseDataset, validateBindings, assetPath } from '../model/schema.ts';
import type { DocumentV2 } from './model.ts';

export interface Column {
  id: string;
  label: string;
  kind: 'text' | 'number' | 'image';
}
export interface Link {
  ids: string[];
  mode: 'classic' | 'standard' | 'manual';
  axes: Dimension[];
  grid: number;
  average: boolean;
  highlight: boolean;
}
export interface Flat {
  columns: Column[];
  links: Record<string, Link>;
  pool: string[];
  display?: string;
}
export function fresh(): DocumentV2 {
  return {
    version: 2,
    name: '未命名工程',
    theme: 'classic',
    layout: emptyLayout(),
    flat: { columns: [], links: {}, pool: [] },
    data: {
      version: 1,
      name: '记录',
      fields: {},
      dimensions: [],
      rankStages: [],
      records: [],
      defaultDuration: 5000,
    },
    mode: 'classic',
    average: true,
    intro: false,
    introMs: 3500,
    entrance: 'first',
    opening: '',
    ending: '',
    cardMs: 3000,
  };
}
export function used(d: DocumentV2) {
  const ids = new Set(
    d.layout.components.flatMap((c) =>
      c.binding.source === 'field' ? (d.flat!.links[c.id]?.ids ?? []) : [],
    ),
  );
  return d.flat!.columns.filter((f) => ids.has(f.id));
}
export function title(d: DocumentV2, r: PlayerRecord, i: number) {
  const key = d.flat?.display;
  return String((key && r[key]) || '记录 ' + (i + 1));
}
export function stem(v: unknown) {
  return String(v ?? '')
    .split('/')
    .pop()!
    .replace(/\.(jpg|jpeg|webp|svg|png)$/i, '')
    .toLowerCase()
    .replace(/\s/g, '');
}
export function resolveImage(d: DocumentV2, v: unknown) {
  if (!v) return '';
  return (
    d.flat!.pool.find((p) => p === v || p.slice(6) === v) ??
    d.flat!.pool.find((p) => stem(p) === stem(v)) ??
    ''
  );
}
export function missing(d: DocumentV2) {
  for (const f of used(d)) {
    if (!d.data.records.length) return '请先添加记录或导入数据';
    const i = d.data.records.findIndex((r) =>
      f.kind === 'image' ? !resolveImage(d, r[f.id]) : r[f.id] == null || r[f.id] === '',
    );
    if (i >= 0) return '第 ' + (i + 1) + ' 行「' + f.label + '」未填写或未匹配';
  }
  return '';
}
export function numeric(value: unknown, label: string) {
  const s = String(value ?? '')
    .trim()
    .replace('％', '%');
  if (!s) return '';
  const v = s.endsWith('%') ? Number(s.slice(0, -1)) / 100 : Number(s);
  if (!Number.isFinite(v) || s === '%') throw Error(label + ' 需要数值');
  return v;
}
export function importRows(d: DocumentV2, rows: unknown[][]) {
  const cols = used(d);
  if (!cols.length) throw Error('请先在设计中为组件创建字段');
  if (rows.length < 2 || rows.length > 10000) throw Error('需要表头和 1 至 9999 条记录');
  const header = rows[0].map((x) => String(x ?? '').trim());
  if (new Set(header).size !== header.length) throw Error('表头不能重复');
  const missing = cols.filter((f) => !header.includes(f.label) && f.kind !== 'image');
  if (missing.length) throw Error('缺少列：' + missing.map((x) => x.label).join('、'));
  const selected = d
    .flat!.columns.map((f) => ({ f, j: header.indexOf(f.label) }))
    .filter((x) => x.j >= 0);
  const records: PlayerRecord[] = [];
  for (const [index, row] of rows.slice(1).entries()) {
    if (!row.some((x) => String(x ?? '').trim())) continue;
    const r: PlayerRecord = { id: crypto.randomUUID() };
    for (const { f, j } of selected) {
      const v = String(row[j] ?? '').trim();
      r[f.id] = f.kind === 'number' ? numeric(v, '第 ' + (index + 2) + ' 行 ' + f.label) : v;
    }
    records.push(r);
  }
  if (!records.length) throw Error('没有数据行');
  d.data.records = records;
}
export function axisRange(axis: Dimension, mode: Link['mode'], values: number[]) {
  if (mode === 'manual') {
    if (![axis.min, axis.max, axis.average].every(Number.isFinite) || axis.max <= axis.min)
      throw Error('手动刻度上限必须大于下限');
    return axis;
  }
  if (!values.length) return { ...axis, min: 0, max: 100, average: 50 };
  const lo = Math.min(...values),
    hi = Math.max(...values);
  const pad = lo === hi ? Math.abs(lo) * 0.1 || 1 : 0;
  const shift = mode === 'classic' ? (hi - lo) * 0.2 * (axis.reverse ? -1 : 1) : 0;
  return {
    ...axis,
    min: lo - shift - pad,
    max: hi - shift + pad,
    average: values.reduce((s, n) => s + n, 0) / values.length,
  };
}
export function compileFlat(d: DocumentV2) {
  const flat = d.flat!;
  if (!d.name.trim()) throw Error('工程名不能为空');
  for (const p of flat.pool) assetPath(p);
  if (
    flat.columns.some(
      (f) =>
        !/^f[a-z0-9-]+$/i.test(f.id) ||
        !f.label.trim() ||
        !['text', 'image', 'number'].includes(f.kind),
    )
  )
    throw Error('字段定义无效');
  if (flat.display && !used(d).some((f) => f.id === flat.display)) flat.display = undefined;
  const source = d.data.records.length ? d.data.records : [{ id: 'preview' } as PlayerRecord];
  const records: PlayerRecord[] = source.map((r, i) => ({
    id: r.id,
    name: title(d, r, i),
    duration: r.duration,
    playEntranceAnimation: i === 0 || d.entrance === 'all',
  }));
  const data: Dataset = {
    ...d.data,
    records,
    fields: {},
    dimensions: [],
    rankStages: [],
    views: {},
  };
  const columns = new Map(flat.columns.map((f) => [f.id, f]));
  for (const c of d.layout.components) {
    if (c.binding.source !== 'field') continue;
    const key = c.binding.field,
      link = flat.links[c.id];
    const kind = COMPONENTS[c.type].kind!;
    if (!link || !link.ids.length || key !== 'bind_' + c.id)
      throw Error('组件缺少字段，请重新绑定');
    const cols = link.ids.map((id) => {
      const f = columns.get(id);
      if (!f) throw Error('找不到组件字段');
      return f;
    });
    if (c.type === 'radar' && cols.length < 3) throw Error('雷达图至少需要三个数值字段');
    data.fields[key] = { label: cols.map((f) => f.label).join('、'), kind };
    const dims = cols.map((f, i) =>
      axisRange(
        link.axes[i],
        link.mode,
        source
          .map((r) => r[f.id])
          .filter((v): v is number => typeof v === 'number' && Number.isFinite(v)),
      ),
    );
    data.views![c.id] = {
      dimensions: dims,
      rankStages: cols.map((f) => ({
        label: f.label,
        total: Math.max(
          1,
          source.filter((r) => Number(r[f.id]) > 0).length,
          ...source.map((r) => Number(r[f.id]) || 0),
        ),
      })),
      grid: link.grid,
      highlight: link.highlight,
      showAverage: link.average,
    };
    source.forEach((r, i) => {
      const v = r[cols[0].id];
      if (kind === 'text') records[i][key] = v == null ? cols[0].label : String(v);
      else if (kind === 'image') records[i][key] = resolveImage(d, v);
      else if (kind === 'images') records[i][key] = cols.map((f) => resolveImage(d, r[f.id]));
      else
        records[i][key] = cols.map((f, j) =>
          typeof r[f.id] === 'number'
            ? r[f.id]
            : source[0].id === 'preview'
              ? 40 + ((j * 29) % 55)
              : 0,
        );
    });
  }
  function card(id: string, text: string, image?: string) {
    return {
      ...records[0],
      id,
      studioCard: text,
      studioImage: image,
      playEntranceAnimation: true,
      duration: d.cardMs,
    };
  }
  if (d.opening || d.openingImage) records.unshift(card('__open', d.opening, d.openingImage));
  if (d.ending || d.endingImage) records.push(card('__end', d.ending, d.endingImage));
  const result = parseDataset(data, true);
  validateBindings(d.layout, result);
  return result;
}
