'use strict';

const vscode = require('vscode');
const { NAMESPACE } = require('./settings');
const { TodoStore } = require('./store');
const { TodoView } = require('./view');

const DATA_FILE = 'todo.json';

/** @param {vscode.ExtensionContext} context */
async function activate(context) {
  const fileUri = vscode.Uri.joinPath(context.globalStorageUri, DATA_FILE);
  const view = new TodoView(context.extensionUri, new TodoStore(fileUri.fsPath), fileUri);

  // 変更を監視するには、保存先のフォルダーが存在している必要がある。
  await vscode.workspace.fs.createDirectory(context.globalStorageUri);
  // 他のウィンドウでの変更を検知し、画面へ反映する。
  const watcher = vscode.workspace.createFileSystemWatcher(
    new vscode.RelativePattern(context.globalStorageUri, DATA_FILE)
  );
  const reload = () => view.reload();

  // セクションのメニューから実行した場合、対象の ID は画面側の data-vscode-context から渡される。
  const commands = {
    addSection: () => view.openEditor({ kind: 'addSection' }),
    toggleAll: () => view.run('toggleAll', {}),
    openSettings: () => vscode.commands.executeCommand('workbench.action.openSettings', `@ext:${context.extension.id}`),
    addTask: ({ sectionId }) => view.openEditor({ kind: 'addTask', id: sectionId }),
    renameSection: ({ sectionId }) => view.openEditor({ kind: 'renameSection', id: sectionId }),
    styleSection: ({ sectionId }) => view.openEditor({ kind: 'styleSection', id: sectionId }),
    copySection: ({ sectionId }) => view.copySection(sectionId),
    deleteDoneTasks: ({ sectionId }) => view.run('deleteDoneTasks', { id: sectionId }),
    deleteSection: ({ sectionId }) => view.run('deleteSection', { id: sectionId }),
  };

  context.subscriptions.push(
    view,
    watcher,
    watcher.onDidCreate(reload),
    watcher.onDidChange(reload),
    watcher.onDidDelete(reload),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration(NAMESPACE)) view.refresh();
    }),
    vscode.window.registerWebviewViewProvider(TodoView.id, view),
    ...Object.entries(commands).map(([name, handler]) =>
      vscode.commands.registerCommand(`sidebarTodo.${name}`, handler)
    )
  );
}

module.exports = { activate };
