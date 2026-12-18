// T-ARCH (Architecture.md 2.4, 14.4; AC-05, AC-17, AC-33).
// Enforces the dependency rules on the syntax tree (acorn, ES2020 module), not on substrings.
// Rule codes:
//   R1  core/* never imports ui/*
//   R2  only core/search.js imports vendor/, and only vendor/minisearch/minisearch.js
//   R3  every import is relative, resolves to an existing file inside cms/src, and is a literal
//   R4  the core import graph is acyclic and core/contract.js imports nothing
//   R5  core/* uses no browser global (document, window, history, location, localStorage, ...)
//       unless the name is bound as a parameter or local in an enclosing scope
//   R6  AD-27 (static part): no core module except config.js imports config.js or reads
//       CONFIG_DEFAULTS / loadConfigSections, and no core function has a parameter named like
//       a whole configuration object. AD-27 for ui/* and app.js is checked when those exist.
//   R7  no "shard" token in cms/src, schemas, fixtures or sites (AC-17)
// Every rule has a self-test that builds a violating tree in a temporary directory.

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..", "..");
const SRC = path.join(REPO, "cms", "src");

const BROWSER_GLOBALS = new Set([
  "document", "window", "history", "location", "localStorage", "sessionStorage",
  "navigator", "globalThis", "self", "indexedDB", "fetch", "XMLHttpRequest",
]);
const CONFIG_OBJECT_PARAMS = new Set(["config", "cfg", "conf", "configuration", "sections", "settings"]);

// ---------- file helpers ----------

function listFiles(dir, exts) {
  const out = [];
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "node_modules") continue;
      out.push(...listFiles(full, exts));
    } else if (exts.includes(path.extname(entry.name))) {
      out.push(full);
    }
  }
  return out.sort();
}

function inside(parent, child) {
  const rel = path.relative(parent, child);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
}

// ---------- syntax-tree helpers ----------

function parseModule(source) {
  return parse(source, { ecmaVersion: 2020, sourceType: "module", locations: true });
}

function childNodes(node) {
  const kids = [];
  for (const key of Object.keys(node)) {
    if (key === "loc" || key === "start" || key === "end" || key === "type") continue;
    const v = node[key];
    if (Array.isArray(v)) {
      for (const x of v) if (x && typeof x.type === "string") kids.push(x);
    } else if (v && typeof v.type === "string") {
      kids.push(v);
    }
  }
  return kids;
}

function collectImports(ast) {
  const found = [];
  (function walk(n) {
    if (n.type === "ImportDeclaration") found.push({ spec: n.source.value, line: n.loc.start.line });
    else if ((n.type === "ExportNamedDeclaration" || n.type === "ExportAllDeclaration") && n.source)
      found.push({ spec: n.source.value, line: n.loc.start.line });
    else if (n.type === "ImportExpression") {
      if (n.source.type === "Literal" && typeof n.source.value === "string")
        found.push({ spec: n.source.value, line: n.loc.start.line });
      else found.push({ spec: null, line: n.loc.start.line });
    }
    for (const k of childNodes(n)) walk(k);
  })(ast);
  return found;
}

function patternNames(p, out = new Set()) {
  if (!p) return out;
  switch (p.type) {
    case "Identifier": out.add(p.name); break;
    case "ObjectPattern":
      for (const prop of p.properties) patternNames(prop.type === "RestElement" ? prop.argument : prop.value, out);
      break;
    case "ArrayPattern": for (const el of p.elements) patternNames(el, out); break;
    case "RestElement": patternNames(p.argument, out); break;
    case "AssignmentPattern": patternNames(p.left, out); break;
    default: break;
  }
  return out;
}

const isFunction = (n) =>
  n.type === "FunctionDeclaration" || n.type === "FunctionExpression" || n.type === "ArrowFunctionExpression";

// Names declared in a function or program scope (var/let/const treated as function-scoped,
// which only makes the check more permissive for exotic shadowing; documented limitation).
function collectDeclared(root, out) {
  (function walk(n, isRoot) {
    if (!isRoot && isFunction(n)) {
      if (n.type === "FunctionDeclaration" && n.id) out.add(n.id.name);
      return;
    }
    if (n.type === "ClassDeclaration" && n.id) out.add(n.id.name);
    if (n.type === "VariableDeclarator") patternNames(n.id, out);
    if (n.type === "CatchClause" && n.param) patternNames(n.param, out);
    if (n.type === "ImportDeclaration") for (const s of n.specifiers) out.add(s.local.name);
    for (const k of childNodes(n)) walk(k, false);
  })(root, true);
  return out;
}

function scopeOf(node) {
  const s = new Set();
  if (node.type === "Program") return collectDeclared(node, s);
  for (const p of node.params) patternNames(p, s);
  if (node.type === "FunctionExpression" && node.id) s.add(node.id.name);
  collectDeclared(node.body, s);
  return s;
}

