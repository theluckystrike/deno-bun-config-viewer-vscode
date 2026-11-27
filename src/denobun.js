'use strict';
// Offline parser and static hygiene auditor for deno.json, deno.jsonc, jsr.json, jsr.jsonc and bunfig.toml.
// Plain JavaScript, zero network calls, zero CLI execution.

const SECRET_VAL_RE = /(ghp_[A-Za-z0-9]{10,}|npm_[A-Za-z0-9]{10,}|sk_live_[A-Za-z0-9_-]{8,}|Bearer\s+[A-Za-z0-9._-]{12,}|[A-Za-z0-9_-]{24,}\.[A-Za-z0-9_-]{10,})/i;
const ENV_REF_RE = /^\$\{?[A-Z0-9_]+\}?$/;

function detectFormat(fileName = '', text = '') {
  const base = String(fileName || '').toLowerCase();
  if (base === 'bunfig.toml' || base.endsWith('.toml')) return 'bunfig';
  if (base.startsWith('jsr.json')) return 'jsr';
  if (base.startsWith('deno.json')) return 'deno';
  if (/^\s*\[install(\.scopes)?\]/m.test(text) || /^\s*\[test\]/m.test(text)) return 'bunfig';
  return 'deno';
}

function formatLabel(fmt) {
  switch (fmt) {
    case 'bunfig': return 'Bun TOML Config';
    case 'jsr': return 'JSR Package Manifest';
    default: return 'Deno JSON/JSONC Config';
  }
}

function stripJsonc(src) {
  let out = '';
  let inStr = false;
  let quote = '';
  let i = 0;
  while (i < src.length) {
    const ch = src[i];
    const next = src[i + 1];
    if (inStr) {
      out += ch;
      if (ch === '\\' && i + 1 < src.length) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === quote) inStr = false;
      i += 1;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inStr = true;
      quote = ch;
      out += ch;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '/') {
      while (i < src.length && src[i] !== '\n') i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n') out += '\n';
        i += 1;
      }
      i += 2;
      continue;
    }
    out += ch;
    i += 1;
  }
  return out.replace(/,\s*([}\]])/g, '$1');
}

function findKeyLine(lines, key) {
  const esc = String(key).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`["']?${esc}["']?\\s*:`);
  for (let i = 0; i < lines.length; i += 1) {
    if (re.test(lines[i])) return i + 1;
  }
  return 1;
}

