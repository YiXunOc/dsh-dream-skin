"use strict";
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { listFiles, packageInventory, censusPath, fadeGate } = require('../scripts/host-consumers.cjs');

const ext = ['.js', '.mjs', '.cjs', '.css'];

test('source-linked scope reads published files without swallowing source or vendor trees', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-skin-source-corpus-'));
  const scope = path.join(temp, '@deepseek-ai');
  const pkg = path.join(temp, 'package');
  try {
    fs.mkdirSync(scope);
    for (const dir of ['lib/styles', 'src', 'tests', 'node_modules/vendor']) fs.mkdirSync(path.join(pkg, dir), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@deepseek-ai/example', files: ['lib/index.js', 'lib/styles'] }));
    for (const f of ['lib/index.js', 'lib/styles/theme.css', 'src/ghost.js', 'tests/ghost.js', 'node_modules/vendor/ghost.js']) fs.writeFileSync(path.join(pkg, f), 'test');
    fs.symlinkSync(pkg, path.join(scope, 'example'), 'dir');
    const files = listFiles(scope, ext).map((f) => path.relative(scope, f));
    assert.deepEqual(files, ['example/lib/index.js', 'example/lib/styles/theme.css']);
    assert.deepEqual(packageInventory(scope, listFiles(scope, ext)), {
      packagesOnDisk: ['example'], packagesWithCode: ['example'], packagesWithoutCode: []
    });
    fs.writeFileSync(path.join(pkg, 'package.json'), JSON.stringify({ name: '@deepseek-ai/example', files: ['src', 'lib/index.js'] }));
    assert.ok(listFiles(scope, ext).includes(path.join(scope, 'example/src/ghost.js')),
      'explicitly published source is still scanned');
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});

test('version selection keeps the old corpus and rejects an unreviewed host', () => {
  const old = JSON.parse(fs.readFileSync(censusPath('0.2.0-rc.1'), 'utf8'));
  const target = JSON.parse(fs.readFileSync(censusPath('0.2.2-rc.1'), 'utf8'));
  assert.equal(old.host.dshVersion, '0.2.0-rc.1');
  assert.equal(target.host.dshVersion, '0.2.2-rc.1');
  assert.notEqual(censusPath(old.host.dshVersion), censusPath(target.host.dshVersion));
  assert.throws(() => censusPath('0.2.2-rc.2'), /no reviewed host census/);
  assert.throws(() => fadeGate(target.fade, target.fade, '0.2.2-rc.2'), /no fade disposition/);
  assert.deepEqual(fadeGate(target.fade, target.fade, '0.2.2-rc.1').problems, []);
  assert.deepEqual(fadeGate(old.fade, old.fade, '0.2.0-rc.1').problems, []);
});

test('0.2.3-alpha.4 has its own reviewed Host census, gap and fade dispositions', () => {
  const previous = JSON.parse(fs.readFileSync(censusPath('0.2.2-rc.1'), 'utf8'));
  const current = JSON.parse(fs.readFileSync(censusPath('0.2.3-alpha.4'), 'utf8'));
  assert.equal(current.host.dshVersion, '0.2.3-alpha.4');
  assert.equal(current.host.uiThemeVersion, '0.2.3-alpha.4');
  assert.notEqual(censusPath(previous.host.dshVersion), censusPath(current.host.dshVersion));
  assert.ok(current.host.filesScanned >= previous.host.filesScanned);
  assert.ok(current.corpus.packagesWithCode.length >= previous.corpus.packagesWithCode.length);
  assert.deepEqual(Object.entries(current.gap.entries).filter(([, row]) => !row.disposition), []);
  assert.deepEqual(fadeGate(current.fade, current.fade, current.host.dshVersion).problems, []);
  assert.deepEqual(current.slots.entries['shell.bottom'], previous.slots.entries['shell.bottom']);
  assert.throws(() => censusPath('0.2.3-alpha.5'), /no reviewed host census/);
  assert.throws(() => fadeGate(current.fade, current.fade, '0.2.3-alpha.5'), /no fade disposition/);
});

test('target document preview reads the newly covered accent hover, absent on the old host', () => {
  const old = JSON.parse(fs.readFileSync(censusPath('0.2.0-rc.1'), 'utf8'));
  const target = JSON.parse(fs.readFileSync(censusPath('0.2.2-rc.1'), 'utf8'));
  const token = '--dsw-alias-interactive-bg-hover-accent';
  assert.equal(old.tokens[token].consumers, 0);
  assert.ok(target.tokens[token].consumers > 0);
  assert.deepEqual(target.gap.entries[token], undefined);
  const { buildAll } = require('../scripts/skin-system.cjs');
  assert.ok(buildAll().every(s => s.tokens[token] === s.tokens['--dsw-alias-interactive-bg-hover']));
});

test('target census exposes old live hash branches as dead instead of silently accepting them', () => {
  const { TARGET_RETIRED_HASHES } = require('../scripts/data/dead-hashes.cjs');
  const old = JSON.parse(fs.readFileSync(censusPath('0.2.0-rc.1'), 'utf8'));
  const target = JSON.parse(fs.readFileSync(censusPath('0.2.2-rc.1'), 'utf8'));
  const formerlyLive = Object.entries(old.hashes.bases).filter(([, row]) => row.files > 0).map(([base]) => base);
  assert.deepEqual(formerlyLive.sort(), ['7yHdaG', 'LVzXQa', 'Mbwy4a', 'hHd-Xa', 'lXshSW', 'uV2eYG']);
  assert.ok(formerlyLive.every(base => target.hashes.bases[base].files === 0));
  assert.deepEqual(Object.keys(TARGET_RETIRED_HASHES).sort(), formerlyLive.sort());
  for (const [base, why] of Object.entries(TARGET_RETIRED_HASHES)) assert.ok(why.length >= 50, `${base} needs a reviewed replacement, not a blanket exception`);
});

test('ordinary installed package scope continues to enumerate code', () => {
  const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'dream-skin-installed-corpus-'));
  try {
    const pkg = path.join(temp, 'example');
    fs.mkdirSync(path.join(pkg, 'lib'), { recursive: true });
    fs.writeFileSync(path.join(pkg, 'package.json'), '{"name":"@deepseek-ai/example","files":["lib/index.js"]}');
    fs.writeFileSync(path.join(pkg, 'lib/index.js'), 'test');
    assert.deepEqual(listFiles(temp, ext), [path.join(pkg, 'lib/index.js')]);
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
});
