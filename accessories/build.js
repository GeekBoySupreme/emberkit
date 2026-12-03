#!/usr/bin/env node
// Rebuilds the static site's generated parts from ../sdk, so the site never drifts from the SDK:
//   vendor/      the SDK runtime the pages load (console.css, remote.css, identity.js, remote.js, controls.js, remotekit/)
//   assets/shots the screenshots the docs page shows (from sdk/docs/assets and sdk/sdk/remotekit/assets)
//   sdk.zip      the download: the whole sdk/ folder, without node_modules or .DS_Store
// Run from anywhere:  node accessories/build.js
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const SITE = __dirname;
const ROOT = path.resolve(SITE, '..');
const SDK = path.join(ROOT, 'sdk');
const LIB = path.join(SDK, 'sdk');

const copy = (from, to) => { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); };

// 1. vendor: the SDK files the pages need
const VENDOR = ['console.css', 'remote.css', 'host.css', 'identity.js', 'remote.js', 'controls.js', 'remotekit/remotekit.css', 'remotekit/remotekit.js'];
fs.rmSync(path.join(SITE, 'vendor'), { recursive: true, force: true });
for (const f of VENDOR) copy(path.join(LIB, f), path.join(SITE, 'vendor', f));

// 2. screenshots for the docs page
const SHOTS = path.join(SITE, 'assets', 'shots');
fs.rmSync(SHOTS, { recursive: true, force: true });
for (const dir of [path.join(SDK, 'docs', 'assets'), path.join(LIB, 'remotekit', 'assets')]) {
  if (!fs.existsSync(dir)) continue;
  for (const f of fs.readdirSync(dir)) if (/\.(png|jpe?g|svg|webp)$/i.test(f)) copy(path.join(dir, f), path.join(SHOTS, f));
}

// 3. the download
const ZIP = path.join(SITE, 'sdk.zip');
fs.rmSync(ZIP, { force: true });
execFileSync('zip', ['-rq', ZIP, 'sdk', '-x', 'sdk/node_modules/*', '*.DS_Store', '*/.DS_Store'], { cwd: ROOT, stdio: 'inherit' });

const kb = (f) => Math.round(fs.statSync(f).size / 1024);
console.log(`vendor/ ${VENDOR.length} files · assets/shots/ ${fs.readdirSync(SHOTS).length} images · sdk.zip ${kb(ZIP)} KB`);
fs.writeFileSync(path.join(SITE, 'sdk.zip.json'), JSON.stringify({ bytes: fs.statSync(ZIP).size, built: new Date().toISOString() }) + '\n');
