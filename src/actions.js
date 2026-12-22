'use strict';

const { randomUUID } = require('node:crypto');
const { COLORS, ICONS, nextColor } = require('./palette');

/**
 * @typedef {{ id: string, title: string, done: boolean }} Task
 * @typedef {{ id: string, name: string, collapsed: boolean, color?: string, icon?: string, tasks: Task[] }} Section
 * @typedef {{ label: string, restore: (sections: Section[]) => void }} Undo 削除を元に戻すための情報
 */

/**
 * 画面から実行できる操作の一覧。渡された sections を直接書き換える。
 * 削除の操作のみ、元に戻すための情報を返す。
 * @type {Record<string, (sections: Section[], params: any) => Undo | void>}
 */
const actions = {
  /** autoColor が true の場合は、色を自動で割り当てる。 */
  addSection(sections, { name, autoColor }) {
    const color = autoColor ? { color: nextColor(sections) } : {};
    sections.push({ id: randomUUID(), name: toText(name), collapsed: false, ...color, tasks: [] });
  },

  renameSection(sections, { id, name }) {
    findSection(sections, id).name = toText(name);
  },

  /** color と icon のうち、指定されたもののみを変更する。null の場合は設定を解除する。 */
  styleSection(sections, { id, color, icon }) {
    const section = findSection(sections, id);
    setOption(section, 'color', color, COLORS);
    setOption(section, 'icon', icon, ICONS);
  },

  setCollapsed(sections, { id, collapsed }) {
    findSection(sections, id).collapsed = collapsed === true;
  },

  /** すべてのセクションを折りたたむ。すべて折りたたみ済みの場合は展開する。 */
  toggleAll(sections) {
    const collapsed = sections.some((section) => !section.collapsed);
    for (const section of sections) section.collapsed = collapsed;
  },

  /** beforeId のセクションの直前へ移動する。該当するセクションがなければ末尾へ移動する。 */
  moveSection(sections, { id, beforeId }) {
    if (id === beforeId) return;
    const section = findSection(sections, id);
    sections.splice(sections.indexOf(section), 1);
    insertBefore(sections, section, beforeId);
  },

  deleteSection(sections, { id }) {
    const section = findSection(sections, id);
    const index = sections.indexOf(section);
    sections.splice(index, 1);
    return {
      label: `Deleted "${section.name}"`,
      restore: (current) => void current.splice(index, 0, section),
    };
  },

  /** addToTop が true の場合は先頭へ、それ以外の場合は末尾へ追加する。 */
  addTask(sections, { sectionId, title, addToTop }) {
    const section = findSection(sections, sectionId);
    const task = { id: randomUUID(), title: toText(title), done: false };
    section.tasks.splice(addToTop ? 0 : section.tasks.length, 0, task);
    section.collapsed = false;
  },

  editTask(sections, { id, title }) {
    findTask(sections, id).task.title = toText(title);
  },

  setDone(sections, { id, done }) {
    findTask(sections, id).task.done = done === true;
  },

  /** sectionId のセクション内で、beforeId のタスクの直前へ移動する。該当するタスクがなければ末尾へ移動する。 */
  moveTask(sections, { id, sectionId, beforeId }) {
    if (id === beforeId) return;
    const { section, task } = findTask(sections, id);
    const target = findSection(sections, sectionId);
    section.tasks.splice(section.tasks.indexOf(task), 1);
    insertBefore(target.tasks, task, beforeId);
    target.collapsed = false;
  },

  deleteTask(sections, { id }) {
    const { section, task } = findTask(sections, id);
    return removeTasks(section, [task], `Deleted "${task.title}"`);
  },

  deleteDoneTasks(sections, { id }) {
    const section = findSection(sections, id);
    const done = section.tasks.filter((task) => task.done);
    if (done.length === 0) return;
    return removeTasks(section, done, `Deleted ${done.length} completed ${done.length === 1 ? 'task' : 'tasks'}`);
  },
};

/** @returns {Undo} */
function removeTasks(section, targets, label) {
  const removed = targets.map((task) => ({ task, index: section.tasks.indexOf(task) }));
  section.tasks = section.tasks.filter((task) => !targets.includes(task));
  return {
    label,
    restore(sections) {
      const { tasks } = findSection(sections, section.id);
      // 元の位置の昇順に戻すことで、削除前と同じ並びになる。
      for (const { task, index } of removed) tasks.splice(index, 0, task);
    },
  };
}

function insertBefore(items, item, beforeId) {
  const index = items.findIndex(({ id }) => id === beforeId);
  items.splice(index === -1 ? items.length : index, 0, item);
}

function findSection(sections, id) {
  const section = sections.find((s) => s.id === id);
  if (!section) throw new Error('This section has already been deleted.');
  return section;
}

function findTask(sections, id) {
  for (const section of sections) {
    const task = section.tasks.find((t) => t.id === id);
    if (task) return { section, task };
  }
  throw new Error('This task has already been deleted.');
}

function setOption(section, key, value, allowed) {
  if (value === undefined) return;
  if (value === null) delete section[key];
  else if (allowed.includes(value)) section[key] = value;
  else throw new Error(`Unknown ${key}.`);
}

/** セクションを、Markdown のチェックリストに変換する。 */
function toMarkdown({ name, tasks }) {
  return [`## ${name}`, '', ...tasks.map(({ title, done }) => `- [${done ? 'x' : ' '}] ${title}`), ''].join('\n');
}

/** 入力された文字列を、保存できる 1 行の文字列に整える。 */
function toText(value) {
  const text = typeof value === 'string' ? value.replace(/[\r\n]+/g, ' ').trim() : '';
  if (!text) throw new Error('Enter some text.');
  return text;
}

module.exports = { actions, toMarkdown };
