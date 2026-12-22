'use strict';

/**
 * サイドバーの画面。
 *
 * 表示するデータは常に拡張機能本体から受け取り、画面側では変更しない。操作を本体へ送信し、
 * 返送された最新のデータで表示を更新する。利用者の入力は textContent と value にのみ設定し、
 * HTML として解釈させない。
 */

// @ts-ignore VS Code が提供する関数
const vscode = acquireVsCodeApi();
const $ = (id) => document.getElementById(id);
const list = $('list');

/** 本体から受け取った最新のデータ。 */
let state;
/** 最後に送信したメッセージの通し番号。 */
let seq = 0;
/** 開いている入力欄。同時に開くのは 1 つのみ。 */
let editor;
/** 次に表示を更新した後で、フォーカスを移す要素を返す関数。 */
let focusAfterRender;
/** 前回の画面から引き継ぐ内容。ビューが非表示になると画面は破棄されるため、保存しておく。 */
const saved = vscode.getState() ?? {};
/** 完了済みタスクを表示しているセクションの ID。 */
const revealed = new Set(saved.revealed);

function send(type, params) {
  vscode.postMessage({ type, seq: ++seq, ...params });
}

// ---- 表示 ----

window.addEventListener('message', ({ data }) => {
  // 送信済みの操作が反映される前の古いデータで、表示が一瞬戻ることを防ぐ。
  if (data.seq >= seq) {
    const isFirst = !state;
    trackCompletion(state?.sections, data);
    state = data;
    render();
    if (isFirst) restoreDraft();
  }
  if (data.editor?.kind === 'styleSection') openPicker(data.editor.id);
  else if (data.editor) openEditor(data.editor.kind, data.editor.id);
});

function render() {
  const { sections, error, undoLabel } = state;
  const focused = document.activeElement;

  $('error').hidden = !error;
  $('error-text').textContent = error ?? '';
  updateEmptyNotice();
  list.hidden = Boolean(error);
  $('undo-label').textContent = undoLabel ?? '';
  $('undo-button').hidden = !undoLabel;

  syncChildren(list, '.section', sections, 'section-template', updateSection);

  if (editor && !editor.input.isConnected) forgetEditor();
  updatePicker();
  if (focusAfterRender) {
    focusAfterRender()?.focus();
    focusAfterRender = undefined;
  } else if (focused !== document.activeElement && focused?.isConnected) {
    // 並べ替えで要素が移動すると、フォーカスが外れるため元に戻す。
    focused.focus();
  }
}

function updateEmptyNotice() {
  $('empty').hidden = Boolean(state.error) || state.sections.length > 0 || editor?.kind === 'addSection';
}

/** parent 内の要素を items に一致させる。入力中の内容を失わないよう、既存の要素は再利用する。 */
function syncChildren(parent, selector, items, templateId, update) {
  const existing = new Map([...parent.children].filter((el) => el.matches(selector)).map((el) => [el.dataset.id, el]));
  const ids = new Set(items.map(({ id }) => id));
  for (const [id, element] of existing) if (!ids.has(id)) element.remove();

  let next = parent.firstElementChild;
  for (const item of items) {
    const element = existing.get(item.id) ?? instantiate(templateId, item.id);
    update(element, item);
    if (element === next) next = next.nextElementSibling;
    else parent.insertBefore(element, next);
  }
}

function instantiate(templateId, id) {
  const element = $(templateId).content.firstElementChild.cloneNode(true);
  element.dataset.id = id;
  return element;
}

function updateSection(element, { id, name, collapsed, color, icon, tasks }) {
  const done = tasks.filter((task) => task.done).length;
  element.setAttribute('aria-label', name);
  element.querySelector('.name').textContent = name;
  element.querySelector('.toggle').setAttribute('aria-expanded', String(!collapsed));
  const count = element.querySelector('.count');
  count.textContent = `${done}/${tasks.length}`;
  count.title = `${done} of ${tasks.length} completed`;
  updateTile(element, color, icon);
  element.style.setProperty('--progress', String(tasks.length ? done / tasks.length : 0));
  // 右クリックメニューの表示条件と、実行時の対象として VS Code へ渡される。
  element.querySelector('.header').dataset.vscodeContext = JSON.stringify({
    webviewSection: 'section',
    sectionId: id,
    hasDoneTasks: done > 0,
  });
  syncChildren(element.querySelector('.tasks'), '.task', tasks, 'task-template', (child, task) =>
    updateTask(child, task, isHidden(id, task))
  );
  updateCompleted(element.querySelector('.completed'), id, tasks);
}

