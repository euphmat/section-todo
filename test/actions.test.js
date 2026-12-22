'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { actions, toMarkdown } = require('../src/actions');

/** セクションとタスクの ID には、分かりやすいよう名前をそのまま使用する。「*」で始まるタスクは完了済みとする。 */
const build = (outline) =>
  Object.entries(outline).map(([name, titles]) => ({
    id: name,
    name,
    collapsed: false,
    tasks: titles.map((title) => {
      const text = title.replace('*', '');
      return { id: text, title: text, done: title.startsWith('*') };
    }),
  }));

const outline = (sections) =>
  Object.fromEntries(sections.map(({ name, tasks }) => [name, tasks.map((t) => (t.done ? '*' : '') + t.title)]));

test('セクションとタスクを末尾に追加する', () => {
  const sections = [];
  actions.addSection(sections, { name: ' A ' });
  actions.addSection(sections, { name: 'B' });
  actions.addTask(sections, { sectionId: sections[0].id, title: '1' });
  actions.addTask(sections, { sectionId: sections[0].id, title: '2' });
  assert.deepEqual(outline(sections), { A: ['1', '2'], B: [] });
});

test('名前・内容・完了・折りたたみを変更する', () => {
  const sections = build({ A: ['1', '2'] });
  actions.renameSection(sections, { id: 'A', name: 'A2' });
  actions.editTask(sections, { id: '1', title: '1 改' });
  actions.setDone(sections, { id: '2', done: true });
  actions.setCollapsed(sections, { id: 'A', collapsed: true });
  assert.deepEqual(outline(sections), { A2: ['1 改', '*2'] });
  assert.equal(sections[0].collapsed, true);
});

test('折りたたみ中のセクションにタスクを追加・移動すると展開する', () => {
  const sections = build({ A: ['1'], B: [] });
  sections[1].collapsed = true;
  actions.moveTask(sections, { id: '1', sectionId: 'B' });
  assert.equal(sections[1].collapsed, false);
  sections[0].collapsed = true;
  actions.addTask(sections, { sectionId: 'A', title: '2' });
  assert.equal(sections[0].collapsed, false);
});

for (const [label, params, expected] of [
  ['前へ', { id: '3', sectionId: 'A', beforeId: '1' }, { A: ['3', '1', '2'], B: ['4'] }],
  ['後ろへ', { id: '1', sectionId: 'A', beforeId: '3' }, { A: ['2', '1', '3'], B: ['4'] }],
  ['末尾へ', { id: '1', sectionId: 'A' }, { A: ['2', '3', '1'], B: ['4'] }],
  ['自身の位置へ', { id: '2', sectionId: 'A', beforeId: '2' }, { A: ['1', '2', '3'], B: ['4'] }],
  ['別のセクションの途中へ', { id: '2', sectionId: 'B', beforeId: '4' }, { A: ['1', '3'], B: ['2', '4'] }],
  ['別のセクションの末尾へ', { id: '2', sectionId: 'B' }, { A: ['1', '3'], B: ['4', '2'] }],
]) {
  test(`タスクを${label}移動する`, () => {
    const sections = build({ A: ['1', '2', '3'], B: ['4'] });
    actions.moveTask(sections, params);
    assert.deepEqual(outline(sections), expected);
  });
}

test('セクションを移動する', () => {
  const sections = build({ A: [], B: [], C: [] });
  const order = () => sections.map((s) => s.name).join('');
  actions.moveSection(sections, { id: 'C', beforeId: 'A' });
  assert.equal(order(), 'CAB');
  actions.moveSection(sections, { id: 'C' });
  assert.equal(order(), 'ABC');
  actions.moveSection(sections, { id: 'B', beforeId: 'B' });
  assert.equal(order(), 'ABC');
});

for (const [label, type, id, expected] of [
  ['タスク', 'deleteTask', '2', { A: ['*1', '*3', '4'], B: ['5'] }],
  ['完了済みタスク', 'deleteDoneTasks', 'A', { A: ['2', '4'], B: ['5'] }],
  ['セクション', 'deleteSection', 'A', { B: ['5'] }],
]) {
  test(`${label}を削除し、元の位置に戻せる`, () => {
    const before = { A: ['*1', '2', '*3', '4'], B: ['5'] };
    const sections = build(before);
    const undo = actions[type](sections, { id });
    assert.deepEqual(outline(sections), expected);
    // 保存時に JSON を経由するため、別のオブジェクトに対しても復元できる必要がある。
    const reloaded = JSON.parse(JSON.stringify(sections));
    undo.restore(reloaded);
    assert.deepEqual(outline(reloaded), before);
    assert.deepEqual(Object.keys(outline(reloaded)), ['A', 'B']);
  });
}

