#!/usr/bin/env node
// CSS lint (Architecture.md 11.3 + the B1 CSS constraints of 4.3).
// Every selector in cms/src/styles must start with .cms-root or .cms- (the one
// exception is html.cms-modal-open); banned B1 features (aspect-ratio, inset,
// flex gap, :focus-visible/:is()/:where()/:has(), container queries, nesting,
// @import/@font-face, non-cms- @keyframes names) are rejected.
// Usage: node tools/lint-css.mjs [file|directory]   (default: cms/src/styles)

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

function stripComments(source) {
  let out = "";
  let i = 0;
  while (i < source.length) {
    if (source[i] === "/" && source[i + 1] === "*") {
      out += "  ";
      i += 2;
      while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) {
        out += source[i] === "\n" ? "\n" : " ";
        i += 1;
      }
      if (i < source.length) { out += "  "; i += 2; }
    } else {
      out += source[i];
      i += 1;
    }
  }
  return out;
}

const SELECTOR_OK = /^(\.cms-root|\.cms-[a-z0-9_-]+|html\.cms-modal-open)/;
const BANNED_PSEUDOS = [
  [/:focus-visible\b/i, ":focus-visible"],
  [/:is\s*\(/i, ":is()"],
  [/:where\s*\(/i, ":where()"],
  [/:has\s*\(/i, ":has()"],
];

export function lintCssText(source) {
  const text = stripComments(source);
  const issues = [];
  const n = text.length;
  let i = 0;

  function locate(index) {
    let line = 1;
    let lineStart = 0;
    for (let k = 0; k < index && k < n; k += 1) {
      if (text[k] === "\n") { line += 1; lineStart = k + 1; }
    }
    return { line, column: index - lineStart + 1 };
  }
  function report(index, message) {
    const { line, column } = locate(index);
    issues.push({ line, column, message });
  }
  function skipString() {
    const quote = text[i];
    i += 1;
    while (i < n && text[i] !== quote) {
      if (text[i] === "\\") i += 1;
      i += 1;
    }
    if (i < n) i += 1;
  }
  // Read until a top-level { ; or } (i is left on the terminator).
  function readPrelude() {
    const start = i;
    let depth = 0;
    while (i < n) {
      const c = text[i];
      if (c === '"' || c === "'") { skipString(); continue; }
      if (c === "(") depth += 1;
      else if (c === ")") depth = Math.max(0, depth - 1);
      else if (depth === 0 && (c === "{" || c === ";" || c === "}")) break;
      i += 1;
    }
    return { prelude: text.slice(start, i), start, term: i < n ? text[i] : "" };
  }
  function skipBlock() {
    // i is on the opening brace.
    let depth = 0;
    while (i < n) {
      const c = text[i];
      if (c === '"' || c === "'") { skipString(); continue; }
      if (c === "{") depth += 1;
      else if (c === "}") {
        depth -= 1;
        i += 1;
        if (depth === 0) return;
        continue;
      }
      i += 1;
    }
  }

  function splitSelectors(prelude, base) {
    const parts = [];
    let depth = 0;
    let start = 0;
    let k = 0;
    while (k < prelude.length) {
      const c = prelude[k];
      if (c === '"' || c === "'") {
        k += 1;
        while (k < prelude.length && prelude[k] !== c) k += 1;
      } else if (c === "(" || c === "[") depth += 1;
      else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
      else if (c === "," && depth === 0) {
        parts.push({ text: prelude.slice(start, k), offset: base + start });
        start = k + 1;
      }
      k += 1;
    }
    parts.push({ text: prelude.slice(start), offset: base + start });
    return parts;
  }

  function checkSelectors(prelude, base) {
    for (const [re, label] of BANNED_PSEUDOS) {
      const m = re.exec(prelude);
      if (m) report(base + m.index, `banned B1 pseudo-class ${label}`);
    }
    for (const part of splitSelectors(prelude, base)) {
      const selector = part.text.trim();
      if (!selector) continue;
      const offset = part.offset + (part.text.length - part.text.trimStart().length);
      if (!SELECTOR_OK.test(selector)) {
        report(offset, `selector "${selector}" must start with .cms-root, .cms-*, or html.cms-modal-open`);
      }
    }
  }

  function parseDeclarations() {
    // i is just after the opening brace of a style rule.
    const decls = [];
    while (i < n) {
      while (i < n && /\s/.test(text[i])) i += 1;
      if (i >= n) break;
      if (text[i] === "}") { i += 1; break; }
      const chunk = readPrelude();
      const body = chunk.prelude.trim();
      if (chunk.term === "{") {
        report(chunk.start + (chunk.prelude.length - chunk.prelude.trimStart().length), "nested rules are not allowed (B1)");
        skipBlock();
        continue;
      }
      if (body) {
        const colon = body.indexOf(":");
        if (colon > 0) {
          decls.push({
            prop: body.slice(0, colon).trim().toLowerCase(),
            value: body.slice(colon + 1).trim().toLowerCase(),
            index: chunk.start + (chunk.prelude.length - chunk.prelude.trimStart().length),
          });
        }
      }
      if (chunk.term === ";") { i += 1; continue; }
      if (chunk.term === "}") { i += 1; break; }
      break; // EOF
    }
    const display = decls.filter((d) => d.prop === "display").map((d) => d.value);
    const isFlex = display.some((v) => v === "flex" || v === "inline-flex");
    for (const d of decls) {
      if (d.prop === "aspect-ratio") report(d.index, "aspect-ratio is not allowed (B1)");
      if (/^inset($|-)/.test(d.prop)) report(d.index, `${d.prop} is not allowed (B1)`);
      if (d.prop === "gap" && isFlex) report(d.index, "flex gap is not allowed (B1); use grid gap");
    }
  }

  function parseRules(topLevel) {
    while (i < n) {
      while (i < n && /\s/.test(text[i])) i += 1;
      if (i >= n) return;
      if (text[i] === "}") { i += 1; return; }
      const { prelude, start, term } = readPrelude();
      const trimmed = prelude.trim();
      const atIndex = start + (prelude.length - prelude.trimStart().length);
      if (term === ";") {
        i += 1;
        if (/^@import\b/i.test(trimmed)) report(atIndex, "@import is not allowed");
        continue;
      }
      if (term === "}") { i += 1; return; }
      if (term !== "{") return; // EOF
      if (/^@(media|supports)\b/i.test(trimmed)) {
        i += 1;
        parseRules(false);
        continue;
      }
      if (/^@keyframes\b/i.test(trimmed)) {
        const name = trimmed.split(/\s+/)[1] ?? "";
        if (!/^cms-/.test(name)) report(atIndex, `@keyframes name "${name}" must start with cms-`);
        skipBlock();
        continue;
      }
      if (/^@font-face\b/i.test(trimmed)) {
        report(atIndex, "@font-face is not allowed");
        skipBlock();
        continue;
      }
      if (/^@container\b/i.test(trimmed)) {
        report(atIndex, "container queries are not allowed (B1)");
        skipBlock();
        continue;
      }
      if (trimmed.startsWith("@")) {
        skipBlock();
        continue;
      }
      checkSelectors(prelude, start);
      i += 1;
      parseDeclarations();
    }
    // topLevel only: an unterminated block is left to the CSS parser in browsers.
    void topLevel;
  }

  parseRules(true);
  return issues;
}

function collectCssFiles(target) {
  if (statSync(target).isFile()) return [target];
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".css")) files.push(full);
    }
  };
  walk(target);
  return files;
}

function main() {
  const repoRoot = resolve(fileURLToPath(new URL(".", import.meta.url)), "..");
  const target = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, "cms", "src", "styles");
  if (!existsSync(target)) {
    console.error(`lint:css: target not found: ${target}`);
    process.exit(2);
  }
  const files = collectCssFiles(target);
  let problems = 0;
  for (const file of files) {
    for (const issue of lintCssText(readFileSync(file, "utf8"))) {
      problems += 1;
      console.log(`${file}:${issue.line}:${issue.column} ${issue.message}`);
    }
  }
  if (problems > 0) {
    console.log(`lint:css FAIL (${problems} problem${problems === 1 ? "" : "s"} in ${files.length} file${files.length === 1 ? "" : "s"})`);
    process.exit(1);
  }
  console.log(`lint:css OK (${files.length} file${files.length === 1 ? "" : "s"})`);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
