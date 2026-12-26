import fs from 'node:fs';
import * as x from '@e965/xlsx';
import { zipSync, strToU8 } from 'fflate';
const root = 'public/works/example/';
const data = JSON.parse(fs.readFileSync(root + 'data.json', 'utf8'));
const contents = {};
const image = (p) => {
  const file = p.split('/').pop();
  contents['images/' + file] = fs.readFileSync(root + p);
  return file;
};
const metrics = data.dimensions.map((x) => x.label);
const ranks = data.rankStages.map((x) => x.label + '排名');
const stages = data.rankStages.map((x) => x.label + '图标');
const labels = ['姓名', '队伍成绩', ...metrics, ...ranks, '照片', '标志', ...stages];
const rows = data.records
  .slice(3)
  .map((r) => [
    r.name,
    r.teamname,
    ...r.points,
    ...r.rank,
    image(r.photo),
    image(r.logo),
    ...r.rankImages.map(image),
  ]);
const ws = x.utils.aoa_to_sheet([labels, ...rows]);
ws['!cols'] = labels.map(() => ({ wch: 19 }));
for (let i = 0; i < rows.length; i++) for (const k of ['D', 'E', 'F']) ws[k + (i + 2)].z = '0.00%';
const wb = x.utils.book_new();
x.utils.book_append_sheet(wb, ws, '数据');
contents['records.xlsx'] = x.write(wb, { bookType: 'xlsx', type: 'buffer' });
contents['records.csv'] = strToU8(
  '\uFEFF' +
    [labels, ...rows]
      .map((row) => row.map((v) => '"' + String(v).replaceAll('"', '""') + '"').join(','))
      .join('\r\n'),
);
contents['README.txt'] = strToU8(
  '\uFEFF' +
    `从空白工程测试 · RadarStandard 2.1

请先解压本包。使用首页「新建工程」，不要选择「查看赛季示例」或「导入 v1 作品文件夹」。

1. 设计
选择雷达图，点击「配置并添加组件」。复制下行填入新字段名称，再点击「添加到画布」。
${metrics.join('，')}
再加横排文字，创建文本字段「姓名」。加图片，创建图片字段「照片」。拖动画布上的组件，分开摆放。

2. 数据
导入 records.xlsx 或 records.csv，二选一。核对共有 40 条记录，第一条石井 一馬，一位率 33%。可把记录名称设为姓名。
表头要与字段名一致，只读取已定义的字段，未添加的组件无需准备数据。

3. 素材
点击「导入文件夹」选择 images。根据照片列中的文件名匹配。也可以在第 1 步之前导入这个文件夹。
本包内有 40 张带姓名的占位照片、一个共用示意标志和四个阶段图，均来自仓库示例，并非真人照片或正式队标。

4. 编排与导出
默认每条 5 秒，40 条共 200 秒。本表不含旧示例的 3 条刻度说明。全屏预览用 Esc 退出。
初测建议导出 0 至 2 秒 MP4 或选择当前画面 PNG。保存 .radar 后可关闭再打开验证。

5. 进阶测试
新增第二张雷达图，逐项从已有字段选用一位率、连对率、避四率，换用标准刻度。无需重复填表。
删除第二张图时仍被第一张图引用的列会保持使用。删除照片组件后，原有照片列会列为未使用，仍可重新绑定。
如需更多内容，可在导入前按下列配置创建组件。如果导入后才新建列，需要再次导入表格补齐，新导入将替换表格记录。
横排文字 · 文本字段　队伍成绩
数值面板 · 数值字段　${metrics.join('，')}
排名面板 · 数值字段　${ranks.join('，')}
图标 · 图片字段　标志
图片列表 · 图片字段　${stages.join('，')}
进度条 · 选择单条或整体，无需列
另建一个工程只添加固定文字，即可直接预览和导出，不需要雷达图或任何数据文件。
`,
);
fs.mkdirSync('release', { recursive: true });
fs.writeFileSync('release/RadarStandard-Example.zip', zipSync(contents));
