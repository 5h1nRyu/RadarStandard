import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { compile, fromProject, tableDataset, moveAxis, scales } from '../src/studio/model.ts';
import { durationOf } from '../src/model/timeline.ts';
import { pack, unpack, fileFor } from '../src/studio/files.ts';

function demo() {
  const read = (name: string) =>
    JSON.parse(readFileSync('public/works/example/' + name + '.json', 'utf8'));
  return fromProject(
    {
      manifest: read('work'),
      data: read('data'),
      layout: read('layout'),
      assets: { resolve: (s) => s, dispose() {} },
    },
    true,
  );
}
test('40 players, 3 generated pages, 10 team entrances and original duration', () => {
  const d = demo(),
    result = compile(d);
  assert.equal(d.data.records.length, 40);
  assert.equal(result.records.length, 43);
  assert.equal(result.records.slice(3).filter((r) => r.playEntranceAnimation).length, 10);
  assert.equal(durationOf(result), 210500);
  assert.ok(Math.abs(result.dimensions[0].min + 947.74) < 1e-6);
  assert.ok(Math.abs(result.dimensions[0].max - 429.46) < 1e-6);
  assert.ok(Math.abs(result.dimensions[0].average) < 1e-9);
  d.data.dimensions[0].reverse = true;
  const s = scales(d)[0];
  assert.ok(Math.abs((s.max + 672.3) / (s.max - s.min) - 1.2) < 1e-8);
});
test('table header mapping, percent, equal columns, missing ranks, reorder', () => {
  const d = demo();
  const keys = ['姓名', '队伍', '得点', '胜率', '局数', '常规赛排名'];
  d.data = tableDataset([keys, ['甲', 'A', 10, '25%', 5, 1], ['乙', 'B', 20, 0.5, 5, '-']], d.data);
  assert.deepEqual(d.data.records[1].rank, [0]);
  moveAxis(d, 1, 0);
  assert.deepEqual(d.data.records[0].points, [0.25, 10, 5]);
  const result = compile(d);
  assert.equal(result.dimensions[0].average, 0.375);
  assert.ok(result.dimensions[2].min < 5 && result.dimensions[2].max > 5);
  assert.throws(() => tableDataset([keys, ['甲', 'A', 2, '', 1, 1]], d.data), /胜率/);
  assert.throws(
    () => tableDataset([keys, ['甲', 'A', 2, 1, 1, 1], ['甲', 'B', 3, 1, 1, 1]], d.data),
    /重复/,
  );
});
test('portable project embeds images, template excludes players, rejected malformed archives', async () => {
  const d = demo();
  const files = new Map<string, File>();
  for (const r of d.data.records)
    for (const p of [r.photo as string, r.logo as string, ...(r.rankImages as string[])]) {
      files.set(p, fileFor(p, readFileSync('public/works/example/' + p)));
    }
  const project = unpack(await pack(d, files));
  assert.equal(project.files.size, 45);
  assert.equal(durationOf(compile(project.doc)), 210500);
  const template = unpack(await pack(d, files, true));
  assert.equal(template.files.size, 4);
  assert(![...template.files.keys()].some((k) => k.includes('player')));
  assert.equal(template.doc.data.records.length, 1);
  assert.equal(compile(template.doc).records.length, 4);
  assert.throws(() => unpack(new Uint8Array([0, 1, 2])));
  await assert.rejects(pack(d, new Map()), /缺少/);
});