/** セクションの色とアイコンを反映する。色のみの場合は丸印を表示する。 */
function updateTile(element, color, icon) {
  const known = icon && $(`icon-${icon}`);
  const tile = element.querySelector('.tile');
  if (color) element.dataset.color = color;
  else delete element.dataset.color;
  tile.hidden = !color && !known;
  tile.classList.toggle('dot', !known);
  if (known) tile.querySelector('use').setAttribute('href', `#icon-${icon}`);
}

function updateTask(element, { title, done }, hidden) {
  element.hidden = hidden;
  const checkbox = element.querySelector('.done');
  checkbox.checked = done;
  checkbox.setAttribute('aria-label', title);
  const button = element.querySelector('.title');
  button.textContent = title;
  button.title = 'Click to edit';
}

// ---- 完了済みタスクの非表示 ----

/** 完了した直後で、まだ表示しているタスク。ID と、非表示にするためのタイマーの対応。 */
const hideTimers = new Map();
const LEAVE_MS = 200;

const isWaiting = ({ done, id }) => done && !hideTimers.has(id);
const isHidden = (sectionId, task) => state.settings.autoHide && isWaiting(task) && !revealed.has(sectionId);

/** 新しく完了したタスクを見つけ、一定時間の経過後に非表示にする。 */
function trackCompletion(previous = [], { sections, settings }) {
  const before = new Map(previous.flatMap(({ tasks }) => tasks).map(({ id, done }) => [id, done]));
  const completed = new Set(sections.flatMap(({ tasks }) => tasks).filter(({ done }) => done).map(({ id }) => id));
  for (const id of hideTimers.keys()) if (!settings.autoHide || !completed.has(id)) cancelHide(id);
  if (!settings.autoHide) return;
  for (const id of completed) if (before.get(id) === false) hideTimers.set(id, setTimeout(hide, settings.hideDelay, id));
}

function cancelHide(id) {
  clearTimeout(hideTimers.get(id));
  hideTimers.delete(id);
  find('.task', id)?.classList.remove('leaving');
}

function hide(id) {
  const element = find('.task', id);
  if (element && (element.contains(editor?.input) || dragged)) {
    // 編集中やドラッグ中に表示が変わることを防ぐため、終わるまで待つ。
    hideTimers.set(id, setTimeout(hide, 500, id));
  } else if (element && !revealed.has(idOf(element, '.section'))) {
    element.classList.add('leaving');
    hideTimers.set(id, setTimeout(finishHide, LEAVE_MS, id, element));
  } else {
    finishHide(id, element);
  }
}

function finishHide(id, element) {
  if (element?.contains(document.activeElement)) {
    const next = visibleNeighbor(element);
    const section = element.closest('.section');
    focusAfterRender = () => next?.querySelector('.done') ?? section.querySelector('.completed');
  }
  cancelHide(id);
  // 送信済みの操作がある場合は、結果を受け取った時点で更新される。
  if (state.seq >= seq) render();
}

/** 非表示の要素を除き、次の要素を返す。なければ前の要素を返す。 */
function visibleNeighbor(element) {
  return visibleSibling(element, 'nextElementSibling') ?? visibleSibling(element, 'previousElementSibling');
}

function visibleSibling(element, direction) {
  let sibling = element[direction];
  while (sibling?.hidden) sibling = sibling[direction];
  return sibling;
}

/** 非表示にした件数を示し、選択すると再表示するボタン。 */
function updateCompleted(button, sectionId, tasks) {
  const count = state.settings.autoHide ? tasks.filter(isWaiting).length : 0;
  const isRevealed = revealed.has(sectionId);
  button.hidden = count === 0;
  button.setAttribute('aria-expanded', String(isRevealed));
  const label = isRevealed ? 'Hide completed' : `Show ${count} completed`;
  button.textContent = count === tasks.length ? `All done! ${label}` : label;
}

function toggleRevealed(id) {
  if (!revealed.delete(id)) revealed.add(id);
  persist();
  render();
}

const find = (selector, id) => [...list.querySelectorAll(selector)].find((element) => element.dataset.id === id);
const idOf = (element, selector) => element.closest(selector).dataset.id;

// ---- 入力欄 ----

