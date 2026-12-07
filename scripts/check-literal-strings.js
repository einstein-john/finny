#!/usr/bin/env node
'use strict';

/**
 * Flags literal user-visible text in .tsx files under app/ and src/ui/ (ADR-017: all text goes through t()).
 *
 * Heuristic, dependency-free. Detects:
 *  - JSX text nodes containing letters (single-line only; multi-line text nodes are not seen)
 *  - string literals passed to title, label, placeholder, accessibilityLabel, headerTitle
 *    (JSX attribute form and object-property form)
 *
 * Suppress a line with `// i18n-ignore` on that line or the line above it.
 * Skip a whole file with `// i18n-ignore-file`.
 *
 * Exit code 0 when clean, 1 when findings exist.
 */

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const SCAN_DIRS = ['app', path.join('src', 'ui')];
const SKIP_DIRS = new Set(['node_modules', '.expo', 'dist']);

const PROP_NAMES = 'title|label|placeholder|accessibilityLabel|headerTitle';
// Text between '>' and '<' on one line. A '>' preceded by '=' or '-' is an arrow or operator, not a tag end.
const JSX_TEXT = /(?<![=-])>([^<>{}\n]*[A-Za-z][^<>{}\n]*)</g;
// prop="text", prop={"text"}, prop: 'text'
const PROP_LITERAL = new RegExp(
  `\\b(${PROP_NAMES})\\s*(?:=|:)\\s*(?:\\{\\s*)?(["'])([^"'\\n]*[A-Za-z][^"'\\n]*)\\2`,
  'g',
);
// Code-like JSX text that is not user-visible copy.
const CODE_LIKE = /[;=]|&&|\|\|/;

function collectTsxFiles(dir, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch (error) {
    if (error.code === 'ENOENT') return out;
    throw error;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      collectTsxFiles(full, out);
    } else if (entry.isFile() && entry.name.endsWith('.tsx')) {
      out.push(full);
    }
  }
  return out;
}

function isSuppressed(lines, index) {
  const current = lines[index];
  const previous = index > 0 ? lines[index - 1] : '';
  return current.includes('i18n-ignore') || previous.includes('i18n-ignore');
}

function scanFile(file) {
  const source = fs.readFileSync(file, 'utf8');
  if (source.includes('i18n-ignore-file')) return [];

  const lines = source.split('\n');
  const findings = [];

  lines.forEach((rawLine, index) => {
    const trimmed = rawLine.trim();
    if (trimmed === '' || trimmed.startsWith('//') || trimmed.startsWith('/*') || trimmed.startsWith('*')) return;
    if (isSuppressed(lines, index)) return;

    for (const match of rawLine.matchAll(JSX_TEXT)) {
      const text = match[1].trim();
      if (!text || CODE_LIKE.test(text)) continue;
      findings.push({ file, line: index + 1, kind: 'jsx-text', text });
    }

    for (const match of rawLine.matchAll(PROP_LITERAL)) {
      findings.push({ file, line: index + 1, kind: `prop ${match[1]}`, text: match[3].trim() });
    }
  });

  return findings;
}

function main() {
  const files = SCAN_DIRS.flatMap((dir) => collectTsxFiles(path.join(ROOT, dir), []));
  const findings = files.flatMap((file) => scanFile(file));

  for (const finding of findings) {
    const relative = path.relative(ROOT, finding.file);
    console.log(`${relative}:${finding.line}: [${finding.kind}] "${finding.text}"`);
  }
  console.log(`i18n literal check: ${findings.length} finding(s) in ${files.length} file(s)`);
  process.exit(findings.length > 0 ? 1 : 0);
}

main();
