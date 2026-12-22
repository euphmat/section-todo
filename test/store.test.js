'use strict';

const { test, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { TodoStore } = require('../src/store');

let dir;
let file;
let store;

beforeEach(async () => {
  dir = await fs.mkdtemp(path.join(os.tmpdir(), 'sidebar-todo-'));
  file = path.join(dir, 'storage', 'todo.json');
  store = new TodoStore(file);
});

afterEach(() => fs.rm(dir, { recursive: true, force: true }));

const add = (id) => (sections) => void sections.push({ id, name: id, collapsed: false, tasks: [] });
const ids = (target = store) => target.sections.map((section) => section.id).join('');

async function writeFile(content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test('ファイルがなければ空の状態で始まる', async () => {
  assert.equal(await store.load(), false);
  assert.deepEqual(store.sections, []);
});

test('変更を保存し、別のインスタンスで読み込める', async () => {
  assert.equal(await store.update((sections) => sections.push({ id: 'A', name: '名前', collapsed: true, tasks: [{ id: '1', title: '題', done: true }] })), 1);
  const reopened = new TodoStore(file);
  assert.equal(await reopened.load(), true);
  assert.deepEqual(reopened.sections, store.sections);
});

test('他のウィンドウの変更を上書きせず、読み込みで検知する', async () => {
  const other = new TodoStore(file);
  await store.update(add('A'));
  await other.update(add('B'));
  assert.equal(await store.load(), true);
  assert.equal(ids(), 'AB');
  assert.equal(await store.load(), false);
});

test('同時に受け付けた変更を、すべて順番どおりに保存する', async () => {
  const letters = [...'ABCDEFGHIJKLMNOPQRST'];
  await Promise.all(letters.map((id) => store.update(add(id))));
  assert.equal(ids(), letters.join(''));
});

test('変更の途中でエラーになった場合は何も保存せず、その後の変更は続行できる', async () => {
  await store.update(add('A'));
  await assert.rejects(
    store.update((sections) => {
      sections.pop();
      throw new Error('失敗');
    }),
    /失敗/
  );
  assert.equal(ids(), 'A');
  await store.update(add('B'));
  assert.equal(ids(), 'AB');
});

const task = '{ "id": "1", "title": "t", "done": false }';
const section = (tasks) => `{ "id": "A", "name": "A", "collapsed": false, "tasks": [${tasks}] }`;
for (const [label, content] of [
  ['途中で途切れた', '{ "version": 1, "sect'],
  ['空の', ''],
  ['未対応のバージョンの', '{ "version": 2, "sections": [] }'],
  ['項目の型が異なる', `{ "version": 1, "sections": [${section('1')}] }`],
  ['色の型が異なる', '{ "version": 1, "sections": [{ "id": "A", "name": "A", "collapsed": false, "color": 1, "tasks": [] }] }'],
  ['ID が重複した', `{ "version": 1, "sections": [${section(`${task}, ${task}`)}] }`],
]) {
  test(`${label}ファイルは読み込まず、上書きもしない`, async () => {
    await writeFile(content);
    await assert.rejects(store.load(), /data file/);
    await assert.rejects(store.update(add('B')), /data file/);
    assert.equal(await fs.readFile(file, 'utf8'), content);
  });
}

test('ファイルの置き換えが一時的に拒否された場合は再試行する', async (t) => {
  const { rename } = fs;
  let calls = 0;
  t.mock.method(fs, 'rename', async (...args) => {
    if (++calls < 3) throw Object.assign(new Error('使用中'), { code: 'EPERM' });
    return rename(...args);
  });
  await store.update(add('A'));
  assert.equal(calls, 3);
  assert.deepEqual(await fs.readdir(path.dirname(file)), ['todo.json']);
});

test('保存に失敗した場合は、変更も一時ファイルも残さない', async (t) => {
  await store.update(add('A'));
  t.mock.method(fs, 'rename', async () => {
    throw Object.assign(new Error('書き込みエラー'), { code: 'EIO' });
  });
  await assert.rejects(store.update(add('B')), /書き込みエラー/);
  assert.equal(ids(), 'A');
  assert.deepEqual(await fs.readdir(path.dirname(file)), ['todo.json']);
});
