'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const {
  detectFormat,
  stripJsonc,
  parseDenoBunConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
} = require('../src/denobun');
const { DenoBunViewModel } = require('../src/view');
const { editorHtml, csp } = require('../src/html');

const SAMPLE_DENO = fs.readFileSync(path.join(__dirname, '..', 'samples', 'deno.json'), 'utf8');
const SAMPLE_BUN = fs.readFileSync(path.join(__dirname, '..', 'samples', 'bunfig.toml'), 'utf8');

test('detectFormat identifies deno, jsr and bunfig configs', () => {
  assert.equal(detectFormat('deno.json', SAMPLE_DENO), 'deno');
  assert.equal(detectFormat('deno.jsonc', '// comment\n{}'), 'deno');
  assert.equal(detectFormat('jsr.json', '{"name":"@a/b"}'), 'jsr');
  assert.equal(detectFormat('bunfig.toml', SAMPLE_BUN), 'bunfig');
});

test('stripJsonc removes comments and trailing commas', () => {
  const raw = `{
    // line comment
    "name": "@demo/pkg", /* block */
    "tasks": { "dev": "deno run main.ts", },
  }`;
  const parsed = JSON.parse(stripJsonc(raw));
  assert.equal(parsed.name, '@demo/pkg');
  assert.equal(parsed.tasks.dev, 'deno run main.ts');
});

test('parseDenoBunConfig parses deno.json and flags lock:false, -A task and @latest import', () => {
  const p = parseDenoBunConfig(SAMPLE_DENO, 'deno.json');
  assert.equal(p.meta.format, 'Deno JSON/JSONC Config');
  assert.ok(p.stats.rowCount >= 10);
  assert.ok(p.findings.some((f) => f.rule === 'deno.lock-disabled' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.rule === 'deno.task-allow-all' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.rule === 'deno.unpinned-import' && f.severity === 'warning'));
});

test('parseDenoBunConfig parses jsr.json and flags missing exports & http import', () => {
  const jsr = JSON.stringify({
    name: '@acme/lib',
    version: '0.1.0',
    imports: { legacy: 'http://cdn.example.com/lib.js' },
  });
  const p = parseDenoBunConfig(jsr, 'jsr.json');
  assert.equal(p.meta.format, 'JSR Package Manifest');
  assert.ok(p.findings.some((f) => f.rule === 'jsr.missing-exports'));
  assert.ok(p.findings.some((f) => f.rule === 'deno.http-import' && f.severity === 'error'));
});

test('parseDenoBunConfig parses bunfig.toml cleanly and flags hardcoded token / http registry / unfrozen lockfile', () => {
  const clean = parseDenoBunConfig(SAMPLE_BUN, 'bunfig.toml');
  assert.equal(clean.meta.format, 'Bun TOML Config');
  assert.equal(clean.stats.findingErrors, 0);

  const bad = `[install]\nregistry = "http://registry.internal.local"\ntoken = "npm_hardcoded_secret_12345"\nfrozenLockfile = false\ntelemetry = true\n`;
  const p = parseDenoBunConfig(bad, 'bunfig.toml');
  assert.ok(p.findings.some((f) => f.rule === 'bunfig.hardcoded-token' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.rule === 'bunfig.insecure-registry' && f.severity === 'error'));
  assert.ok(p.findings.some((f) => f.rule === 'bunfig.unfrozen-lockfile' && f.severity === 'warning'));
  assert.ok(p.findings.some((f) => f.rule === 'bunfig.telemetry-on' && f.severity === 'warning'));
});

test('DenoBunViewModel filters and paginates entries', () => {
  const p = parseDenoBunConfig(SAMPLE_DENO, 'deno.json');
  const vm = new DenoBunViewModel(p, 'deno.json', SAMPLE_DENO.length);
  assert.equal(vm.totalCount(), p.rows.length);
  const fCount = vm.setFilter({ kind: 'findings' });
  assert.ok(fCount >= 3);
  assert.ok(vm.detail(1));
});

test('audit, diff and inventory exporters produce markdown and csv', () => {
  const a = parseDenoBunConfig(SAMPLE_DENO, 'deno.json');
  const b = parseDenoBunConfig(SAMPLE_BUN, 'bunfig.toml');
  const md = buildAuditMarkdown([{ fileName: 'deno.json', parsed: a }, { fileName: 'bunfig.toml', parsed: b }]);
  assert.match(md, /Deno & Bun Config Security & Hygiene Audit/);
  const diff = buildDiffMarkdown('deno.json', a, 'bunfig.toml', b);
  assert.match(diff, /Deno & Bun Config Diff/);
  const csv = buildInventoryCsv(a);
  assert.match(csv, /^line,badge,scope,name,value,risk,findings/m);
  const invMd = buildInventoryMarkdown(a, 'deno.json');
  assert.match(invMd, /Deno & Bun Config Inventory/);
});

test('editorHtml enforces strict CSP with nonce', () => {
  const html = editorHtml({ cspSource: 'vscode-webview://x', script: 's.js', styleUri: 's.css', title: 'deno.json', nonce: 'abc123' });
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'nonce-abc123'/);
  assert.match(csp('vscode-webview://x', 'n1'), /script-src 'nonce-n1'/);
});
