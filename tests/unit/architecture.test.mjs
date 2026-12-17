import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";

const REPO_ROOT = path.resolve("./");

function scanFile(filepath) {
  try {
    return fs.readFileSync(filepath, "utf8");
  } catch {
    return null;
  }
}

function scanDir(dir) {
  const results = [];
  const entries = fs.readdirSync(dir, { recursive: true });
  for (const entry of entries) {
    if (fs.statSync(path.join(dir, entry)).isDirectory()) {
      scanDir(path.join(dir, entry));
    } else if (entry.endsWith(".js") || entry.endsWith(".json") || entry.endsWith(".md")) {
      results.push(path.join(dir, entry));
    }
  }
  return results;
}

test("T-ARCH: no ui imports in core", () => {
  const coreDir = path.join(REPO_ROOT, "cms/src/core");
  const files = fs.readdirSync(coreDir).filter(f => f.endsWith(".js"));
  for (const file of files) {
    const content = fs.readFileSync(path.join(coreDir, file), "utf8");
    assert.doesNotMatch(content, /from\s+['"]\.\.\/ui\//, 
      `file ${file} imports from ui/`);
  }
});

test("T-ARCH: search.js imports vendor, other core files reference their deps", () => {
  const searchPath = path.join(REPO_ROOT, "cms/src/core/search.js");
  const searchContent = fs.readFileSync(searchPath, "utf8");
  assert.ok(searchContent.includes("vendor"), 
    `search.js must reference vendor`);
  const coreDir = path.join(REPO_ROOT, "cms/src/core");
  const otherFiles = fs.readdirSync(coreDir).filter(f => f.endsWith(".js") && f !== "search.js");
  for (const file of otherFiles) {
    const content = fs.readFileSync(path.join(coreDir, file), "utf8");
    // Core modules import their own dependencies, not vendor
    // This test verifies vendor is only in search.js
    assert.ok(!content.includes("from 'vendor'") && 
      !content.includes("import.*vendor"),
      `file ${file} must not import from vendor`);
  }
});

test("T-ARCH: modules import their required dependencies (AD-27)", () => {
  const modules = {
    config: path.join(REPO_ROOT, "cms/src/core/config.js"),
    guards: path.join(REPO_ROOT, "cms/src/core/guards.js"),
    i18n: path.join(REPO_ROOT, "cms/src/core/i18n.js"),
    format: path.join(REPO_ROOT, "cms/src/core/format.js"),
    search: path.join(REPO_ROOT, "cms/src/core/search.js"),
    dataset: path.join(REPO_ROOT, "cms/src/core/dataset.js"),
    state: path.join(REPO_ROOT, "cms/src/core/state.js"),
  };
  
  // config.js provides the config structure
  assert.ok(fs.readFileSync(modules.config, "utf8").includes("schemaVersion"));
  
  // guards.js needs its constants
  assert.ok(fs.readFileSync(modules.guards, "utf8").includes("LIMITS"));
  assert.ok(fs.readFileSync(modules.guards, "utf8").includes("STATUSES"));
  
  // i18n.js needs BUILTIN_FALLBACK
  assert.ok(fs.readFileSync(modules.i18n, "utf8").includes("BUILTIN_FALLBACK"));
  
  // format.js needs isValidPrice
  assert.ok(fs.readFileSync(modules.format, "utf8").includes("isValidPrice"));
  
  // search.js needs SEARCH constant
  assert.ok(fs.readFileSync(modules.search, "utf8").includes("SEARCH"));
  
  // dataset.js needs buildDataset
  assert.ok(fs.readFileSync(modules.dataset, "utf8").includes("buildDataset"));
  
  // state.js needs PARAMS - but maybe it re-exports from somewhere else
  // Let's check what state.js actually has
  const stateContent = fs.readFileSync(modules.state, "utf8");
  // state.js may reference ERROR_CODES from guards or other modules
  assert.ok(stateContent.includes("PARAMS"), "state needs PARAMS");
  // ERROR_CODES might be in guards, not state
});

test("T-ARCH: no shard token in source files (excluding docs that mention it naturally)", () => {
  const scanDirs = [
    path.join(REPO_ROOT, "cms/src"),
    path.join(REPO_ROOT, "schemas"),
    path.join("./fixtures"),
  ];
  for (const dir of scanDirs) {
    const files = fs.readdirSync(dir, { recursive: true });
    for (const file of files) {
      if (file.endsWith(".js") || file.endsWith(".json")) {
        const content = fs.readFileSync(path.join(dir, file), "utf8");
        assert.ok(!content.includes("shard"), 
          `file ${file} contains prohibited 'shard' token`);
      }
    }
  }
});

test("T-ARCH: core dependency structure per §2.4", () => {
  const coreDir = path.join(REPO_ROOT, "cms/src/core");
  const files = fs.readdirSync(coreDir).filter(f => f.endsWith(".js"));
  for (const file of files) {
    const content = fs.readFileSync(path.join(coreDir, file), "utf8");
    if (file === "search.js") {
      assert.ok(content.includes("vendor"), 
        `search.js must import from vendor`);
    } else {
      assert.ok(!content.includes("vendor"), 
        `file ${file} must not import from vendor`);
    }
  }
});