// References to any name in `names` that no enclosing scope binds.
function unboundReferences(ast, names) {
  const hits = [];
  function visitPatternDefaults(p, stack) {
    if (!p) return;
    switch (p.type) {
      case "AssignmentPattern": visitPatternDefaults(p.left, stack); visit(p.right, stack); break;
      case "ObjectPattern":
        for (const prop of p.properties) {
          if (prop.type === "RestElement") visitPatternDefaults(prop.argument, stack);
          else { if (prop.computed) visit(prop.key, stack); visitPatternDefaults(prop.value, stack); }
        }
        break;
      case "ArrayPattern": for (const el of p.elements) visitPatternDefaults(el, stack); break;
      case "RestElement": visitPatternDefaults(p.argument, stack); break;
      default: break;
    }
  }
  function visit(n, stack) {
    if (!n) return;
    switch (n.type) {
      case "Identifier":
        if (names.has(n.name) && !stack.some((s) => s.has(n.name))) hits.push({ name: n.name, line: n.loc.start.line });
        return;
      case "MetaProperty": case "ImportDeclaration": case "ExportAllDeclaration":
      case "BreakStatement": case "ContinueStatement":
        return;
      case "ExportNamedDeclaration":
        if (n.declaration) visit(n.declaration, stack);
        return;
      case "MemberExpression":
        visit(n.object, stack);
        if (n.computed) visit(n.property, stack);
        return;
      case "Property": case "PropertyDefinition": case "MethodDefinition":
        if (n.computed) visit(n.key, stack);
        visit(n.value, stack);
        return;
      case "LabeledStatement":
        visit(n.body, stack);
        return;
      case "VariableDeclarator":
        visitPatternDefaults(n.id, stack);
        visit(n.init, stack);
        return;
      case "CatchClause":
        visit(n.body, stack);
        return;
      case "FunctionDeclaration": case "FunctionExpression": case "ArrowFunctionExpression": {
        const next = stack.concat([scopeOf(n)]);
        for (const p of n.params) visitPatternDefaults(p, next);
        visit(n.body, next);
        return;
      }
      default:
        for (const k of childNodes(n)) visit(k, stack);
    }
  }
  visit(ast, [scopeOf(ast)]);
  return hits;
}

function functionParamNames(ast) {
  const found = [];
  (function walk(n) {
    if (isFunction(n)) for (const p of n.params) for (const name of patternNames(p)) found.push({ name, line: n.loc.start.line });
    for (const k of childNodes(n)) walk(k);
  })(ast);
  return found;
}

// ---------- the rules, over a source tree rooted at `root` (cms/src layout) ----------

