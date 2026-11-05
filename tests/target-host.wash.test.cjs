// Target-host computed-style gate: read the compiled 0.2.2-alpha.3 CSS, never a remembered hash.
// This is a narrow host contract: the grid owns footer geometry and the skin owns paint.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { extractSheets } = require('../scripts/craft-audit.cjs');
const { hostCss, runChrome, measureTargetHost, checkTargetHostReadings, targetHostHasNoFade } = require('../scripts/wash-cascade.cjs');

const ROOT = process.env.DSH_HOST_ROOT;
const sidebarFile = ROOT && path.join(ROOT, 'dsh-client-ui-sidebar', 'lib', 'client.js');
const skip = sidebarFile && fs.existsSync(sidebarFile) ? false
  : 'target host sidebar CSS unavailable (set DSH_HOST_ROOT to an @deepseek-ai package scope)';

function page(sidebar, material, names) {
  const { root, region, foot, settings, actions } = names;
  return `<!doctype html><html><head><style>${sidebar}</style><style>${material}</style>
  <style>html,body{margin:0}.fixture-decoy_footerActions{background:rgb(7,7,7);margin:0;border:1px solid red}</style></head>
  <body><div class="${root}" style="width:280px;height:400px">
  <div class="${region}" id="region">Region</div>
  <div class="${foot}" id="foot"><div class="${actions}" id="actions"><button id="action">Action</button></div>
  <div class="${settings}" id="settings">Settings</div></div></div>
  <div class="fixture-decoy_footerActions" id="decoy">Decoy</div><output id="count">0</output>
  <script>document.getElementById('action').onclick=()=>document.getElementById('count').textContent='1';
  const sample=()=>{const ids=['region','foot','actions','settings','decoy'];
    const read=e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {left:s.marginLeft,right:s.marginRight,padLeft:s.paddingLeft,padRight:s.paddingRight,width:s.width,bg:s.backgroundColor,shadow:s.boxShadow,border:s.borderTopWidth,rectLeft:r.left,rectRight:r.right}};
    return {...Object.fromEntries(ids.map(id=>[id,read(document.getElementById(id))])),count:document.getElementById('count').textContent}};
  const plain=sample();document.getElementById('action').click();
  document.documentElement.setAttribute('data-dsh-dream-skin-wash','');const washed=sample();
  document.title='DSH_RESULTS'+JSON.stringify([plain,washed]);</script></body></html>`;
}

test('target host: footer paint is scoped and grid geometry stays host-owned', { skip }, (t) => {
  const sidebar = hostCss(ROOT, 'dsh-client-ui-sidebar', '_footArea');
  assert.ok(sidebar, 'target host sidebar CSS must be readable');
  const prefix = sidebar.match(/\.([\w-]+)_footArea(?:[\s,{.:]|$)/)?.[1];
  assert.ok(prefix, 'derive footer CSS module hash from target host');
  for (const suffix of ['root', 'regionArea', 'settingsArea', 'footerActions'])
    assert.match(sidebar, new RegExp(`\\.${prefix}_${suffix}(?:[\\s,{.:]|$)`), `${suffix} must be owned by the same host CSS module`);
  assert.match(sidebar, new RegExp(`\\.${prefix}_scrollArea\\{[^}]*grid-template-columns:`), 'host scroll area owns grid columns');
  assert.match(sidebar, new RegExp(`\\.${prefix}_regionArea\\{[^}]*grid-area:4/2`), 'host grid owns the region seat');
  assert.match(sidebar, new RegExp(`\\.${prefix}_footArea\\{[^}]*display:flex`), 'host owns footer layout');
  assert.doesNotMatch(sidebar, new RegExp(`\\.${prefix}_regionArea\\{[^}]*margin-left:`), 'old bled-region convention is gone');
  const names = Object.fromEntries(['root', 'region', 'foot', 'settings', 'actions'].map((key, i) => [key, `${prefix}_${['root', 'regionArea', 'footArea', 'settingsArea', 'footerActions'][i]}`]));
  const src = fs.readFileSync(path.join(__dirname, '..', 'lib', 'client.js'), 'utf8');
  const material = extractSheets(src).find((s) => /material/.test(s.id))?.css;
  assert.ok(material, 'shipping material CSS must be present');
  const verdict = runChrome(page(sidebar, material, names));
  if (!verdict.ran) return t.skip(`no usable browser: ${verdict.why}`);
  assert.ifError(verdict.error);
  const [plain, washed] = verdict.readings;
  const hostOnly = runChrome(page(sidebar, '', names));
  assert.ok(hostOnly.ran && !hostOnly.error, `host-only control must run: ${hostOnly.why || hostOnly.error}`);
  const [baseline, baselineWash] = hostOnly.readings;
  for (const id of ['region', 'foot', 'actions', 'settings']) {
    assert.deepEqual(plain[id], baseline[id], `skin must not change ${id} host paint/geometry`);
    assert.deepEqual(washed[id], baselineWash[id], `wash must not change ${id} host paint/geometry`);
  }
  assert.equal(plain.count, '0');
  assert.equal(washed.count, '1', 'footer control click remains active');
  assert.deepEqual(plain.decoy, baseline.decoy, 'outside footer decoy stays untouched');
  assert.deepEqual(washed.decoy, baselineWash.decoy);
  const moved = material.replace(/\[class\$="_footArea"\][^{]*\{\s*background: transparent;/,
    (rule) => rule.replace('background: transparent;', 'margin-left: -4px; background: transparent;'));
  assert.notEqual(moved, material, 'negative control must modify the live foot rule');
  const negative = runChrome(page(sidebar, moved, names));
  assert.ok(negative.ran && !negative.error, `negative control must run: ${negative.why || negative.error}`);
  assert.equal(negative.readings[0].foot.left, '-4px', 'the gate sees a reintroduced geometry override');
  assert.notDeepEqual(negative.readings[0].foot, baseline.foot, 'negative control must fail host equality');
  const cliFixture = measureTargetHost({ root: ROOT });
  assert.ok(cliFixture.ran && !cliFixture.error, 'the CLI target fixture runs in the real browser');
  assert.deepEqual(checkTargetHostReadings(cliFixture), [], 'the CLI grades target computed values');
  const mutated = structuredClone(cliFixture);
  mutated.readings[0].foot.left = '-4px';
  assert.match(checkTargetHostReadings(mutated).join(' '), /foot: skin changed/, 'the CLI grader rejects reintroduced geometry');
});

test('target classifier refuses a disappearing workspace fade only on the new grid contract', { skip }, () => {
  assert.equal(targetHostHasNoFade(ROOT), true, 'target classifier recognizes the exact host shape');
  assert.equal(targetHostHasNoFade(path.join(ROOT, 'does-not-exist')), false, 'missing host cannot be silently accepted');
});
