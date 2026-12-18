// DOM helpers (Architecture.md 4.3): elements are built only with
// createElement, textContent and setAttribute. No HTML parsing anywhere.

export function el(tag, className, text) {
  const node = globalThis.document.createElement(tag);
  if (className) node.setAttribute("class", className);
  if (text !== undefined && text !== null) node.textContent = String(text);
  return node;
}

export function clearChildren(node) {
  while (node && node.firstChild) node.removeChild(node.firstChild);
}

export function listen(listeners, target, type, handler) {
  target.addEventListener(type, handler);
  if (Array.isArray(listeners)) listeners.push({ target, type, handler });
}

export function removeListeners(listeners) {
  if (!Array.isArray(listeners)) return;
  for (const entry of listeners) {
    try {
      entry.target.removeEventListener(entry.type, entry.handler);
    } catch {
      // Ignored.
    }
  }
  listeners.length = 0;
}

export function setHidden(node, hidden) {
  if (!node) return;
  if (hidden) node.setAttribute("hidden", "");
  else node.removeAttribute("hidden");
}
