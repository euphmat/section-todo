'use strict';

// 拡張機能を .vsix ファイル（ZIP 形式）にまとめる。
// 公式ツールの vsce は多数の npm パッケージに依存するため、Node.js の標準機能のみで作成する。

const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { createHash } = require('node:crypto');

const ROOT = path.join(__dirname, '..');
/** .vsix に含めるファイルとフォルダー。 */
const CONTENTS = ['package.json', 'README.md', 'CHANGELOG.md', 'LICENSE.txt', 'images/icon.png', 'src', 'media'];
const CONTENT_TYPES = {
  '.vsixmanifest': 'text/xml',
  '.json': 'application/json',
  '.md': 'text/markdown',
  '.txt': 'text/plain',
  '.js': 'application/javascript',
  '.html': 'text/html',
  '.css': 'text/css',
  '.png': 'image/png',
};

function main() {
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  const files = CONTENTS.flatMap(listFiles);
  const vsix = createZip([
    { name: 'extension.vsixmanifest', data: Buffer.from(vsixManifest(manifest)) },
    { name: '[Content_Types].xml', data: Buffer.from(contentTypes()) },
    ...files.map((file) => ({ name: `extension/${file}`, data: fs.readFileSync(path.join(ROOT, file)) })),
  ]);

  const output = path.join(ROOT, 'dist', `${manifest.name}-${manifest.version}.vsix`);
  fs.mkdirSync(path.dirname(output), { recursive: true });
  fs.writeFileSync(output, vsix);

  console.log(`${path.relative(process.cwd(), output)}（${vsix.length} バイト）`);
  for (const file of files) console.log(`  ${file}`);
  console.log(`SHA-256: ${createHash('sha256').update(vsix).digest('hex')}`);
}

/** ROOT からの相対パスで、ファイルの一覧を名前順に返す。 */
function listFiles(relative) {
  const absolute = path.join(ROOT, relative);
  if (!fs.statSync(absolute).isDirectory()) return [relative];
  return fs
    .readdirSync(absolute)
    .sort()
    .flatMap((name) => listFiles(`${relative}/${name}`));
}

function vsixManifest(manifest) {
  const { name, version, publisher, displayName, description, categories, keywords, engines, extensionKind } = manifest;
  const { icon, homepage, repository, bugs } = manifest;
  return `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${xml(name)}" Version="${xml(version)}" Publisher="${xml(publisher)}" />
    <DisplayName>${xml(displayName)}</DisplayName>
    <Description xml:space="preserve">${xml(description)}</Description>
    <Tags>${xml(keywords.join(','))}</Tags>
    <Categories>${xml(categories.join(','))}</Categories>
    <GalleryFlags>Public</GalleryFlags>
    <Properties>
      <Property Id="Microsoft.VisualStudio.Code.Engine" Value="${xml(engines.vscode)}" />
      <Property Id="Microsoft.VisualStudio.Code.ExtensionKind" Value="${xml(extensionKind.join(','))}" />
      <Property Id="Microsoft.VisualStudio.Code.ExecutesCode" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.GitHubFlavoredMarkdown" Value="true" />
      <Property Id="Microsoft.VisualStudio.Services.Content.Pricing" Value="Free" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Source" Value="${xml(repository.url)}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Getstarted" Value="${xml(repository.url)}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.GitHub" Value="${xml(repository.url)}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Support" Value="${xml(bugs.url)}" />
      <Property Id="Microsoft.VisualStudio.Services.Links.Learn" Value="${xml(homepage)}" />
    </Properties>
    <License>extension/LICENSE.txt</License>
    <Icon>extension/${xml(icon)}</Icon>
  </Metadata>
  <Installation>
    <InstallationTarget Id="Microsoft.VisualStudio.Code" />
  </Installation>
  <Dependencies />
  <Assets>
    <Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Details" Path="extension/README.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.Changelog" Path="extension/CHANGELOG.md" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Content.License" Path="extension/LICENSE.txt" Addressable="true" />
    <Asset Type="Microsoft.VisualStudio.Services.Icons.Default" Path="extension/${xml(icon)}" Addressable="true" />
  </Assets>
</PackageManifest>
`;
}

function contentTypes() {
  const defaults = Object.entries(CONTENT_TYPES)
    .map(([extension, type]) => `  <Default Extension="${extension}" ContentType="${type}" />\n`)
    .join('');
  return `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
${defaults}</Types>
`;
}

const xml = (text) => text.replace(/[<>&"']/g, (char) => `&#${char.charCodeAt(0)};`);

/**
 * ZIP 形式のデータを作成する。同じ内容からは常に同じ結果となるよう、更新日時は固定する。
 * @param {Array<{ name: string, data: Buffer }>} entries
 */
function createZip(entries) {
  const FIXED_DATE = (1 << 5) | 1; // 1980 年 1 月 1 日
  const bodies = [];
  const directory = [];
  let offset = 0;

  for (const { name, data } of entries) {
    const fileName = Buffer.from(name);
    const compressed = zlib.deflateRawSync(data);
    // ファイル本体の前と、末尾の一覧の両方に記録する共通の情報。
    const info = Buffer.concat([
      uint16(20), // 展開に必要な ZIP のバージョン（2.0）
      uint16(0x0800), // ファイル名の文字コードは UTF-8
      uint16(8), // 圧縮方式は Deflate
      uint16(0), // 更新時刻
      uint16(FIXED_DATE), // 更新日
      uint32(crc32(data)),
      uint32(compressed.length),
      uint32(data.length),
      uint16(fileName.length),
      uint16(0), // 拡張情報の長さ
    ]);
    const body = Buffer.concat([Buffer.from('PK\x03\x04'), info, fileName, compressed]);
    bodies.push(body);
    directory.push(
      Buffer.from('PK\x01\x02'),
      uint16(20), // 作成に使用した ZIP のバージョン
      info,
      Buffer.alloc(10), // コメントの長さ、ディスク番号、ファイル属性
      uint32(offset),
      fileName
    );
    offset += body.length;
  }

  const directoryData = Buffer.concat(directory);
  return Buffer.concat([
    ...bodies,
    directoryData,
    Buffer.from('PK\x05\x06'),
    Buffer.alloc(4), // ディスク番号
    uint16(entries.length),
    uint16(entries.length),
    uint32(directoryData.length),
    uint32(offset),
    uint16(0), // コメントの長さ
  ]);
}

function uint16(value) {
  const buffer = Buffer.alloc(2);
  buffer.writeUInt16LE(value);
  return buffer;
}

function uint32(value) {
  const buffer = Buffer.alloc(4);
  buffer.writeUInt32LE(value);
  return buffer;
}

function crc32(data) {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

main();