/**
 * 入力欄の種類ごとの設定。
 * - anchor：入力欄の直前に位置する要素
 * - replaces：編集中は anchor を隠し、入力欄に置き換えるかどうか
 * - repeats：Enter の後も入力欄を開いたままにし、続けて入力できるようにするかどうか
 * - submit：入力内容の送信
 * - returnFocus：入力欄を閉じた後にフォーカスを移す要素（省略時は anchor）
 * - focusAfterSubmit：Enter で送信し、表示が更新された後にフォーカスを移す要素
 */
const editors = {
  addSection: {
    label: 'Section name',
    anchor: () => list.lastElementChild,
    submit: (_, name) => send('addSection', { name }),
    // 続けてタスクを追加できるよう、作成されたセクションの「＋」へ移す。
    focusAfterSubmit: () => list.querySelector('.section:last-of-type .add-task'),
  },
  renameSection: {
    label: 'Section name',
    replaces: true,
    anchor: (id) => find('.section', id)?.querySelector('.toggle'),
    submit: (id, name) => send('renameSection', { id, name }),
  },
  addTask: {
    label: 'Add a task',
    repeats: true,
    // 先頭に追加する設定の場合は、入力欄も先頭に表示する。
    anchor: (id) => find('.section', id)?.querySelector(state.settings.addToTop ? '.header' : '.tasks'),
    returnFocus: (id) => find('.section', id)?.querySelector('.add-task'),
    submit: (sectionId, title) => send('addTask', { sectionId, title }),
    focusAfterSubmit() {
      editor?.input.scrollIntoView({ block: 'nearest' });
      return editor?.input;
    },
  },
  editTask: {
    label: 'Task',
    replaces: true,
    anchor: (id) => find('.task', id)?.querySelector('.title'),
    submit: (id, title) => send('editTask', { id, title }),
  },
};

/** draft を指定した場合は、入力途中の内容を復元し、フォーカスは移さない。 */
function openEditor(kind, id, draft) {
  closeEditor({ save: true });
  closePicker();
  const { label, replaces, anchor: findAnchor } = editors[kind];
  const anchor = findAnchor(id);
  if (state.error || (!anchor && kind !== 'addSection')) return;

  const input = document.createElement('input');
  input.type = 'text';
  input.className = 'editor';
  input.placeholder = label;
  input.setAttribute('aria-label', label);
  input.dataset.vscodeContext = JSON.stringify({ preventDefaultContextMenuItems: false });
  const initial = replaces ? anchor.textContent.trim() : '';
  input.value = draft ?? initial;

  editor = { kind, id, input, anchor, initial };
  if (anchor) anchor.after(input);
  else list.append(input);
  if (replaces) {
    anchor.hidden = true;
    // ドラッグ可能な要素の中では、入力欄の文字をマウスで選択できないため解除する。
    input.closest('[draggable]').draggable = false;
  }
  updateEmptyNotice();
  if (kind === 'addTask') setCollapsed(id, false);

  input.addEventListener('keydown', onEditorKeydown);
  input.addEventListener('input', persist);
  persist();
  if (draft === undefined) {
    input.focus();
    input.select();
    input.scrollIntoView({ block: 'nearest' });
  }
}

function onEditorKeydown(event) {
  // 日本語入力の変換を確定する Enter や、取り消す Esc では何もしない。
  if (event.isComposing || event.keyCode === 229) return;
  const { repeats, focusAfterSubmit } = editors[editor.kind];
  if (event.key === 'Enter') {
    // 入力欄を閉じた場合に、同じキー操作がフォーカスの移動先でも処理されることを防ぐ。
    event.preventDefault();
    if (editor.input.value.trim()) focusAfterRender = focusAfterSubmit;
    if (repeats && editor.input.value.trim()) {
      submitEditor();
      editor.input.value = '';
      persist();
    } else {
      closeEditor({ save: true, returnFocus: true });
    }
  } else if (event.key === 'Escape') {
    event.preventDefault();
    closeEditor({ save: false, returnFocus: true });
  } else if (event.key === 'Tab') {
    // フォーカスの移動が完了してから閉じる。
    setTimeout(() => closeEditor({ save: true }));
  }
}

// 画面内の別の場所をクリックした場合は、入力内容を保存して閉じる。他のビューやアプリへ移動した
// だけの場合に入力を続けられるよう、blur は使用しない。クリックされた要素の処理より先に実行する。
window.addEventListener(
  'click',
  ({ target }) => {
    if (target !== editor?.input) closeEditor({ save: true });
    if (!target.closest('.picker, .tile')) closePicker();
  },
  true
);