test('完了済みタスクがなければ何もしない', () => {
  const sections = build({ A: ['1'] });
  assert.equal(actions.deleteDoneTasks(sections, { id: 'A' }), undefined);
  assert.deepEqual(outline(sections), { A: ['1'] });
});

test('不正な入力や、存在しない対象はエラーとする', () => {
  const sections = build({ A: ['1'] });
  for (const title of ['', '  ', undefined, 1, {}]) {
    assert.throws(() => actions.addTask(sections, { sectionId: 'A', title }), /Enter some text/);
  }
  assert.throws(() => actions.editTask(sections, { id: 'x', title: 'a' }), /already been deleted/);
  assert.throws(() => actions.addTask(sections, { sectionId: 'x', title: 'a' }), /already been deleted/);
  assert.throws(() => actions.moveTask(sections, { id: '1', sectionId: 'x' }), /already been deleted/);
  assert.deepEqual(outline(sections), { A: ['1'] });
});

test('改行は空白に置き換え、記号はそのまま保存する', () => {
  const sections = build({ A: [] });
  actions.addTask(sections, { sectionId: 'A', title: '1 行目\r\n2 行目' });
  actions.addTask(sections, { sectionId: 'A', title: '<b>&amp;</b>' });
  assert.deepEqual(outline(sections), { A: ['1 行目 2 行目', '<b>&amp;</b>'] });
});

test('色とアイコンは、指定したもののみを変更し、null で解除する', () => {
  const sections = [{ id: 'A', name: 'A', collapsed: false, tasks: [] }];
  actions.styleSection(sections, { id: 'A', color: 'pink' });
  actions.styleSection(sections, { id: 'A', icon: 'star' });
  assert.deepEqual([sections[0].color, sections[0].icon], ['pink', 'star']);
  actions.styleSection(sections, { id: 'A', color: null });
  assert.ok(!('color' in sections[0]));
  assert.equal(sections[0].icon, 'star');
  assert.throws(() => actions.styleSection(sections, { id: 'A', color: 'x' }), /Unknown color/);
  assert.throws(() => actions.styleSection(sections, { id: 'A', icon: 'x' }), /Unknown icon/);
});

test('新しいセクションには、使用数が最も少ない色を割り当てる', () => {
  const sections = [];
  for (let i = 0; i < 9; i++) actions.addSection(sections, { name: `${i}`, autoColor: true });
  const colors = sections.map(({ color }) => color);
  assert.equal(new Set(colors.slice(0, 8)).size, 8);
  assert.equal(colors[8], colors[0]);
  actions.addSection(sections, { name: 'x', autoColor: false });
  assert.ok(!('color' in sections[9]));
});

test('設定に応じて、タスクを先頭に追加する', () => {
  const sections = [{ id: 'A', name: 'A', collapsed: false, tasks: [] }];
  for (const title of ['1', '2']) actions.addTask(sections, { sectionId: 'A', title, addToTop: true });
  assert.deepEqual(sections[0].tasks.map(({ title }) => title), ['2', '1']);
});

test('すべてのセクションを折りたたみ、すべて折りたたみ済みなら展開する', () => {
  const sections = [true, false].map((collapsed, i) => ({ id: `${i}`, name: 'A', collapsed, tasks: [] }));
  actions.toggleAll(sections);
  assert.deepEqual(sections.map(({ collapsed }) => collapsed), [true, true]);
  actions.toggleAll(sections);
  assert.deepEqual(sections.map(({ collapsed }) => collapsed), [false, false]);
});

test('セクションを Markdown のチェックリストに変換する', () => {
  const tasks = [{ id: '1', title: 'a', done: false }, { id: '2', title: 'b', done: true }];
  assert.equal(toMarkdown({ id: 'A', name: 'N', collapsed: false, tasks }), '## N\n\n- [ ] a\n- [x] b\n');
});
