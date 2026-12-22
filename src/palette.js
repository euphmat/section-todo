'use strict';

/** セクションに設定できる色。実際の配色は media/view.css で定義する。 */
const COLORS = ['red', 'orange', 'yellow', 'green', 'teal', 'blue', 'purple', 'pink'];

/** セクションに設定できるアイコン。図形は media/view.html で定義する。 */
const ICONS = [
  'star', 'heart', 'home', 'briefcase', 'cart', 'book', 'code', 'bug',
  'flag', 'bolt', 'coffee', 'music', 'game', 'plane', 'gift', 'calendar',
  'camera', 'paw', 'leaf', 'dumbbell', 'bell', 'bulb', 'wallet', 'rocket',
];

/** 新しいセクションに割り当てる順序。続けて追加した場合に、似た色が隣り合わないようにする。 */
const AUTO_ORDER = ['blue', 'orange', 'green', 'pink', 'teal', 'yellow', 'purple', 'red'];

/** 使用しているセクションが最も少ない色を返す。 */
function nextColor(sections) {
  const count = (color) => sections.filter((section) => section.color === color).length;
  return AUTO_ORDER.reduce((best, color) => (count(color) < count(best) ? color : best));
}

module.exports = { COLORS, ICONS, AUTO_ORDER, nextColor };