function parseDenoBunConfig(input, fileName = 'deno.json') {
  const text = Buffer.isBuffer(input) ? input.toString('utf8') : String(input || '');
  const lines = text.split(/\r?\n/);
  const fmt = detectFormat(fileName, text);

  const rows = [];
  const taskImportItems = [];
  const ruleItems = [];
  const hygieneItems = [];
  const findings = [];

  function addRow(row) {
    const idx = rows.length + 1;
    const entry = {
      index: idx,
      line: row.line || 1,
      name: String(row.name || ''),
      scope: String(row.scope || 'root'),
      kind: row.kind || 'rule',
      badge: row.badge || 'CFG',
      value: String(row.value == null ? '' : row.value),
      raw: String(row.raw || ''),
      attrs: row.attrs || {},
      findings: [],
      errorCount: 0,
      warningCount: 0,
      risk: 'ok',
    };
    rows.push(entry);
    if (entry.kind === 'taskImport') {
      taskImportItems.push({
        line: entry.line,
        group: entry.scope,
        name: entry.name,
        value: entry.value,
        status: 'ok',
        detail: entry.raw,
        rowIndex: idx,
      });
    } else {
      ruleItems.push({
        line: entry.line,
        group: entry.scope,
        name: entry.name,
        value: entry.value,
        status: 'ok',
        detail: entry.raw,
        rowIndex: idx,
      });
    }
    return entry;
  }

  function addFinding(row, severity, rule, message, target) {
    const f = {
      line: row ? row.line : 1,
      severity,
      rule,
      target: target || (row ? row.name : fileName),
      message,
    };
    findings.push(f);
    hygieneItems.push({
      line: f.line,
      check: rule,
      target: f.target,
      status: severity,
      detail: message,
    });
    if (row) {
      row.findings.push(f);
      if (severity === 'error') {
        row.errorCount += 1;
        row.risk = 'error';
      } else if (severity === 'warning') {
        row.warningCount += 1;
        if (row.risk !== 'error') row.risk = 'warning';
      }
      const list = row.kind === 'taskImport' ? taskImportItems : ruleItems;
      const item = list.find((x) => x.rowIndex === row.index);
      if (item && (severity === 'error' || item.status !== 'error')) item.status = severity;
    }
  }

  function addHygienePass(check, target, detail, line = 1) {
    hygieneItems.push({ line, check, target, status: 'ok', detail });
  }

  if (fmt === 'bunfig') {
    let section = 'root';
    let tokenHits = 0;
    for (let i = 0; i < lines.length; i += 1) {
      const trimmed = lines[i].trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const secM = /^\[([^\]]+)\]$/.exec(trimmed);
      if (secM) {
        section = secM[1].trim();
        continue;
      }
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim().replace(/^["']|["']$/g, '');
      const valRaw = trimmed.slice(eq + 1).replace(/\s+#.*$/, '').trim();
      const val = valRaw.replace(/^["']|["']$/g, '');
      const isTaskImport = section.startsWith('install') || key === 'preload';
      const r = addRow({
        line: i + 1,
        scope: section,
        name: key,
        value: val,
        kind: isTaskImport ? 'taskImport' : 'rule',
        badge: section.startsWith('install') ? 'REG' : (section === 'test' ? 'TEST' : 'BUN'),
        raw: trimmed,
        attrs: { section, key, value: val },
      });
      const kLow = key.toLowerCase();
      const vLow = val.toLowerCase();
      const inlineTokM = /\b(?:token|password)\s*=\s*["']?([^"',}\s]+)["']?/i.exec(val);
      const credVal = (kLow === 'token' || kLow === 'password') ? val : (inlineTokM ? inlineTokM[1] : '');
      if (credVal && !ENV_REF_RE.test(credVal)) {
        tokenHits += 1;
        addFinding(r, 'error', 'bunfig.hardcoded-token', `Registry credential "${key}" in [${section}] is hardcoded instead of referencing an env variable like $NPM_TOKEN.`, key);
      }
      if (/http:\/\//i.test(val) && !/http:\/\/(localhost|127\.0\.0\.1)\b/i.test(val)) {
        addFinding(r, 'error', 'bunfig.insecure-registry', `Plaintext HTTP registry URL in [${section}].${key}. Use HTTPS.`, key);
      }
      if ((kLow === 'insecure' && vLow === 'true') || (kLow === 'verify' && vLow === 'false')) {
        addFinding(r, 'error', 'bunfig.tls-disabled', `TLS verification is weakened (${key} = ${val}).`, key);
      }
      if (kLow === 'frozenlockfile' && vLow === 'false') {
        addFinding(r, 'warning', 'bunfig.unfrozen-lockfile', 'frozenLockfile is false; CI builds may silently drift dependency versions.', key);
      }
      if (kLow === 'telemetry' && vLow === 'true') {
        addFinding(r, 'warning', 'bunfig.telemetry-on', 'telemetry is explicitly enabled in bunfig.toml.', key);
      }
      if (kLow === 'auto' && vLow === 'force') {
        addFinding(r, 'warning', 'bunfig.auto-install-force', 'install.auto = "force" automatically fetches packages at runtime.', key);
      }
    }
    if (tokenHits === 0) addHygienePass('bunfig.token-hygiene', 'bunfig.toml', 'No hardcoded registry tokens detected.');
  } else {
    let data;
    try {
      data = JSON.parse(stripJsonc(text));
    } catch (e) {
      throw new Error(`Invalid JSON/JSONC in ${fileName}: ${e.message}`);
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error(`Expected top-level JSON object in ${fileName}.`);
    }

    const metaKeys = ['name', 'version', 'license', 'lock', 'nodeModulesDir', 'importMap', 'unstable', 'workspace'];
    for (const k of metaKeys) {
      if (data[k] === undefined) continue;
      const val = typeof data[k] === 'object' ? JSON.stringify(data[k]) : String(data[k]);
      const line = findKeyLine(lines, k);
      const r = addRow({
        line,
        scope: 'package',
        name: k,
        value: val,
        kind: 'rule',
        badge: k === 'lock' ? 'LOCK' : 'META',
        raw: `"${k}": ${JSON.stringify(data[k])}`,
        attrs: { key: k, value: data[k] },
      });
      if (k === 'lock' && data[k] === false) {
        addFinding(r, 'error', 'deno.lock-disabled', 'lock is set to false; dependency integrity verification is disabled.', 'lock');
      }
    }
    if (data.lock !== false) {
      addHygienePass('deno.lockfile', 'lock', 'Lockfile verification is not disabled.');
    }

    if (data.exports !== undefined) {
      const expObj = typeof data.exports === 'string' ? { '.': data.exports } : (data.exports || {});
      for (const [k, v] of Object.entries(expObj)) {
        addRow({
          line: findKeyLine(lines, k),
          scope: 'exports',
          name: k,
          value: String(v),
          kind: 'taskImport',
          badge: 'EXPORT',
          raw: `"${k}": "${v}"`,
          attrs: { subpath: k, entry: v },
        });
      }
    } else if (fmt === 'jsr') {
      addFinding(rows[0] || null, 'warning', 'jsr.missing-exports', 'jsr.json is missing an "exports" field.', 'exports');
    }

    if (data.tasks && typeof data.tasks === 'object') {
      let allowAllCount = 0;
      for (const [k, v] of Object.entries(data.tasks)) {
        const cmd = typeof v === 'string' ? v : (v && v.command ? v.command : JSON.stringify(v));
        const line = findKeyLine(lines, k);
        const r = addRow({
          line,
          scope: 'tasks',
          name: k,
          value: cmd,
          kind: 'taskImport',
          badge: 'TASK',
          raw: `"${k}": ${JSON.stringify(v)}`,
          attrs: { task: k, command: cmd },
        });
        if (/(^|\s)(--allow-all|-A)(\s|$)/.test(cmd)) {
          allowAllCount += 1;
          addFinding(r, 'error', 'deno.task-allow-all', `Task "${k}" grants unrestricted permissions (allow-all / -A flag).`, k);
        } else if (/(^|\s)--allow-(run|env|net)(\s|$)/.test(cmd)) {
          addFinding(r, 'warning', 'deno.task-broad-perm', `Task "${k}" uses unscoped allow-run, allow-env or allow-net permissions without a target allowlist.`, k);
        }
        if (SECRET_VAL_RE.test(cmd)) {
          addFinding(r, 'error', 'deno.task-secret', `Task "${k}" appears to embed a literal credential or token.`, k);
        }
      }
      if (allowAllCount === 0) addHygienePass('deno.task-permissions', 'tasks', 'No unrestricted allow-all or -A tasks detected.');
    }

    if (data.imports && typeof data.imports === 'object') {
      let unpinned = 0;
      for (const [k, v] of Object.entries(data.imports)) {
        const spec = String(v);
        const line = findKeyLine(lines, k);
        const r = addRow({
          line,
          scope: 'imports',
          name: k,
          value: spec,
          kind: 'taskImport',
          badge: spec.startsWith('jsr:') ? 'JSR' : (spec.startsWith('npm:') ? 'NPM' : 'IMPORT'),
          raw: `"${k}": "${spec}"`,
          attrs: { alias: k, specifier: spec },
        });
        if (/^http:\/\//i.test(spec) && !/^http:\/\/(localhost|127\.0\.0\.1)\b/i.test(spec)) {
          addFinding(r, 'error', 'deno.http-import', `Import "${k}" uses plaintext HTTP URL "${spec}".`, k);
        }
        if (/@(latest|\*)\b/i.test(spec) || (/^(jsr|npm):[^@]+$/.test(spec.replace(/^(jsr|npm):@[^/]+\//, '$1:')))) {
          unpinned += 1;
          addFinding(r, 'warning', 'deno.unpinned-import', `Import "${k}" (${spec}) is not pinned to a concrete version range.`, k);
        }
      }
      if (unpinned === 0) addHygienePass('deno.import-pinning', 'imports', 'All import-map entries specify versions.');
    }

    if (data.compilerOptions && typeof data.compilerOptions === 'object') {
      for (const [k, v] of Object.entries(data.compilerOptions)) {
        const line = findKeyLine(lines, k);
        const r = addRow({
          line,
          scope: 'compilerOptions',
          name: k,
          value: typeof v === 'object' ? JSON.stringify(v) : String(v),
          kind: 'rule',
          badge: 'TSC',
          raw: `"${k}": ${JSON.stringify(v)}`,
          attrs: { option: k, value: v },
        });
        if (k === 'strict' && v === false) {
          addFinding(r, 'warning', 'deno.compiler-non-strict', 'compilerOptions.strict is false.', 'compilerOptions.strict');
        }
      }
    }

    for (const sec of ['lint', 'fmt', 'test', 'publish']) {
      if (!data[sec] || typeof data[sec] !== 'object') continue;
      for (const [k, v] of Object.entries(data[sec])) {
        const val = typeof v === 'object' ? JSON.stringify(v) : String(v);
        const line = findKeyLine(lines, k);
        const r = addRow({
          line,
          scope: sec,
          name: k,
          value: val,
          kind: 'rule',
          badge: sec.toUpperCase(),
          raw: `"${k}": ${JSON.stringify(v)}`,
          attrs: { section: sec, key: k, value: v },
        });
        if (sec === 'lint' && k === 'rules' && v && Array.isArray(v.exclude) && v.exclude.some((x) => /no-eval|no-explicit-any|ban-ts-comment/i.test(x))) {
          addFinding(r, 'warning', 'deno.lint-weakened', `lint.rules.exclude disables safety rule(s): ${v.exclude.join(', ')}.`, 'lint.rules.exclude');
        }
      }
    }
  }

  const findingErrors = findings.filter((f) => f.severity === 'error').length;
  const findingWarnings = findings.filter((f) => f.severity === 'warning').length;

  return {
    meta: { format: formatLabel(fmt), formatKey: fmt, fileName },
    totalLines: lines.length,
    rows,
    taskImportItems,
    ruleItems,
    hygieneItems,
    findings,
    stats: {
      rowCount: rows.length,
      taskImportCount: taskImportItems.length,
      ruleCount: ruleItems.length,
      hygieneCount: hygieneItems.length,
      findingErrors,
      findingWarnings,
    },
  };
}

function buildAuditMarkdown(entries) {
  const out = ['# Deno & Bun Config Security & Hygiene Audit', ''];
  let totalErrors = 0;
  let totalWarnings = 0;
  for (const { parsed } of entries) {
    totalErrors += parsed.stats.findingErrors;
    totalWarnings += parsed.stats.findingWarnings;
  }
  out.push(`- **Files audited:** ${entries.length}`);
  out.push(`- **Errors:** ${totalErrors}`);
  out.push(`- **Warnings:** ${totalWarnings}`);
  out.push('');
  for (const { fileName, parsed } of entries) {
    out.push(`## ${fileName} (${parsed.meta.format})`);
    out.push(`- Entries: ${parsed.stats.rowCount} · Tasks & Imports: ${parsed.stats.taskImportCount} · Rules: ${parsed.stats.ruleCount}`);
    if (parsed.findings.length === 0) {
      out.push('- Static findings: None (clean)');
    } else {
      out.push('');
      out.push('| Line | Severity | Rule | Target | Message |');
      out.push('| ---: | --- | --- | --- | --- |');
      for (const f of parsed.findings) {
        out.push(`| ${f.line} | ${f.severity.toUpperCase()} | \`${f.rule}\` | \`${f.target}\` | ${f.message} |`);
      }
    }
    out.push('');
  }
  return out.join('\n');
}

function buildDiffMarkdown(leftName, leftParsed, rightName, rightParsed) {
  const keyOf = (r) => `${r.scope}::${r.name}`;
  const leftMap = new Map(leftParsed.rows.map((r) => [keyOf(r), r]));
  const rightMap = new Map(rightParsed.rows.map((r) => [keyOf(r), r]));
  const added = [];
  const removed = [];
  const changed = [];
  for (const [k, r] of rightMap.entries()) {
    if (!leftMap.has(k)) added.push(r);
    else if (leftMap.get(k).value !== r.value) changed.push({ key: k, before: leftMap.get(k).value, after: r.value });
  }
  for (const [k, r] of leftMap.entries()) {
    if (!rightMap.has(k)) removed.push(r);
  }
  const out = [
    `# Deno & Bun Config Diff: ${leftName} vs ${rightName}`,
    '',
    `- **Added:** ${added.length}`,
    `- **Removed:** ${removed.length}`,
    `- **Changed:** ${changed.length}`,
    `- **Findings:** ${leftParsed.findings.length} -> ${rightParsed.findings.length}`,
    '',
  ];
  if (changed.length) {
    out.push('## Changed Entries', '', '| Key | Baseline | Target |', '| --- | --- | --- |');
    for (const c of changed) out.push(`| \`${c.key}\` | \`${c.before}\` | \`${c.after}\` |`);
    out.push('');
  }
  if (added.length) {
    out.push('## Added Entries', '');
    for (const r of added) out.push(`- \`${r.scope}.${r.name}\` = \`${r.value}\``);
    out.push('');
  }
  if (removed.length) {
    out.push('## Removed Entries', '');
    for (const r of removed) out.push(`- \`${r.scope}.${r.name}\` = \`${r.value}\``);
    out.push('');
  }
  return out.join('\n');
}

function csvCell(s) {
  const str = String(s == null ? '' : s);
  return /[",\r\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
}

function buildInventoryCsv(parsed) {
  const lines = ['line,badge,scope,name,value,risk,findings'];
  for (const r of parsed.rows) {
    lines.push([r.line, r.badge, r.scope, r.name, r.value, r.risk, r.findings.map((f) => f.rule).join(';')].map(csvCell).join(','));
  }
  return `${lines.join('\n')}\n`;
}

function buildInventoryMarkdown(parsed, fileName) {
  const out = [
    `# Deno & Bun Config Inventory: ${fileName}`,
    '',
    `- **Format:** ${parsed.meta.format}`,
    `- **Entries:** ${parsed.stats.rowCount}`,
    `- **Errors / Warnings:** ${parsed.stats.findingErrors} / ${parsed.stats.findingWarnings}`,
    '',
    '| Line | Type | Section | Key | Value | Risk |',
    '| ---: | --- | --- | --- | --- | --- |',
  ];
  for (const r of parsed.rows) {
    out.push(`| ${r.line} | \`${r.badge}\` | \`${r.scope}\` | \`${r.name}\` | \`${r.value.replace(/\|/g, '\\|')}\` | ${r.risk} |`);
  }
  return `${out.join('\n')}\n`;
}

module.exports = {
  detectFormat,
  stripJsonc,
  parseDenoBunConfig,
  buildAuditMarkdown,
  buildDiffMarkdown,
  buildInventoryCsv,
  buildInventoryMarkdown,
};
