// Minimal DOM stub for Node-side app tests (no jsdom dependency exists).
// Implements only the narrow surface cms/src uses through createElement,
// textContent and setAttribute, plus just enough tree/class/style behaviour
// to assert rendering, events and cleanup. Real-browser behaviour is
// covered by the Playwright suite (step 4.8, Phase 6).

class FakeClassList {
  constructor(element) {
    this.element = element;
    this.set = new Set();
  }
  add(...names) {
    for (const name of names) this.set.add(name);
    this.sync();
  }
  remove(...names) {
    for (const name of names) this.set.delete(name);
    this.sync();
  }
  contains(name) {
    return this.set.has(name);
  }
  toggle(name, force) {
    const want = force === undefined ? !this.set.has(name) : Boolean(force);
    if (want) this.set.add(name);
    else this.set.delete(name);
    this.sync();
    return want;
  }
  sync() {
    this.element.attributes.set("class", [...this.set].join(" "));
  }
  fromClass(value) {
    this.set = new Set(String(value).split(/\s+/).filter(Boolean));
  }
}

class FakeStyle {
  constructor() {
    this.props = new Map();
  }
  setProperty(name, value) {
    this.props.set(name, String(value));
  }
  removeProperty(name) {
    const previous = this.props.get(name) ?? "";
    this.props.delete(name);
    return previous;
  }
  getPropertyValue(name) {
    return this.props.get(name) ?? "";
  }
}

export class FakeNode {
  constructor(tagName, ownerDocument) {
    this.nodeType = tagName === "#document-fragment" ? 11 : 1;
    this.tagName = tagName === "#document-fragment" ? "#document-fragment" : tagName.toUpperCase();
    this.ownerDocument = ownerDocument ?? null;
    this.parentNode = null;
    this.children = [];
    this.attributes = new Map();
    this.classList = new FakeClassList(this);
    this.style = new FakeStyle();
    this.listeners = new Map();
    this._text = "";
    this.events = [];
  }
  get firstChild() {
    return this.children[0] ?? null;
  }
  get childNodes() {
    return this.children;
  }
  get textContent() {
    if (this.children.length > 0) {
      return this.children.map((child) => child.textContent).join("");
    }
    return this._text;
  }
  set textContent(value) {
    for (const child of this.children) child.parentNode = null;
    this.children = [];
    this._text = String(value ?? "");
  }
  appendChild(node) {
    if (node && node.nodeType === 11) {
      while (node.firstChild) this.appendChild(node.firstChild);
      return node;
    }
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    this.children.push(node);
    return node;
  }
  removeChild(node) {
    const index = this.children.indexOf(node);
    if (index === -1) throw new Error("node is not a child");
    this.children.splice(index, 1);
    node.parentNode = null;
    return node;
  }
  insertBefore(node, reference) {
    if (!reference) return this.appendChild(node);
    const index = this.children.indexOf(reference);
    if (node.parentNode) node.parentNode.removeChild(node);
    node.parentNode = this;
    if (index === -1) this.children.push(node);
    else this.children.splice(index, 0, node);
    return node;
  }
  remove() {
    if (this.parentNode) this.parentNode.removeChild(this);
  }
  setAttribute(name, value) {
    this.attributes.set(name, String(value));
    if (name === "class") this.classList.fromClass(String(value));
  }
  getAttribute(name) {
    return this.attributes.has(name) ? this.attributes.get(name) : null;
  }
  removeAttribute(name) {
    this.attributes.delete(name);
    if (name === "class") this.classList.set.clear();
  }
  addEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    list.push(handler);
    this.listeners.set(type, list);
  }
  removeEventListener(type, handler) {
    const list = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      list.filter((entry) => entry !== handler),
    );
  }
  dispatchEvent(event) {
    this.events.push(event);
    const list = [...(this.listeners.get(event.type) ?? [])];
    for (const handler of list) handler.call(this, event);
    return true;
  }
  click() {
    this.dispatchEvent({ type: "click", target: this, preventDefault() {} });
  }
  focus() {
    if (this.ownerDocument) this.ownerDocument.activeElement = this;
  }
  matches(selector) {
    if (selector.startsWith(".")) return this.classList.contains(selector.slice(1));
    if (selector.startsWith("#")) return this.getAttribute("id") === selector.slice(1);
    return this.tagName === selector.toUpperCase();
  }
  querySelectorAll(selector) {
    const found = [];
    const walk = (node) => {
      for (const child of node.children) {
        if (child.matches(selector)) found.push(child);
        walk(child);
      }
    };
    walk(this);
    return found;
  }
  querySelector(selector) {
    return this.querySelectorAll(selector)[0] ?? null;
  }
  get isConnected() {
    let node = this;
    while (node.parentNode) node = node.parentNode;
    return node === this.ownerDocument;
  }
}

export class FakeDocument extends FakeNode {
  constructor() {
    super("#document", null);
    this.ownerDocument = this;
    this.visibilityState = "visible";
    this.documentElement = this.createElement("html");
    this.body = this.createElement("body");
    this.appendChild(this.documentElement);
    this.documentElement.appendChild(this.body);
  }
  createElement(tagName) {
    return new FakeNode(tagName, this);
  }
  createDocumentFragment() {
    return new FakeNode("#document-fragment", this);
  }
}

export function installFakeDom() {
  const document = new FakeDocument();
  const previous = {
    document: globalThis.document,
    CustomEvent: globalThis.CustomEvent,
    history: globalThis.history,
    location: globalThis.location,
  };
  globalThis.document = document;
  if (typeof globalThis.CustomEvent !== "function") {
    globalThis.CustomEvent = class CustomEventStub {
      constructor(type, init) {
        this.type = type;
        this.detail = init?.detail;
        this.bubbles = Boolean(init?.bubbles);
      }
    };
  }
  const historyCalls = [];
  globalThis.history = {
    state: null,
    pushState(state, unused, url) {
      historyCalls.push(["push", state, url]);
      this.state = state;
    },
    replaceState(state, unused, url) {
      historyCalls.push(["replace", state, url]);
      this.state = state;
    },
  };
  globalThis.location = {
    origin: "http://127.0.0.1",
    pathname: "/",
    search: "",
    hash: "",
    href: "http://127.0.0.1/",
  };
  return {
    document,
    historyCalls,
    restore() {
      globalThis.document = previous.document;
      globalThis.CustomEvent = previous.CustomEvent;
      globalThis.history = previous.history;
      globalThis.location = previous.location;
    },
  };
}

export function fire(node, type, init = {}) {
  const event = { type, target: node, preventDefault() {}, stopPropagation() {}, ...init };
  node.dispatchEvent(event);
  return event;
}
