'use strict';

const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { setTimeout: sleep } = require('node:timers/promises');

/** @typedef {import('./actions').Section} Section */

const FORMAT_VERSION = 1;

/**
 * TODO データを 1 つの JSON ファイルに保存する。
 *
 * VS Code はウィンドウごとに別のプロセスで拡張機能を実行する。他のウィンドウでの変更を
 * 上書きしないよう、変更のたびにファイルを読み直してから書き込む。
 */
class TodoStore {
  /** @type {Section[]} */
  sections = [];
  #file;
  #raw = '';
  /** @type {Promise<unknown>} */
  #queue = Promise.resolve();

  /** @param {string} file 保存先のファイルパス */
  constructor(file) {
    this.#file = file;
  }

  /** ファイルを読み込む。前回から内容が変わっていれば true を返す。 */
  load() {
    return this.#enqueue(async () => {
      const before = this.#raw;
      this.sections = await this.#read();
      return this.#raw !== before;
    });
  }

  /**
   * 最新の内容に変更を加えて保存する。失敗した場合は、何も変更しない。
   * @template T
   * @param {(sections: Section[]) => T} change
   * @returns {Promise<T>} change の戻り値
   */
  update(change) {
    return this.#enqueue(async () => {
      const sections = await this.#read();
      const result = change(sections);
      const raw = JSON.stringify({ version: FORMAT_VERSION, sections }, null, 2) + '\n';
      if (raw !== this.#raw) {
        await writeAtomically(this.#file, raw);
        this.#raw = raw;
      }
      this.sections = sections;
      return result;
    });
  }

  /**
   * 読み込みと保存が並行しないよう、受け付けた順に 1 件ずつ実行する。
   * @template T
   * @param {() => Promise<T>} job
   * @returns {Promise<T>}
   */
  #enqueue(job) {
    const result = this.#queue.then(job);
    this.#queue = result.catch(() => {});
    return result;
  }

  async #read() {
    let raw;
    try {
      raw = await fs.readFile(this.#file, 'utf8');
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      this.#raw = '';
      return [];
    }
    const sections = parse(raw);
    this.#raw = raw;
    return sections;
  }
}

/** @returns {Section[]} */
function parse(raw) {
  let data;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new Error('The data file is not valid JSON.');
  }
  if (data?.version !== FORMAT_VERSION || !isListOf(data.sections, isSection)) {
    throw new Error('The data file is not in the expected format.');
  }
  const ids = data.sections.flatMap(({ id, tasks }) => [id, ...tasks.map((task) => task.id)]);
  if (new Set(ids).size !== ids.length) {
    throw new Error('The data file contains duplicate IDs.');
  }
  return data.sections;
}

const isListOf = (value, isItem) => Array.isArray(value) && value.every(isItem);

const isSection = (value) =>
  typeof value?.id === 'string' &&
  typeof value.name === 'string' &&
  typeof value.collapsed === 'boolean' &&
  isOptionalString(value.color) &&
  isOptionalString(value.icon) &&
  isListOf(value.tasks, isTask);

const isOptionalString = (value) => value === undefined || typeof value === 'string';

const isTask = (value) =>
  typeof value?.id === 'string' && typeof value.title === 'string' && typeof value.done === 'boolean';

/** 書き込みの途中で中断しても元のデータが残るよう、一時ファイルに書き込んでから置き換える。 */
async function writeAtomically(file, content) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = `${file}.${randomUUID()}.tmp`;
  try {
    await fs.writeFile(temp, content, { mode: 0o600 });
    await replace(temp, file);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

/** Windows では、他のプロセスがファイルを開いている間は置き換えられないため、少し待って再試行する。 */
async function replace(from, to) {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fs.rename(from, to);
    } catch (error) {
      if (attempt === 5 || !['EPERM', 'EACCES', 'EBUSY'].includes(error.code)) throw error;
      await sleep(50 * attempt);
    }
  }
}

module.exports = { TodoStore };