export function checkTree(root) {
  const violations = [];
  const vendorDir = path.join(root, "vendor");
  const coreDir = path.join(root, "core");
  const uiDir = path.join(root, "ui");
  const rel = (f) => path.relative(root, f).split(path.sep).join("/");
  const files = listFiles(root, [".js"]).filter((f) => !inside(vendorDir, f));
  const coreFiles = files.filter((f) => inside(coreDir, f));
  const graph = new Map(); // core file -> core files it imports
  const asts = new Map();

  for (const file of files) {
    let ast;
    try {
      ast = parseModule(fs.readFileSync(file, "utf8"));
    } catch (e) {
      violations.push(`PARSE ${rel(file)}: ${e.message}`);
      continue;
    }
    asts.set(file, ast);
    const isCore = inside(coreDir, file);
    const edges = [];
    for (const imp of collectImports(ast)) {
      if (imp.spec === null) {
        violations.push(`R3 ${rel(file)}:${imp.line} dynamic import with a non-literal specifier`);
        continue;
      }
      if (!imp.spec.startsWith("./") && !imp.spec.startsWith("../")) {
        violations.push(`R3 ${rel(file)}:${imp.line} bare or URL import "${imp.spec}"`);
        continue;
      }
      const target = path.resolve(path.dirname(file), imp.spec);
      if (!inside(root, target)) {
        violations.push(`R3 ${rel(file)}:${imp.line} import "${imp.spec}" resolves outside cms/src`);
        continue;
      }
      if (!fs.existsSync(target) || !fs.statSync(target).isFile()) {
        violations.push(`R3 ${rel(file)}:${imp.line} import "${imp.spec}" does not resolve to a file`);
        continue;
      }
      if (isCore && inside(uiDir, target)) violations.push(`R1 ${rel(file)}:${imp.line} core imports ui "${imp.spec}"`);
      if (inside(vendorDir, target)) {
        const okFile = rel(file) === "core/search.js";
        const okTarget = rel(target) === "vendor/minisearch/minisearch.js";
        if (!okFile || !okTarget) violations.push(`R2 ${rel(file)}:${imp.line} imports vendor "${imp.spec}"`);
      }
      if (isCore && inside(coreDir, target)) {
        edges.push(target);
        if (rel(target) === "core/config.js" && rel(file) !== "core/config.js")
          violations.push(`R6 ${rel(file)}:${imp.line} imports core/config.js (modules receive their section as an argument)`);
      }
    }
    if (isCore) graph.set(file, edges);
  }

  // R4: contract.js is a leaf; the core graph is acyclic.
  const contract = path.join(coreDir, "contract.js");
  if (graph.has(contract)) {
    const ast = asts.get(contract);
    if (ast && collectImports(ast).length > 0) violations.push("R4 core/contract.js must not import anything");
  }
  const state = new Map(); // 1 = on stack, 2 = done
  const stack = [];
  const visit = (f) => {
    state.set(f, 1);
    stack.push(f);
    for (const g of graph.get(f) || []) {
      if (!graph.has(g)) continue;
      if (state.get(g) === 1) {
        const cyc = stack.slice(stack.indexOf(g)).concat([g]).map(rel).join(" -> ");
        violations.push(`R4 import cycle: ${cyc}`);
      } else if (!state.has(g)) visit(g);
    }
    stack.pop();
    state.set(f, 2);
  };
  for (const f of coreFiles) if (!state.has(f)) visit(f);

  // R5 and R6 on core files.
  for (const file of coreFiles) {
    const ast = asts.get(file);
    if (!ast) continue;
    for (const hit of unboundReferences(ast, BROWSER_GLOBALS))
      violations.push(`R5 ${rel(file)}:${hit.line} uses browser global "${hit.name}" without binding it`);
    if (rel(file) !== "core/config.js") {
      for (const hit of unboundReferences(ast, new Set(["CONFIG_DEFAULTS", "loadConfigSections"])))
        violations.push(`R6 ${rel(file)}:${hit.line} references "${hit.name}"`);
      // CONFIG_DEFAULTS and loadConfigSections are imported bindings when used, so also scan names bound by import.
      (function walk(n) {
        if (n.type === "ImportDeclaration")
          for (const s of n.specifiers)
            if (s.type === "ImportSpecifier" && ["CONFIG_DEFAULTS", "loadConfigSections"].includes(s.imported.name))
              violations.push(`R6 ${rel(file)}:${n.loc.start.line} imports "${s.imported.name}"`);
        for (const k of childNodes(n)) walk(k);
      })(ast);
      for (const p of functionParamNames(ast))
        if (CONFIG_OBJECT_PARAMS.has(p.name))
          violations.push(`R6 ${rel(file)}:${p.line} parameter "${p.name}" looks like a whole configuration object`);
    }
  }
  return violations;
}

// R7
const SHARD_EXTS = [".js", ".mjs", ".json", ".css", ".html"];
export function scanShard(dirs, skipDirs = []) {
  const found = [];
  for (const dir of dirs) {
    for (const file of listFiles(dir, SHARD_EXTS)) {
      if (skipDirs.some((s) => inside(s, file))) continue;
      if (/shard/i.test(fs.readFileSync(file, "utf8"))) found.push(file);
    }
  }
  return found;
}

// ---------- the real tree ----------

test("T-ARCH: cms/src satisfies R1-R6 (Architecture.md 2.4, AD-27, AC-05, AC-33)", () => {
  assert.ok(fs.existsSync(path.join(SRC, "core", "search.js")), "cms/src/core/search.js must exist");
  assert.deepEqual(checkTree(SRC), []);
});

test("T-ARCH: search.js is the only importer of the vendored library (AC-05)", () => {
  const importers = listFiles(path.join(SRC, "core"), [".js"]).filter((f) => {
    const imps = collectImports(parseModule(fs.readFileSync(f, "utf8")));
    return imps.some((i) => i.spec && i.spec.includes("vendor/"));
  });
  assert.deepEqual(importers.map((f) => path.basename(f)), ["search.js"]);
});

test("T-ARCH: no 'shard' token in cms/src, schemas, fixtures or sites (AC-17)", () => {
  const dirs = [SRC, path.join(REPO, "schemas"), path.join(REPO, "fixtures"), path.join(REPO, "sites")];
  // The vendored third-party file is byte-identical and out of our control; it is exempt.
  const hits = scanShard(dirs, [path.join(SRC, "vendor")]);
  assert.deepEqual(hits.map((f) => path.relative(REPO, f)), []);
});

// ---------- self-tests: each rule fails when violated ----------

