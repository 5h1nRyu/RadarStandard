import { COMPONENTS } from '../model/registry.ts';
import type { ComponentConfig, ComponentType, Dimension } from '../model/types.ts';
import type { DocumentV2 } from './model.ts';
import type { Column, Link } from './flat.ts';
export const labels: Record<ComponentType, string> = {
  radar: '雷达图',
  info: '数值面板',
  text: '横排文字',
  verticalText: '竖排文字',
  image: '图片',
  icon: '图标',
  ranks: '排名面板',
  rankImages: '图片列表',
  progress: '横向进度条',
  verticalProgress: '竖向进度条',
};
export function configure(d: DocumentV2, type: ComponentType, old?: ComponentConfig) {
  const flat = d.flat!,
    def = COMPONENTS[type],
    id = old?.id ?? crypto.randomUUID();
  const multi = def.kind === 'numbers' || def.kind === 'images';
  const link: Link = flat.links[id] ?? {
    ids: [],
    axes: [],
    mode: 'classic',
    grid: 5,
    average: true,
    highlight: true,
  };
  const modal = document.createElement('dialog');
  modal.className = 'creator';
  modal.innerHTML = `<form><h1>${old ? '编辑' : '添加'} · ${labels[type]}</h1>
 <label>内容来源<select name="source"></select></label>
 <div class="fixed"></div><div class="fields">
 <p>${multi ? '逐项添加已有字段，或用逗号分隔多个新字段。顺序与画面一致。' : '输入新字段名称，或选择已有字段。'}</p>
 <div class="tools"><select name="choices"></select><button type="button" id="reuse">选用</button></div>
 <div class="tools"><input name="names" placeholder="新字段名称"><button type="button" id="createField">新建字段</button></div>
 <div class="chosen"></div>
 <div class="style"><label>刻度<select name="scale"><option value="classic">经典 · 20% — 120%</option><option value="standard">标准 · 0% — 100%</option><option value="manual">手动上下限和均值</option></select></label>
 <div class="tools">网格 <input type="number" min="1" max="20" name="grid"><label><input type="checkbox" name="average">均值线</label><label><input type="checkbox" name="highlight">高值高亮</label></div></div>
 </div><p class="error"></p><div class="tools"><button type="button" id="dismiss">取消</button><button class="main">${old ? '应用修改' : '添加到画布'}</button></div></form>`;
  document.body.append(modal);
  const form = modal.querySelector('form')!;
  const get = (k: string) => form.elements.namedItem(k) as HTMLInputElement;
  const source = get('source') as unknown as HTMLSelectElement;
  const choices = get('choices') as unknown as HTMLSelectElement;
  const err = modal.querySelector('.error')!;
  const fixed = modal.querySelector<HTMLElement>('.fixed')!;
  const image = def.kind === 'image';
  const constant = document.createElement(image ? 'select' : 'input');
  if (constant instanceof HTMLSelectElement) {
    constant.add(new Option('从素材库选择图片', ''));
    for (const p of flat.pool) constant.add(new Option(p.slice(6), p));
  } else constant.placeholder = '固定文字';
  fixed.append(constant);
  const prior = old?.binding;
  if (def.timeline) {
    source.add(new Option('单条记录进度', 'item'));
    source.add(new Option('整体进度', 'global'));
    if (prior?.source === 'timeline') source.value = prior.scope;
  } else {
    if (def.kind === 'text') source.add(new Option('文本字段', 'text'));
    if (image || def.kind === 'images') source.add(new Option('图片字段', 'image'));
    else source.add(new Option('数值字段', 'number'));
    if (!multi) source.add(new Option(image ? '固定图片（请先导入素材库）' : '固定文字', 'fixed'));
    if (prior?.source === 'fixed') {
      source.value = 'fixed';
      constant.value = prior.value;
    } else if (link.ids.length) source.value = flat.columns.find((f) => f.id === link.ids[0])!.kind;
  }
  const scale = get('scale');
  scale.value = link.mode;
  get('grid').value = String(link.grid);
  get('average').checked = link.average;
  get('highlight').checked = link.highlight;
  modal.querySelector<HTMLElement>('.style')!.hidden = type !== 'radar';
  const lookup = (key: string) => flat.columns.find((f) => f.id === key)!;
  function add(f: Column) {
    if (link.ids.includes(f.id)) return;
    if (!multi) {
      link.ids = [];
      link.axes = [];
    }
    link.ids.push(f.id);
    const pct = f.label.endsWith('率');
    link.axes.push({
      label: f.label,
      min: 0,
      max: type === 'ranks' ? 1 : pct ? 1 : 100,
      average: pct ? 0.5 : 50,
      format: pct ? 'percent' : 'number',
      decimals: pct ? 0 : 1,
    });
  }
  function draw() {
    fixed.hidden = source.value !== 'fixed';
    modal.querySelector<HTMLElement>('.fields')!.hidden = !!def.timeline || !fixed.hidden;
    choices.replaceChildren(new Option('选择已有字段', ''));
    for (const col of flat.columns)
      if (col.kind === source.value && !link.ids.includes(col.id))
        choices.add(new Option(col.label, col.id));
    const list = modal.querySelector('.chosen')!;
    list.replaceChildren();
    link.ids.forEach((key, i) => {
      const axis = link.axes[i];
      const row = document.createElement('div');
      row.className = 'tools fieldrow';
      const name = document.createElement('strong');
      name.textContent = lookup(key).label;
      row.append(name);
      function button(label: string, fn: () => void) {
        const b = document.createElement('button');
        b.type = 'button';
        b.textContent = label;
        b.onclick = () => {
          fn();
          draw();
        };
        row.append(b);
      }
      function number(
        label: string,
        k: keyof Pick<Dimension, 'min' | 'max' | 'average' | 'decimals'>,
      ) {
        const el = document.createElement('input');
        el.type = 'number';
        el.value = String(axis[k] ?? 0);
        el.step = 'any';
        el.required = true;
        if (k === 'decimals') {
          el.min = '0';
          el.max = '8';
          el.step = '1';
        }
        el.oninput = () => (axis[k] = el.valueAsNumber);
        row.append(label, el);
      }
      if (type === 'radar' || type === 'info') {
        const fmt = document.createElement('select');
        fmt.add(new Option('数值', 'number'));
        fmt.add(new Option('百分比', 'percent'));
        fmt.value = axis.format ?? 'number';
        fmt.onchange = () => (axis.format = fmt.value as Dimension['format']);
        row.append(fmt);
        number('小数', 'decimals');
        if (type === 'radar') {
          const rev = document.createElement('input');
          rev.type = 'checkbox';
          rev.checked = !!axis.reverse;
          rev.onchange = () => (axis.reverse = rev.checked);
          row.append(rev, '反向');
          if (scale.value === 'manual') {
            number('下限', 'min');
            number('上限', 'max');
            number('均值', 'average');
          }
        }
      }
      if (i)
        button('↑', () => {
          link.ids.splice(i - 1, 0, link.ids.splice(i, 1)[0]);
          link.axes.splice(i - 1, 0, link.axes.splice(i, 1)[0]);
        });
      button('×', () => {
        link.ids.splice(i, 1);
        link.axes.splice(i, 1);
      });
      list.append(row);
    });
  }
  source.onchange = () => {
    link.ids = [];
    link.axes = [];
    draw();
  };
  scale.onchange = draw;
  modal.querySelector<HTMLButtonElement>('#reuse')!.onclick = () => {
    if (choices.value) {
      add(lookup(choices.value));
      draw();
    }
  };
  function create() {
    const names = get('names')
      .value.split(/[,，、\n]/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (!multi && names.length > 1) throw Error('此组件只使用一个字段');
    for (const label of names) {
      const prior = flat.columns.find((c) => c.label === label);
      if (prior && prior.kind !== source.value) throw Error(label + ' 已用于其他字段类型');
      const f = prior ?? {
        label,
        id: 'f' + crypto.randomUUID(),
        kind: source.value as Column['kind'],
      };
      if (!prior) flat.columns.push(f);
      add(f);
    }
    get('names').value = '';
    draw();
  }
  modal.querySelector<HTMLButtonElement>('#createField')!.onclick = () => {
    try {
      create();
    } catch (e) {
      err.textContent = String(e);
    }
  };
  modal.querySelector<HTMLButtonElement>('#dismiss')!.onclick = () => modal.close();
  draw();
  return new Promise<string | null>((resolve) => {
    modal.onclose = () => {
      resolve(modal.returnValue || null);
      modal.remove();
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      try {
        let binding: ComponentConfig['binding'];
        if (def.timeline)
          binding = { source: 'timeline', scope: source.value as 'item' | 'global' };
        else if (source.value === 'fixed') {
          if (!constant.value) throw Error('请填写固定内容或先在素材页导入图片');
          binding = { source: 'fixed', value: constant.value };
        } else {
          if (get('names').value.trim()) create();
          else if (choices.value) add(lookup(choices.value));
          if (!link.ids.length || (type === 'radar' && link.ids.length < 3))
            throw Error(type === 'radar' ? '雷达图至少选择三个数值字段' : '请选择或新建字段');
          link.grid = Number(get('grid').value);
          link.average = get('average').checked;
          link.highlight = get('highlight').checked;
          link.mode = scale.value as Link['mode'];
          if (link.mode === 'manual' && link.axes.some((x) => x.min >= x.max))
            throw Error('上限必须大于下限');
          flat.links[id] = link;
          binding = { source: 'field', field: 'bind_' + id };
        }
        if (old) old.binding = binding;
        else {
          const n = d.layout.components.length;
          d.layout.components.push({
            id,
            type,
            binding,
            x: 80 + (n % 7) * 60,
            y: 80 + (n % 6) * 40,
            width: def.width,
            height: def.height,
            z: Math.max(0, ...d.layout.components.map((c) => c.z)) + 1,
          });
        }
        modal.close(id);
      } catch (e) {
        err.textContent = String(e);
      }
    };
    modal.showModal();
  });
}
