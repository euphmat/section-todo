'use strict';

const vscode = require('vscode');
const { randomBytes } = require('node:crypto');
const { actions, toMarkdown } = require('./actions');
const { readSettings } = require('./settings');

const UNDO_TIMEOUT_MS = 10_000;
const STATUS_TIMEOUT_MS = 3_000;

/** @typedef {{ kind: string, id?: string }} Editor 画面で開く入力欄 */

/**
 * サイドバーの画面（Webview）を管理する。
 *
 * 画面からは操作の種類と対象のみを受け取り、データの変更と保存はすべてこちら側で行う。
 * 変更後は、常に全データを画面へ送り直す。
 * @implements {vscode.WebviewViewProvider}
 */
class TodoView {
  static id = 'sidebarTodo.view';

  #extensionUri;
  #store;
  #fileUri;
  /** @type {vscode.WebviewView | undefined} */
  #view;
  /** 画面側のスクリプトが、データを受け取れる状態かどうか。 */
  #ready = false;
  /** 処理が完了した、画面からのメッセージの通し番号。 */
  #seq = 0;
  /** @type {string | undefined} */
  #error;
  /** @type {import('./actions').Undo | undefined} */
  #undo;
  /** @type {NodeJS.Timeout | undefined} */
  #undoTimer;
  /** @type {Editor | undefined} */
  #editor;

  /**
   * @param {vscode.Uri} extensionUri
   * @param {import('./store').TodoStore} store
   * @param {vscode.Uri} fileUri データファイル
   */
  constructor(extensionUri, store, fileUri) {
    this.#extensionUri = extensionUri;
    this.#store = store;
    this.#fileUri = fileUri;
  }

  dispose() {
    clearTimeout(this.#undoTimer);
  }

  /** @param {vscode.WebviewView} view */
  async resolveWebviewView(view) {
    const media = vscode.Uri.joinPath(this.#extensionUri, 'media');
    this.#view = view;
    this.#ready = false;
    view.webview.onDidReceiveMessage((message) => this.#receive(message));
    // 非表示になると画面は破棄され、再表示時に改めて ready が届く。
    view.onDidChangeVisibility(() => {
      if (!view.visible) this.#ready = false;
    });
    // ビューを別の場所へ移動すると、画面は破棄され、新しい画面でこのメソッドが再度呼び出される。
    view.onDidDispose(() => {
      if (this.#view !== view) return;
      this.#view = undefined;
      this.#ready = false;
    });
    const html = await buildHtml(view.webview, media);
    // 画面が 2 回読み込まれることを防ぐため、続けて設定する。
    view.webview.options = { enableScripts: true, localResourceRoots: [media] };
    view.webview.html = html;
  }

  /** ファイルを読み直し、変わっていれば画面へ反映する。 */
  async reload() {
    const previousError = this.#error;
    let changed = false;
    try {
      changed = await this.#store.load();
      this.#error = undefined;
    } catch (error) {
      this.#error = error.message;
    }
    if (changed || this.#error !== previousError) this.#post();
  }

  /** 設定の変更を画面へ反映する。 */
  refresh() {
    this.#post();
  }

  /** セクションの内容を、Markdown 形式でクリップボードへコピーする。 */
  async copySection(id) {
    const section = this.#store.sections.find((s) => s.id === id);
    if (!section) return;
    await vscode.env.clipboard.writeText(toMarkdown(section));
    vscode.window.setStatusBarMessage(`Copied "${section.name}" as Markdown`, STATUS_TIMEOUT_MS);
  }

  /** データを変更し、画面へ反映する。 */
  async run(type, params) {
    await this.#apply(type, params);
    this.#post();
  }

  /**
   * ビューを表示し、入力欄を開く。
   * @param {Editor} editor
   */
  async openEditor(editor) {
    this.#editor = editor;
    await vscode.commands.executeCommand(`${TodoView.id}.focus`);
    this.#post();
  }

  async #receive({ type, seq, ...params }) {
    switch (type) {
      case 'ready':
        await this.reload();
        this.#ready = true;
        break;
      case 'undo':
        await this.#restore();
        break;
      case 'openFile':
        await vscode.commands.executeCommand('vscode.open', this.#fileUri);
        break;
      default:
        await this.#apply(type, params);
    }
    // 再表示された画面の通し番号は 1 から始まる。それ以外は、処理の完了順が前後しても戻さない。
    this.#seq = type === 'ready' ? seq : Math.max(this.#seq, seq);
    this.#post();
  }

  async #apply(type, params) {
    if (!Object.hasOwn(actions, type)) return;
    const { addToTop, autoColor } = readSettings();
    const undo = await this.#save((sections) => actions[type](sections, { ...params, addToTop, autoColor }));
    if (undo) this.#setUndo(undo);
  }

  async #restore() {
    const undo = this.#undo;
    if (!undo) return;
    this.#setUndo(undefined);
    await this.#save(undo.restore);
  }

  async #save(change) {
    try {
      return await this.#store.update(change);
    } catch (error) {
      vscode.window.showErrorMessage(`Could not update the TODO list. ${error.message}`);
    }
  }

  #setUndo(undo) {
    clearTimeout(this.#undoTimer);
    this.#undo = undo;
    if (!undo) return;
    this.#undoTimer = setTimeout(() => {
      this.#undo = undefined;
      this.#post();
    }, UNDO_TIMEOUT_MS);
  }

  #post() {
    const { autoHide, hideDelay, addToTop, showBadge } = readSettings();
    this.#updateBadge(showBadge);
    if (!this.#ready) return;
    this.#view?.webview.postMessage({
      seq: this.#seq,
      sections: this.#store.sections,
      settings: { autoHide, hideDelay, addToTop },
      error: this.#error,
      undoLabel: this.#undo?.label,
      editor: this.#editor,
    });
    this.#editor = undefined;
  }

  /** アクティビティバーのアイコンに、未完了のタスクの件数を表示する。 */
  #updateBadge(visible) {
    if (!this.#view) return;
    const value = visible ? this.#store.sections.flatMap(({ tasks }) => tasks).filter(({ done }) => !done).length : 0;
    this.#view.badge = value ? { value, tooltip: value === 1 ? '1 task left' : `${value} tasks left` } : undefined;
  }
}

/**
 * @param {vscode.Webview} webview
 * @param {vscode.Uri} media
 */
async function buildHtml(webview, media) {
  const template = await vscode.workspace.fs.readFile(vscode.Uri.joinPath(media, 'view.html'));
  const values = {
    cspSource: webview.cspSource,
    nonce: randomBytes(16).toString('base64'),
    styleUri: webview.asWebviewUri(vscode.Uri.joinPath(media, 'view.css')).toString(),
    scriptUri: webview.asWebviewUri(vscode.Uri.joinPath(media, 'view.js')).toString(),
  };
  return new TextDecoder().decode(template).replace(/\{\{(\w+)\}\}/g, (_, name) => values[name]);
}

module.exports = { TodoView };
