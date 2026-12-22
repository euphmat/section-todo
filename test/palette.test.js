'use strict';

// 色とアイコンの定義が、処理側と画面側で一致していることを確認する。

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { COLORS, ICONS, AUTO_ORDER } = require('../src/palette');

const read = (...segments) => fs.readFileSync(path.join(__dirname, '..', ...segments), 'utf8');
const matches = (text, pattern) => [...text.matchAll(pattern)].map((match) => match[1]);

test('色の定義が一致している', () => {
  assert.deepEqual(matches(read('media', 'view.css'), /^\[data-color='(\w+)'\] \{/gm), COLORS);
  assert.deepEqual(matches(read('media', 'view.html'), /data-color="(\w+)"/g), COLORS);
  assert.deepEqual([...AUTO_ORDER].sort(), [...COLORS].sort());
});

test('アイコンの定義が一致している', () => {
  assert.deepEqual(matches(read('media', 'view.html'), /<symbol id="icon-(\w+)"/g), ICONS);
});

test('設定の参照先が、すべて package.json に定義されている', () => {
  const { properties } = JSON.parse(read('package.json')).contributes.configuration;
  const used = matches(read('src', 'settings.js'), /config\.get\('(\w+)'\)/g).map((name) => `sectionTodo.${name}`);
  assert.deepEqual(used.sort(), Object.keys(properties).sort());
});
