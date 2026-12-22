'use strict';

const vscode = require('vscode');

const NAMESPACE = 'sectionTodo';
const MAX_HIDE_DELAY = 60;

/** 利用者の設定を読み込む。既定値は package.json で定義する。 */
function readSettings() {
  const config = vscode.workspace.getConfiguration(NAMESPACE);
  const delay = Number(config.get('autoHideDelay'));
  return {
    autoHide: config.get('autoHideCompletedTasks') === true,
    /** 完了から非表示にするまでの時間（ミリ秒）。 */
    hideDelay: Math.min(Math.max(Number.isFinite(delay) ? delay : 3, 0), MAX_HIDE_DELAY) * 1000,
    addToTop: config.get('newTaskPosition') === 'top',
    showBadge: config.get('showBadge') === true,
    autoColor: config.get('colorNewSections') === true,
  };
}

module.exports = { NAMESPACE, readSettings };
