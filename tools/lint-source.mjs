#!/usr/bin/env node
// Source lint (Architecture.md 4.3): parses cms/src/**/*.js as ES2020 modules
// with acorn and scans for banned APIs by identifier. The vendored library
// (any path containing a vendor/ segment) is exempt from the identifier scan
// but must parse as ES2020 and contain no import statements.
// Usage: node tools/lint-source.mjs [file|directory]   (default: cms/src)

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { parse } from "acorn";

const MEMBER_RULES = new Map([
  ["replaceAll", "String.prototype.replaceAll"],
  ["at", "Array.prototype.at"],
  ["findLast", "Array.prototype.findLast"],
  ["innerHTML", "innerHTML"],
  ["outerHTML", "outerHTML"],
  ["insertAdjacentHTML", "insertAdjacentHTML"],
]);

function memberPropertyName(node) {
  if (!node.computed && node.property?.type === "Identifier") return node.property.name;
  if (node.computed && node.property?.type === "Literal" && typeof node.property.value === "string") return node.property.value;
  return null;
}

function calleeName(node) {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression") return memberPropertyName(node);
  return null;
}

export function lintSourceText(source, { isVendor = false } = {}) {
  const issues = [];
  let ast;
  try {
    ast = parse(source, { ecmaVersion: 2020, sourceType: "module", locations: true });
  } catch (e) {
    issues.push({
      line: e.loc?.line ?? 1,
      column: (e.loc?.column ?? 0) + 1,
      message: `parse error (ES2020): ${e.message}`,
    });
    return issues;
  }

  const report = (node, message) => {
    issues.push({
      line: node.loc?.start.line ?? 1,
      column: (node.loc?.start.column ?? 0) + 1,
      message,
    });
  };
  const isNode = (v) => v !== null && typeof v === "object" && typeof v.type === "string";

  function visit(node, parent, asyncDepth) {
    let depth = asyncDepth;
    if (
      node.type === "FunctionDeclaration" ||
      node.type === "FunctionExpression" ||
      node.type === "ArrowFunctionExpression"
    ) {
      depth = node.async ? asyncDepth + 1 : 0;
    }

    if (node.type === "ImportDeclaration" && isVendor) {
      report(node, "vendor file must not contain import statements");
    }

    if (!isVendor) {
      if (node.type === "MemberExpression") {
        const prop = memberPropertyName(node);
        const obj = node.object?.type === "Identifier" ? node.object.name : null;
        if (prop && MEMBER_RULES.has(prop)) {
          report(node, `banned API: ${MEMBER_RULES.get(prop)}`);
        } else if (obj === "Promise" && prop === "any") {
          report(node, "banned API: Promise.any");
        } else if (obj === "Object" && prop === "hasOwn") {
          report(node, "banned API: Object.hasOwn");
        } else if (obj === "AbortSignal" && prop === "timeout") {
          report(node, "banned API: AbortSignal.timeout");
        } else if (obj === "crypto" && prop === "randomUUID") {
          report(node, "banned API: crypto.randomUUID");
        } else if (obj === "document" && prop === "write") {
          report(node, "banned API: document.write");
        }
      }

      if (node.type === "Identifier") {
        const isMemberProperty =
          parent?.type === "MemberExpression" && parent.property === node && !parent.computed;
        if (!isMemberProperty && (node.name === "structuredClone" || node.name === "eval")) {
          report(node, `banned API: ${node.name}`);
        }
      }

      if (node.type === "NewExpression" && node.callee?.type === "Identifier" && node.callee.name === "Function") {
        report(node, "banned API: new Function");
      }

      if (node.type === "CallExpression") {
        const name = calleeName(node.callee);
        if (name === "setTimeout" || name === "setInterval") {
          const first = node.arguments?.[0];
          const isString =
            first?.type === "Literal" && typeof first.value === "string" ||
            first?.type === "TemplateLiteral" && first.expressions.length === 0;
          if (isString) report(node, `banned API: ${name} with a string argument`);
        }
      }

      if (node.type === "AwaitExpression" && depth === 0) {
        report(node, "top-level await is not allowed (exceeds ES2020/B1)");
      }
      if (node.type === "AssignmentExpression" && ["||=", "&&=", "??="].includes(node.operator)) {
        report(node, `logical assignment ${node.operator} exceeds ES2020`);
      }
      if (node.type === "PrivateIdentifier") {
        report(node, "private members exceed ES2020");
      }
      if (node.type === "PropertyDefinition" || node.type === "ClassProperty") {
        report(node, "class fields exceed ES2020");
      }
      if (node.type === "Literal") {
        if (typeof node.value === "number" && typeof node.raw === "string" && node.raw.includes("_")) {
          report(node, "numeric separators exceed ES2020");
        }
        if (node.regex && typeof node.regex.flags === "string" && node.regex.flags.includes("d")) {
          report(node, "regex d flag exceeds ES2020");
        }
      }
    }

    for (const key of Object.keys(node)) {
      if (key === "loc" || key === "range") continue;
      const value = node[key];
      if (Array.isArray(value)) {
        for (const child of value) if (isNode(child)) visit(child, node, depth);
      } else if (isNode(value)) {
        visit(value, node, depth);
      }
    }
  }

  visit(ast, null, 0);
  return issues;
}

function collectJsFiles(target) {
  const stat = statSync(target);
  if (stat.isFile()) return [target];
  const files = [];
  const walk = (dir) => {
    for (const entry of readdirSync(dir, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".js")) files.push(full);
    }
  };
  walk(target);
  return files;
}

function main() {
  const toolsDir = fileURLToPath(new URL(".", import.meta.url));
  const repoRoot = resolve(toolsDir, "..");
  const target = process.argv[2] ? resolve(process.argv[2]) : join(repoRoot, "cms", "src");
  if (!existsSync(target)) {
    console.error(`lint:source: target not found: ${target}`);
    process.exit(2);
  }
  const files = collectJsFiles(target);
  let problems = 0;
  for (const file of files) {
    const isVendor = file.split(sep).includes("vendor");
    const issues = lintSourceText(readFileSync(file, "utf8"), { isVendor });
    for (const issue of issues) {
      problems += 1;
      console.log(`${file}:${issue.line}:${issue.column} ${issue.message}`);
    }
  }
  if (problems > 0) {
    console.log(`lint:source FAIL (${problems} problem${problems === 1 ? "" : "s"} in ${files.length} file${files.length === 1 ? "" : "s"})`);
    process.exit(1);
  }
  console.log(`lint:source OK (${files.length} file${files.length === 1 ? "" : "s"})`);
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) main();
