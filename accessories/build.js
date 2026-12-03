#!/usr/bin/env node
// Rebuilds the static site's generated parts from ../sdk, so the site never drifts from the SDK:
//   vendor/      the SDK runtime the pages load (console.css, remote.css, identity.js, remote.js, controls.js, remotekit/)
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

// Screenshots are not generated: they live only in assets/shots/ (hand-maintained, never in the SDK) and the pages and
// the SDK's READMEs load them from https://emberkit.shuvam.xyz/assets/shots/.

// 2. the download
const ZIP = path.join(SITE, 'sdk.zip');
fs.rmSync(ZIP, { force: true });
execFileSync('zip', ['-rq', ZIP, 'sdk', '-x', 'sdk/node_modules/*', '*.DS_Store', '*/.DS_Store'], { cwd: ROOT, stdio: 'inherit' });

const kb = (f) => Math.round(fs.statSync(f).size / 1024);
console.log(`vendor/ ${VENDOR.length} files · sdk.zip ${kb(ZIP)} KB`);
fs.writeFileSync(path.join(SITE, 'sdk.zip.json'), JSON.stringify({ bytes: fs.statSync(ZIP).size, built: new Date().toISOString() }) + '\n');