function submitEditor() {
  const { kind, id, input, initial } = editor;
  const value = input.value.trim();
  if (value && value !== initial) editors[kind].submit(id, value);
}

function closeEditor({ save, returnFocus = false }) {
  if (!editor) return;
  const { kind, id, input, anchor } = editor;
  if (save) submitEditor();
  forgetEditor();
  const draggable = input.closest('[draggable]');
  if (draggable) draggable.draggable = true;
  input.remove();
  if (anchor) anchor.hidden = false;
  // 送信した内容がある場合は、結果を受け取った時点で更新される。
  if (state.seq >= seq) updateEmptyNotice();
  if (returnFocus) (editors[kind].returnFocus?.(id) ?? anchor)?.focus();
}

function forgetEditor() {
  editor = undefined;
  persist();
}

/** 入力途中の内容と、完了済みタスクを表示しているセクションを保存する。 */
function persist() {
  const draft = editor && { kind: editor.kind, id: editor.id, value: editor.input.value };
  vscode.setState({ draft, revealed: [...revealed] });
}

function restoreDraft() {
  const { draft } = saved;
  if (draft) openEditor(draft.kind, draft.id, draft.value);
}

// ---- 色とアイコンの選択 ----

/** 開いている選択欄。 */
let picker;

function openPicker(id) {
  closeEditor({ save: true });
  closePicker();
  const header = find('.section', id)?.querySelector('.header');
  if (!header) return;
  picker = $('picker-template').content.firstElementChild.cloneNode(true);
  for (const { id: symbolId } of document.querySelectorAll('#icons symbol')) {
    picker.querySelector('.glyphs').append(createIconButton(symbolId.replace('icon-', '')));
  }
  picker.addEventListener('click', onPickerClick);
  picker.addEventListener('keydown', onPickerKeydown);
  header.after(picker);
  updatePicker();
  picker.querySelector('[aria-pressed="true"]').focus();
  picker.scrollIntoView({ block: 'nearest' });
}

function createIconButton(name) {
  const button = document.createElement('button');
  const label = name[0].toUpperCase() + name.slice(1);
  button.type = 'button';
  button.dataset.icon = name;
  button.title = label;
  button.setAttribute('aria-label', label);
  // 見出しのアイコンと同じ構造の要素を複製し、図形のみを差し替える。
  const svg = $('section-template').content.querySelector('.tile svg').cloneNode(true);
  svg.querySelector('use').setAttribute('href', `#icon-${name}`);
  button.append(svg);
  return button;
}

/** 現在の設定を、選択欄に反映する。 */
function updatePicker() {
  if (!picker?.isConnected) {
    picker = undefined;
    return;
  }
  const { color = '', icon = '' } = state.sections.find(({ id }) => id === idOf(picker, '.section'));
  for (const button of picker.querySelectorAll('[data-color]')) {
    button.setAttribute('aria-pressed', String(button.dataset.color === color));
  }
  for (const button of picker.querySelectorAll('[data-icon]')) {
    button.setAttribute('aria-pressed', String(button.dataset.icon === icon));
  }
}

function onPickerClick({ target }) {
  const button = target.closest('button');
  if (!button) return;
  const id = idOf(picker, '.section');
  const { color, icon } = button.dataset;
  if (color !== undefined) send('styleSection', { id, color: color || null });
  else if (icon !== undefined) send('styleSection', { id, icon: icon || null });
  else closePicker({ returnFocus: true });
}

function onPickerKeydown(event) {
  if (event.key !== 'Escape') return;
  event.preventDefault();
  closePicker({ returnFocus: true });
}

function closePicker({ returnFocus = false } = {}) {
  if (!picker) return;
  const toggle = picker.closest('.section')?.querySelector('.toggle');
  picker.remove();
  picker = undefined;
  if (returnFocus) toggle?.focus();
}

// ---- 操作 ----

/** 返送を待たずに表示を切り替える。連続した操作や、直後の入力欄へのフォーカスの移動を可能にするため。 */
function setCollapsed(id, collapsed) {
  const toggle = find('.section', id).querySelector('.toggle');
  if (toggle.getAttribute('aria-expanded') === String(!collapsed)) return;
  toggle.setAttribute('aria-expanded', String(!collapsed));
  send('setCollapsed', { id, collapsed });
}

