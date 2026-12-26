import type { Dataset, Layout, PlayerRecord, Project } from '../model/types.ts';
import { parseDataset, parseLayout, validateBindings } from '../model/schema.ts';

import { compileFlat, type Flat } from './flat.ts';
export interface DocumentV2 {
  flat?: Flat;
  version: 2;
  name: string;
  theme: string;
  layout: Layout;
  data: Dataset;
  mode: 'classic' | 'standard' | 'manual';
  intro: boolean;
  introMs: number;
  entrance: 'team' | 'first' | 'all' | 'original';
  average: boolean;
  opening: string;
  ending: string;
  cardMs: number;
  template?: boolean;
  stageIcons?: string[];
  openingImage?: string;
  endingImage?: string;
}
export function fromProject(p: Project, example = false): DocumentV2 {
  const data = structuredClone(p.data);
  if (example) {
    data.records.splice(0, 3);
    data.fields.team = { kind: 'text', label: '队伍' };
    data.fields.teamname.label = '队伍成绩';
    data.records.forEach((r, i) => {
      r.team = '第' + (1 + Math.floor(i / 4)) + '组';
      delete r.duration;
      delete r.playEntranceAnimation;
    });
  }
  return {
    version: 2,
    name: example ? '赛季回顾 · 示例' : p.manifest.name,
    theme: p.manifest.theme,
    layout: p.layout,
    data,
    mode: example ? 'classic' : 'manual',
    intro: example,
    introMs: 3500,
    entrance: example ? 'team' : 'original',
    average: true,
    opening: '',
    ending: '',
    cardMs: 3000,
  };
}
export function values(data: Dataset, i: number) {
  const a = data.records.map((r) => (r.points as number[])?.[i]);
  if (a.some((v) => !Number.isFinite(v)))
    throw Error('请补齐「' + data.dimensions[i].label + '」的数据');
  const min = a.reduce((m, x) => Math.min(m, x)),
    max = a.reduce((m, x) => Math.max(m, x));
  return { min, max, average: a.reduce((s, v) => s + v, 0) / a.length };
}
export function scales(d: DocumentV2) {
  return d.data.dimensions.map((dim, i) => {
    if (d.mode === 'manual') return { ...dim };
    const { min, max, average } = values(d.data, i);
    if (min === max) {
      const pad = Math.abs(min) * 0.1 || 1;
      return { ...dim, min: min - pad, max: max + pad, average };
    }
    const shift = d.mode === 'classic' ? (max - min) * 0.2 * (dim.reverse ? -1 : 1) : 0;
    return { ...dim, min: min - shift, max: max - shift, average };
  });
}
export function compile(d: DocumentV2): Dataset {
  if (d.flat) return compileFlat(d);
  if (d.version !== 2 || !d.name.trim() || !['manual', 'standard', 'classic'].includes(d.mode))
    throw Error('工程格式不正确');
  const data = parseDataset(d.data);
  for (const r of data.records) {
    delete r.studioCard;
    delete r.studioImage;
  }
  if (data.morphMs !== undefined && (!Number.isFinite(data.morphMs) || data.morphMs < 1))
    throw Error('形变时间无效');
  data.dimensions = scales(d);
  const players = data.records;
  const records: PlayerRecord[] = [];
  function slide(id: string, title: string, ms: number, points: number[], card = false) {
    const row: PlayerRecord = {
      id: '__studio_' + id,
      title,
      name: title,
      duration: ms,
      points,
      hideAvg: id !== 'avg',
      playEntranceAnimation: id === 'min' || card,
      noAnimation: !card && id !== 'min',
    };
    if (card) {
      row.studioCard = title;
      row.studioImage = id === 'opening' ? d.openingImage : d.endingImage;
    }
    for (const [key, field] of Object.entries(data.fields)) {
      if (field.kind === 'numbers' && key !== 'points')
        row[key] = d.layout.components.some(
          (c) => c.type === 'ranks' && c.binding.source === 'field' && c.binding.field === key,
        )
          ? data.rankStages.map(() => 0)
          : points;
      if (field.kind === 'images') row[key] = players[0][key] ?? data.rankStages.map(() => '');
    }
    records.push(row);
  }
  const av = data.dimensions.map((x) => x.average);
  if (d.opening || d.openingImage) slide('opening', d.opening, d.cardMs, av, true);
  if (d.intro) {
    slide(
      'min',
      '最小刻度',
      d.introMs,
      data.dimensions.map((x, i) => {
        const s = values(data, i);
        return x.reverse ? s.max : s.min;
      }),
    );
    slide(
      'max',
      '最大刻度',
      d.introMs,
      data.dimensions.map((x) => (x.reverse ? x.min : x.max)),
    );
    slide('avg', '选手均值', d.introMs, av);
  }
  players.forEach((r, i) => {
    if (d.entrance !== 'original') {
      r.playEntranceAnimation =
        i === 0 ||
        d.entrance === 'all' ||
        (d.entrance === 'team' && r.team !== players[i - 1].team);
      delete r.noAnimation;
    }
    if (!d.average) r.hideAvg = true;
    records.push(r);
  });
  if (d.ending || d.endingImage) slide('ending', d.ending, d.cardMs, av, true);
  const result = parseDataset({ ...data, records });
  validateBindings(parseLayout(d.layout), result);
  return result;
}