function makeTree(files) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "tarch-"));
  const base = {
    "core/contract.js": "export const A = 1;\n",
    "core/search.js": 'import M from "../vendor/minisearch/minisearch.js";\nimport { A } from "./contract.js";\nexport const s = [M, A];\n',
    "vendor/minisearch/minisearch.js": "export default class M {}\n",
  };
  for (const [name, content] of Object.entries({ ...base, ...files })) {
    if (content === null) continue;
    const full = path.join(root, name);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  }
  return root;
}

function expectRule(files, rule) {
  const root = makeTree(files);
  try {
    const v = checkTree(root);
    assert.ok(v.some((x) => x.startsWith(rule + " ")), `expected ${rule}, got ${JSON.stringify(v)}`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

function expectClean(files) {
  const root = makeTree(files);
  try {
    assert.deepEqual(checkTree(root), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test("T-ARCH self-test: a clean tree passes", () => {
  expectClean({ "core/a.js": 'import { A } from "./contract.js";\nexport const x = A;\n' });
});

test("T-ARCH self-test R1: core importing ui fails", () => {
  expectRule({ "ui/u.js": "export const u = 1;\n", "core/a.js": 'import { u } from "../ui/u.js";\nexport const x = u;\n' }, "R1");
});

test("T-ARCH self-test R2: a non-search module importing vendor fails", () => {
  expectRule({ "core/a.js": 'import M from "../vendor/minisearch/minisearch.js";\nexport const x = M;\n' }, "R2");
  expectRule({ "ui/u.js": 'import M from "../vendor/minisearch/minisearch.js";\nexport const x = M;\n' }, "R2");
});

test("T-ARCH self-test R3: bare, URL, escaping, missing and dynamic imports fail", () => {
  expectRule({ "core/a.js": 'import x from "minisearch";\nexport { x };\n' }, "R3");
  expectRule({ "core/a.js": 'import x from "https://cdn.example/x.js";\nexport { x };\n' }, "R3");
  expectRule({ "core/a.js": 'import x from "../../outside.js";\nexport { x };\n' }, "R3");
  expectRule({ "core/a.js": 'import x from "./missing.js";\nexport { x };\n' }, "R3");
  expectRule({ "core/a.js": "export const f = (p) => import(p);\n" }, "R3");
  expectRule({ "core/a.js": 'export { y } from "left-pad";\n' }, "R3");
});

test("T-ARCH self-test R4: cycles and a non-leaf contract.js fail", () => {
  expectRule({ "core/a.js": 'import { b } from "./b.js";\nexport const a = b;\n', "core/b.js": 'import { a } from "./a.js";\nexport const b = a;\n' }, "R4");
  expectRule({ "core/b.js": "export const b = 1;\n", "core/contract.js": 'import { b } from "./b.js";\nexport const A = b;\n' }, "R4");
});

test("T-ARCH self-test R5: unbound browser globals fail, bound names pass", () => {
  expectRule({ "core/a.js": "export const t = () => document.title;\n" }, "R5");
  expectRule({ "core/a.js": "export const t = () => typeof localStorage;\n" }, "R5");
  expectRule({ "core/a.js": "const h = { history };\nexport default h;\n" }, "R5");
  expectRule({ "core/a.js": "export function f() { return globalThis; }\n" }, "R5");
  expectClean({ "core/a.js": "export function f(document) { return document.title; }\n" });
  expectClean({ "core/a.js": "export function f() { const window = {}; return window; }\n" });
  expectClean({ "core/a.js": "export const f = (o) => o.location + o.history + { location: 1 }.location;\n" });
  expectClean({ "core/a.js": 'export function f({ location } = {}) { return location; }\n' });
});

test("T-ARCH self-test R6: reading config machinery or whole config objects fails", () => {
  expectRule({ "core/config.js": "export function loadConfigSections() {}\n", "core/a.js": 'import { loadConfigSections } from "./config.js";\nexport const x = loadConfigSections;\n' }, "R6");
  expectRule({ "core/a.js": "export function f(config) { return config; }\n" }, "R6");
  expectRule({ "core/a.js": "export function f(sections) { return sections; }\n" }, "R6");
  expectRule({ "core/a.js": 'import { CONFIG_DEFAULTS } from "./contract.js";\nexport const x = CONFIG_DEFAULTS;\n' }, "R6");
  expectClean({ "core/config.js": 'import { A } from "./contract.js";\nexport function loadConfigSections(raw) { return [raw, A]; }\n' });
});

test("T-ARCH self-test R7: a shard token is found, a clean file is not", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "shard-"));
  try {
    fs.writeFileSync(path.join(dir, "clean.json"), '{"a":1}');
    assert.deepEqual(scanShard([dir]), []);
    fs.writeFileSync(path.join(dir, "bad.json"), '{"Shards":[]}');
    assert.deepEqual(scanShard([dir]).map((f) => path.basename(f)), ["bad.json"]);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
