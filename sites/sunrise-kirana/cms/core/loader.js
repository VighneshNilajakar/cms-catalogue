// All network access (Architecture.md 5.4, section 7). DOM-free: the fetch
// implementation and the instance AbortSignal are injected by the caller.
// Bodies are read as text and parsed here so transport failures (FETCH,
// TIMEOUT, ABORT) stay distinct from malformed JSON (PARSE) and a 404 keeps
// its status for the single re-sync of 7.6.

import { FETCH } from "./contract.js";
import { guardManifest } from "./guards.js";

function failure(code, message, status) {
  const error = { code, message };
  if (typeof status === "number") error.status = status;
  return { ok: false, error };
}

function defaultSleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isObject(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function createLoader(depsArg) {
  const deps = isObject(depsArg) ? depsArg : {};
  const fetchFn = typeof deps.fetchFn === "function" ? deps.fetchFn : null;
  const instanceSignal = deps.signal ?? null;
  const paths = isObject(deps.paths) ? deps.paths : {};
  const dataBase = typeof paths.data === "string" ? paths.data : null;
  const timeoutMs =
    Number.isFinite(deps.timeoutMs) && deps.timeoutMs > 0 ? deps.timeoutMs : FETCH.timeoutMs;
  const retryDelayMs =
    Number.isFinite(deps.retryDelayMs) && deps.retryDelayMs >= 0
      ? deps.retryDelayMs
      : FETCH.retryDelayMs;
  const sleepFn = typeof deps.sleepFn === "function" ? deps.sleepFn : defaultSleep;
  // Stage-5 measurement hooks (14.3): fired by fetchAllThree only, after all
  // three bodies are downloaded and after all three are parsed. Optional;
  // a throwing hook must never break loading.
  const onDataDownloaded = typeof deps.onDataDownloaded === "function" ? deps.onDataDownloaded : null;
  const onDataParsed = typeof deps.onDataParsed === "function" ? deps.onDataParsed : null;

  function notifyDataStage(hook) {
    if (hook === null) return;
    try {
      hook();
    } catch {
      // Measurement hooks never break loading.
    }
  }

  function aborted() {
    return Boolean(instanceSignal && instanceSignal.aborted);
  }

  // One attempt. Returns { kind: "response"|"error", ... } internally.
  async function attempt(url, noCache) {
    if (fetchFn === null) {
      return { kind: "error", code: "FETCH", message: "no fetch implementation available" };
    }
    if (aborted()) {
      return { kind: "error", code: "ABORT", message: "request aborted" };
    }
    let controller = null;
    try {
      controller = new AbortController();
    } catch {
      controller = null;
    }
    const onInstanceAbort = () => {
      try {
        if (controller) controller.abort();
      } catch {
        // Ignored: the attempt result already reflects the abort.
      }
    };
    if (instanceSignal && typeof instanceSignal.addEventListener === "function") {
      try {
        instanceSignal.addEventListener("abort", onInstanceAbort, { once: true });
      } catch {
        // A hostile signal must not break loading; timeout still applies.
      }
    }
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      onInstanceAbort();
    }, timeoutMs);
    const options = { credentials: "same-origin" };
    if (controller) options.signal = controller.signal;
    if (noCache) options.cache = "no-cache";
    try {
      const response = await fetchFn(url, options);
      if (!isObject(response)) {
        return { kind: "error", code: "FETCH", message: "fetch returned no response" };
      }
      const status = typeof response.status === "number" ? response.status : 0;
      const text = await response.text();
      return { kind: "response", status, text: typeof text === "string" ? text : String(text) };
    } catch (error) {
      if (aborted()) {
        return { kind: "error", code: "ABORT", message: "request aborted" };
      }
      if (timedOut) {
        return { kind: "error", code: "TIMEOUT", message: "request timed out" };
      }
      const detail = error && typeof error.message === "string" ? error.message : "network error";
      return { kind: "error", code: "FETCH", message: detail };
    } finally {
      clearTimeout(timer);
      if (instanceSignal && typeof instanceSignal.removeEventListener === "function") {
        try {
          instanceSignal.removeEventListener("abort", onInstanceAbort);
        } catch {
          // Ignored.
        }
      }
    }
  }

  function classify(result) {
    if (result.kind === "error") {
      return { retryable: result.code === "FETCH" || result.code === "TIMEOUT", result: null, error: result };
    }
    const { status } = result;
    if (status >= 200 && status < 300) return { retryable: false, result, error: null };
    return {
      retryable: status >= 500 && status < 600,
      result: null,
      error: { code: "FETCH", message: `HTTP ${status}`, status },
    };
  }

  // Transport half of loadJson: the same attempts and retry rules, but the
  // body stays text so callers can parse after every download in a stage has
  // finished (7.2/14.3: download and parse measured separately).
  async function loadText(url, options) {
    const noCache = Boolean(options && options.noCache);
    if (typeof url !== "string" || url === "") {
      return failure("FETCH", "a URL is required");
    }
    let lastError = null;
    for (let tryIndex = 0; tryIndex < 2; tryIndex += 1) {
      if (tryIndex > 0) {
        try {
          await sleepFn(retryDelayMs);
        } catch {
          // A failing sleep must not swallow the retry decision.
        }
        if (aborted()) return failure("ABORT", "request aborted");
      }
      const outcome = classify(await attempt(url, noCache));
      if (outcome.result !== null) {
        return { ok: true, text: outcome.result.text };
      }
      lastError = outcome.error;
      if (!outcome.retryable || tryIndex === 1) break;
    }
    return failure(lastError.code, lastError.message, lastError.status);
  }

  async function loadJson(url, options) {
    const loaded = await loadText(url, options);
    if (!loaded.ok) return loaded;
    try {
      return { ok: true, value: JSON.parse(loaded.text) };
    } catch {
      return failure("PARSE", "response is not valid JSON");
    }
  }

  function loadConfig(url) {
    return loadJson(url);
  }

  function loadStrings(url) {
    return loadJson(url);
  }

  function loadManifest() {
    if (dataBase === null) return Promise.resolve(failure("FETCH", "no data location available"));
    return loadJson(`${dataBase}manifest.json`, { noCache: true });
  }

  function loadDataFile(relativePath) {
    if (dataBase === null) return Promise.resolve(failure("FETCH", "no data location available"));
    if (
      typeof relativePath !== "string" ||
      relativePath.includes("/") ||
      relativePath.includes("\\") ||
      relativePath.includes("..")
    ) {
      return Promise.resolve(failure("FETCH", "invalid data file path"));
    }
    return loadJson(`${dataBase}${relativePath}`);
  }

  const FILE_ORDER = [
    ["taxonomy", "taxonomy"],
    ["catalog", "catalog"],
    ["stock", "stock"],
  ];

  function loadDataText(relativePath) {
    if (dataBase === null) return Promise.resolve(failure("FETCH", "no data location available"));
    if (
      typeof relativePath !== "string" ||
      relativePath.includes("/") ||
      relativePath.includes("\\") ||
      relativePath.includes("..")
    ) {
      return Promise.resolve(failure("FETCH", "invalid data file path"));
    }
    return loadText(`${dataBase}${relativePath}`);
  }

  async function fetchAllThree(manifestValue) {
    const files = isObject(manifestValue) && isObject(manifestValue.files) ? manifestValue.files : {};
    const entries = FILE_ORDER.map(([kind, key]) => [kind, files[key]]);
    // Stage 5 downloads first (parallel, all required), then parses: the
    // 14.3 marks separate the two, per 7.2. Error attribution keeps file
    // order (taxonomy, catalog, stock), as before.
    const results = await Promise.all(
      entries.map(([, file]) =>
        loadDataText(isObject(file) ? file.path : undefined).then((res) => ({ res })),
      ),
    );
    for (let i = 0; i < FILE_ORDER.length; i += 1) {
      const kind = FILE_ORDER[i][0];
      const { res } = results[i];
      if (!res.ok) {
        const error = { ...res.error, file: kind };
        return { ok: false, error };
      }
    }
    notifyDataStage(onDataDownloaded);
    const docs = {};
    for (let i = 0; i < FILE_ORDER.length; i += 1) {
      const kind = FILE_ORDER[i][0];
      try {
        docs[kind] = JSON.parse(results[i].res.text);
      } catch {
        return { ok: false, error: { code: "PARSE", message: "response is not valid JSON", file: kind } };
      }
    }
    notifyDataStage(onDataParsed);
    return { ok: true, value: { manifest: manifestValue, ...docs } };
  }

  // Stages 5-6 transport half (7.1, 7.6): the three files in parallel, all
  // required; on a 404 refetch the manifest at most once and restart once
  // with the new manifest when its datasetVersion differs. Files from two
  // manifests are never mixed. Returns raw parsed documents; guards are the
  // caller's stage 6.
  async function loadDataFiles(manifestValue) {
    const first = await fetchAllThree(manifestValue);
    if (first.ok) return { ok: true, value: { ...first.value, resynced: false } };
    if (first.error.status !== 404) return first;
    const refetched = await loadManifest();
    if (!refetched.ok) return first;
    const guarded = guardManifest(refetched.value);
    if (guarded.value === null) return first;
    const previousVersion =
      isObject(manifestValue) && typeof manifestValue.datasetVersion === "number"
        ? manifestValue.datasetVersion
        : null;
    if (guarded.value.datasetVersion === previousVersion) return first;
    const second = await fetchAllThree(guarded.value);
    if (!second.ok) return second;
    return { ok: true, value: { ...second.value, resynced: true } };
  }

  return { loadJson, loadConfig, loadStrings, loadManifest, loadDataFile, loadDataFiles };
}
