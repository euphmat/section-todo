'use strict';

// 外部ライブラリへの依存や、危険な記述が混入していないことを確認する。

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const read = (...segments) => fs.readFileSync(path.join(__dirname, '..', ...segments), 'utf8');
/** コメント内の記述を誤検出しないよう、取り除いてから検査する。 */
const readCode = (...segments) => read(...segments).replace(/\/\*[\s\S]*?\*\/|^\s*\/\/.*$/gm, '');
const sources = fs.readdirSync(path.join(__dirname, '..', 'src')).map((name) => readCode('src', name));

test('npm パッケージに依存していない', () => {
  const manifest = JSON.parse(read('package.json'));
  for (const key of ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies']) {
    assert.equal(manifest[key], undefined, key);
  }
});

test('読み込むのは、自身のファイル、VS Code、および用途を限定した Node.js の標準機能のみ', () => {
  const allowed = ['vscode', 'node:crypto', 'node:fs/promises', 'node:path', 'node:timers/promises'];
  const required = sources.flatMap((source) => [...source.matchAll(/require\(([^)]*)\)/g)].map((m) => m[1].slice(1, -1)));
  assert.ok(required.length > 0);
  for (const name of required) assert.ok(name.startsWith('./') || allowed.includes(name), name);
});

test('通信、動的なコード実行、HTML の挿入を行う記述がない', () => {
  const forbidden = /\b(fetch|XMLHttpRequest|WebSocket|eval|Function|import|innerHTML|outerHTML|insertAdjacentHTML|document\.write)\s*[(=]/;
  for (const source of [...sources, readCode('media', 'view.js')]) assert.doesNotMatch(source, forbidden);
});

test('画面の CSP は、明示的に許可したもの以外をすべて拒否する', () => {
  const html = read('media', 'view.html');
  assert.match(html, /default-src 'none'; style-src \{\{cspSource\}\}; script-src 'nonce-\{\{nonce\}\}'/);
  assert.doesNotMatch(html, /unsafe-|https?:|\son\w+=|<style|style=/);
});