export function blankRow(data: Dataset, id: string, name: string): PlayerRecord {
  const r: PlayerRecord = { id, name };
  for (const [k, v] of Object.entries(data.fields)) {
    if (v.kind === 'numbers')
      r[k] = (k === 'rank' ? data.rankStages : data.dimensions).map(() => 0);
    if (v.kind === 'images') r[k] = data.rankStages.map(() => '');
  }
  return r;
}
export function move<T>(list: T[], from: number, to: number) {
  if (to >= 0 && to < list.length) list.splice(to, 0, ...list.splice(from, 1));
}
export function moveAxis(d: DocumentV2, i: number, to: number) {
  move(d.data.dimensions, i, to);
  const keys = new Set(['points']);
  for (const c of d.layout.components)
    if (['info', 'radar'].includes(c.type) && c.binding.source === 'field')
      keys.add(c.binding.field);
  for (const row of d.data.records)
    for (const key of keys) if (Array.isArray(row[key])) move(row[key], i, to);
}
export function safeNumber(v: unknown, label: string) {
  const t = String(v ?? '')
    .trim()
    .replace('％', '%');
  const n = t.endsWith('%') ? Number(t.slice(0, -1)) / 100 : Number(t);
  if (!t || t === '%' || !Number.isFinite(n)) throw Error(label + ' 需要数字或百分比');
  return n;
}
export function tableDataset(rows: unknown[][], prior: Dataset): Dataset {
  const [header, ...body] = rows;
  if (!header || !body.length) throw Error('需要表头和至少一位选手');
  if (rows.length > 10000) throw Error('表格超过 9999 位选手');
  const keys = Array.from(header, (x) => String(x ?? '').trim());
  if (new Set(keys).size !== keys.length || keys.includes(''))
    throw Error('请检查空白或重复的列名');
  const special = ['ID', '姓名', '队伍', '队伍成绩', '标题'];
  if (!keys.includes('姓名')) throw Error('表头需要「姓名」列');
  const ranks = keys.filter((k) => k.endsWith('排名'));
  const metrics = keys.filter((k) => !special.includes(k) && !ranks.includes(k));
  if (metrics.length < 3) throw Error('至少需要三列雷达指标');
  const fields: Dataset['fields'] = {};
  for (const [k, label] of Object.entries({
    name: '姓名',
    team: '队伍',
    teamname: '队伍成绩',
    title: '标题',
    points: '雷达分数',
    rank: '阶段排名',
    rankImages: '阶段图片',
    photo: '选手照片',
    logo: '队标',
  })) {
    fields[k] = {
      label,
      kind:
        k === 'points' || k === 'rank'
          ? 'numbers'
          : k === 'rankImages'
            ? 'images'
            : k === 'photo' || k === 'logo'
              ? 'image'
              : 'text',
    };
  }
  const previous = new Map(prior.records.map((p) => [p.id, p]));
  const logos = new Map(prior.records.filter((r) => r.logo).map((r) => [r.team, r.logo]));
  const records = body
    .filter((r) => r.some((v) => String(v ?? '').trim()))
    .map((r, i) => {
      const cell = (key: string) => String(r[keys.indexOf(key)] ?? '').trim();
      const name = cell('姓名');
      if (!name) throw Error('第 ' + (i + 2) + ' 行缺少姓名');
      const num = (k: string) => safeNumber(cell(k), name + ' · ' + k);
      const id = cell('ID') || name;
      const old = previous.get(id);
      const team = cell('队伍');
      return {
        name,
        id,
        team,
        teamname: cell('队伍成绩') || team,
        title: cell('标题'),
        photo: old?.name === name ? old.photo : undefined,
        logo: team ? logos.get(team) : undefined,
        points: metrics.map(num),
        rank: ranks.map((k) => (cell(k) && cell(k) !== '-' ? num(k) : 0)),
        rankImages: ranks.map((k) => {
          const j = prior.rankStages.findIndex((s) => s.label === k.slice(0, -2));
          return (prior.records[0]?.rankImages as string[])?.[j] || '';
        }),
      };
    });
  return parseDataset({
    version: 1,
    name: '选手数据',
    fields,
    defaultDuration: prior.defaultDuration,
    morphMs: prior.morphMs,
    grid: prior.grid,
    highlight: prior.highlight,
    dimensions: metrics.map(
      (label) =>
        prior.dimensions.find((x) => x.label === label) ?? {
          label,
          min: 0,
          max: 1,
          average: 0,
          format: label.endsWith('率') ? 'percent' : 'number',
          decimals: 1,
        },
    ),
    rankStages: ranks.map((k, j) => ({
      label: k.slice(0, -2),
      total: records.reduce(
        (n, r) => Math.max(n, r.rank[j]),
        Math.max(1, records.filter((r) => r.rank[j]).length),
      ),
    })),
    records,
  });
}