/** クリックされたボタンのクラス名と処理の対応。 */
const clickHandlers = {
  toggle: (button) => setCollapsed(idOf(button, '.section'), button.getAttribute('aria-expanded') === 'true'),
  'add-task': (button) => openEditor('addTask', idOf(button, '.section')),
  completed: (button) => toggleRevealed(idOf(button, '.section')),
  menu(button) {
    // VS Code 標準の右クリックメニューを、ボタンの直下に表示する。
    const { left, bottom } = button.getBoundingClientRect();
    button.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: left, clientY: bottom }));
  },
  title: (button) => openEditor('editTask', idOf(button, '.task')),
  delete(button) {
    const task = button.closest('.task');
    const neighbor = visibleNeighbor(task);
    (neighbor?.querySelector('.title') ?? task.closest('.section').querySelector('.add-task')).focus();
    send('deleteTask', { id: task.dataset.id });
  },
};

list.addEventListener('click', (event) => {
  // 見出しのアイコンは折りたたみのボタン内にあるため、先に判定する。
  const tile = event.target.closest('.tile');
  if (tile) {
    const id = idOf(tile, '.section');
    if (picker && idOf(picker, '.section') === id) closePicker();
    else openPicker(id);
    return;
  }
  const button = event.target.closest('button');
  const handler = Object.keys(clickHandlers).find((name) => button?.classList.contains(name));
  if (handler) clickHandlers[handler](button);
});

list.addEventListener('change', ({ target }) => {
  if (target.matches('.done')) send('setDone', { id: idOf(target, '.task'), done: target.checked });
});

$('add-first-section').addEventListener('click', () => openEditor('addSection'));
$('open-file').addEventListener('click', () => send('openFile'));
$('undo-button').addEventListener('click', () => send('undo'));

// ---- 並べ替え ----

/** element を neighbor の前または後ろへ移動する。 */
function move(element, neighbor, position) {
  const beforeId = (position === 'before' ? neighbor : neighbor.nextElementSibling)?.dataset.id;
  const { id } = element.dataset;
  // 連続して操作できるよう、返送を待たずに表示を並べ替える。
  const focused = document.activeElement;
  neighbor[position](element);
  focused.focus();
  if (element.matches('.task')) send('moveTask', { id, sectionId: idOf(neighbor, '.section'), beforeId });
  else send('moveSection', { id, beforeId });
}

// キーボードでの並べ替え（Alt+↑／Alt+↓）。
list.addEventListener('keydown', (event) => {
  const isUp = event.key === 'ArrowUp';
  if (!event.altKey || !(isUp || event.key === 'ArrowDown') || event.target === editor?.input) return;
  event.preventDefault();
  const element = event.target.closest('.task') ?? event.target.closest('.section');
  const neighbor = visibleSibling(element, isUp ? 'previousElementSibling' : 'nextElementSibling');
  if (neighbor) move(element, neighbor, isUp ? 'before' : 'after');
});

/** ドラッグ中のセクションまたはタスク。 */
let dragged;
/** ドロップ先。position は before（直前）・after（直後）・into（セクションの末尾）のいずれか。 */
let drop;

function setDrop(value) {
  drop?.element.classList.remove(`drop-${drop.position}`);
  drop = value;
  drop?.element.classList.add(`drop-${drop.position}`);
}

function findDrop({ target, clientY }) {
  const section = target.closest('.section');
  if (!section) return undefined;
  const element = dragged.matches('.task') ? target.closest('.task') : section;
  if (!element) return { element: section, position: 'into' };
  const { top, height } = element.getBoundingClientRect();
  return { element, position: clientY < top + height / 2 ? 'before' : 'after' };
}

list.addEventListener('dragstart', (event) => {
  // 入力欄で選択した文字のドラッグなどは対象外とする。
  if (!event.target.matches?.('[draggable="true"]')) return;
  dragged = event.target.closest('.task') ?? event.target.closest('.section');
  dragged.classList.add('dragging');
  event.dataTransfer.effectAllowed = 'move';
  event.dataTransfer.setData('application/x-sidebar-todo', '');
});

list.addEventListener('dragover', (event) => {
  if (!dragged) return;
  setDrop(findDrop(event));
  if (drop) event.preventDefault();
});

list.addEventListener('drop', (event) => {
  if (!dragged || !drop) return;
  event.preventDefault();
  const { element, position } = drop;
  if (position === 'into') send('moveTask', { id: dragged.dataset.id, sectionId: element.dataset.id });
  else if (element !== dragged) move(dragged, element, position);
});

list.addEventListener('dragend', () => {
  dragged?.classList.remove('dragging');
  dragged = undefined;
  setDrop(undefined);
});

send('ready');
