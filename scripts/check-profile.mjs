#!/usr/bin/env node
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';

const rootDir = resolve(import.meta.dirname, '..');
const readmePath = join(rootDir, 'README.md');
const assetsDir = join(rootDir, 'assets');
const workflowsDir = join(rootDir, '.github', 'workflows');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const errors = [];
const checks = [];

function check(label, condition, detail = '') {
  if (condition) {
    checks.push(`  [OK] ${label}${detail ? ` (${detail})` : ''}`);
  } else {
    errors.push(`  [FAIL] ${label}${detail ? ` — ${detail}` : ''}`);
  }
}

// 1. README presence & URL integrity
check('README.md exists', existsSync(readmePath));
if (existsSync(readmePath)) {
  const readme = readFileSync(readmePath, 'utf8');
  check('README.md is non-empty', readme.trim().length > 0, `${readme.length} chars`);

  // Validate all raw GitHub asset URLs and relative asset paths referenced in README.md
  const assetRefs = new Set();
  for (const m of readme.matchAll(/https:\/\/raw\.githubusercontent\.com\/HaydenAlberighi\/HaydenAlberighi\/main\/(assets\/[^\s"')>]+)/g)) {
    assetRefs.add(m[1]);
  }
  for (const m of readme.matchAll(/(?:src|href)="(assets\/[^"]+)"/g)) {
    assetRefs.add(m[1]);
  }
  const missingRefs = [...assetRefs].filter((rel) => !existsSync(join(rootDir, rel)));
  check(
    'All README asset references exist in assets/',
    missingRefs.length === 0,
    missingRefs.length === 0 ? `${assetRefs.size} checked` : `missing: ${missingRefs.join(', ')}`,
  );

  // Validate syntax of every HTTP(S) URL in README.md
  const rawUrls = [...readme.matchAll(/https?:\/\/[^\s"')>]+/g)].map((m) => m[0]);
  const invalidUrls = [];
  for (const u of new Set(rawUrls)) {
    try {
      new URL(u);
    } catch {
      invalidUrls.push(u);
    }
  }
  check(
    'All external URLs in README.md are syntactically valid',
    invalidUrls.length === 0,
    invalidUrls.length === 0 ? `${new Set(rawUrls).size} unique URLs` : invalidUrls.join(', '),
  );
}

// 2. Validate PNG assets in assets/
check('assets/ directory exists', existsSync(assetsDir));
if (existsSync(assetsDir)) {
  const pngFiles = readdirSync(assetsDir).filter((f) => f.toLowerCase().endsWith('.png')).sort();
  check('PNG assets present', pngFiles.length > 0, `${pngFiles.length} files`);

  for (const file of pngFiles) {
    const full = join(assetsDir, file);
    const buf = readFileSync(full);
    const validSig = buf.length >= 24 && buf.subarray(0, 8).equals(PNG_SIGNATURE);
    if (validSig) {
      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      const kib = (statSync(full).size / 1024).toFixed(1);
      check(`Asset ${file} is valid PNG`, width > 0 && height > 0, `${width}x${height}, ${kib} KiB`);
    } else {
      check(`Asset ${file} is valid PNG`, false, 'invalid PNG header');
    }
  }
}

// 3. Workflows directory check
check('.github/workflows directory exists', existsSync(workflowsDir));
if (existsSync(workflowsDir)) {
  const workflows = readdirSync(workflowsDir).filter((f) => /\.ya?ml$/.test(f)).sort();
  check('GitHub Actions workflows present', workflows.length > 0, workflows.join(', '));
}

// Optional live check for key primary links when --check-links is passed
if (process.argv.includes('--check-links') && existsSync(readmePath)) {
  const readme = readFileSync(readmePath, 'utf8');
  const primaryUrls = [...new Set([...readme.matchAll(/https?:\/\/[^\s"')>]+/g)].map((m) => m[0]))].filter(
    (u) => !u.includes('img.shields.io') && !u.includes('capsule-render.vercel.app') && !u.includes('raw.githubusercontent.com'),
  );
  for (const url of primaryUrls) {
    try {
      const res = await fetch(url, { method: 'HEAD', redirect: 'follow', signal: AbortSignal.timeout(8000) });
      check(`Live link reachable: ${url}`, res.ok || res.status === 405, `HTTP ${res.status}`);
    } catch (err) {
      check(`Live link reachable: ${url}`, false, err.message);
    }
  }
}

console.log('HaydenAlberighi profile check:');
for (const line of checks) console.log(line);

if (errors.length > 0) {
  console.error('\nFailures:');
  for (const line of errors) console.error(line);
  process.exit(1);
}

console.log(`\nAll ${checks.length} checks passed.`);
