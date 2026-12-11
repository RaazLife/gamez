import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const ts = require("typescript");
const modulePaths = fileURLToPath(new URL("../node_modules", import.meta.url));
process.env.NODE_PATH = [process.env.NODE_PATH, modulePaths].filter(Boolean).join(":");
require("node:module")._initPaths();

const temporaryDirectory = mkdtempSync(join(tmpdir(), "gamez-build-preview-test-"));
const compiledPath = join(temporaryDirectory, "game-build-preview.cjs");
const source = readFileSync(new URL("../src/lib/game-build-preview.ts", import.meta.url), "utf8");
const compiled = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
});
writeFileSync(compiledPath, compiled.outputText);
const { createBuildPreview } = require(compiledPath);

after(() => rmSync(temporaryDirectory, { recursive: true, force: true }));

function parseAttributes(value) {
  const attributes = new Map();
  const pattern = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;
  let match;
  while ((match = pattern.exec(value))) attributes.set(match[1].toLowerCase(), match[2] ?? match[3] ?? match[4] ?? "");
  return attributes;
}

function escapeAttribute(value) {
  return value.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
}

class FakeElement {
  constructor(document, tagName, attributes, content, markup, isVoid = false) {
    this.document = document;
    this.tagName = tagName.toUpperCase();
    this.attributes = attributes;
    this.content = content;
    this.markup = markup;
    this.isVoid = isVoid;
  }

  get outerHTML() {
    const attributes = [...this.attributes].map(([name, value]) => value === "" ? ` ${name}` : ` ${name}="${escapeAttribute(value)}"`).join("");
    const opening = `<${this.tagName.toLowerCase()}${attributes}>`;
    return this.isVoid ? opening : `${opening}${this.content}</${this.tagName.toLowerCase()}>`;
  }

  get textContent() { return this.content; }
  set textContent(value) { this.content = String(value); this.commit(); }
  getAttribute(name) { return this.attributes.has(name.toLowerCase()) ? this.attributes.get(name.toLowerCase()) : null; }
  hasAttribute(name) { return this.attributes.has(name.toLowerCase()); }

  setAttribute(name, value) {
    this.attributes.set(name.toLowerCase(), String(value));
    this.commit();
  }

  removeAttribute(name) {
    this.attributes.delete(name.toLowerCase());
    this.commit();
  }

  commit() {
    if (!this.document || !this.markup) return;
    const replacement = this.outerHTML;
    const index = this.document.html.indexOf(this.markup);
    if (index >= 0) this.document.html = `${this.document.html.slice(0, index)}${replacement}${this.document.html.slice(index + this.markup.length)}`;
    this.markup = replacement;
  }

  remove() {
    if (!this.document || !this.markup) return;
    const index = this.document.html.indexOf(this.markup);
    if (index >= 0) this.document.html = `${this.document.html.slice(0, index)}${this.document.html.slice(index + this.markup.length)}`;
    this.document.elements = this.document.elements.filter((element) => element !== this);
    this.markup = "";
  }

  replaceWith(replacement) {
    const index = this.document.html.indexOf(this.markup);
    if (index >= 0) this.document.html = `${this.document.html.slice(0, index)}${replacement.outerHTML}${this.document.html.slice(index + this.markup.length)}`;
    this.document.elements = this.document.elements.filter((element) => element !== this);
    replacement.document = this.document;
    replacement.markup = replacement.outerHTML;
    this.document.elements.push(replacement);
    this.markup = "";
  }

  appendChild(child) {
    const closingTag = `</${this.tagName.toLowerCase()}>`;
    const index = this.document.html.toLowerCase().lastIndexOf(closingTag);
    if (index >= 0) this.document.html = `${this.document.html.slice(0, index)}${child.outerHTML}${this.document.html.slice(index)}`;
    child.document = this.document;
    child.markup = child.outerHTML;
    this.document.elements.push(child);
    return child;
  }
}

class FakeDocument {
  constructor(source) {
    this.html = source.replace(/^\s*<!doctype[^>]*>/i, "");
    this.elements = [];
    const voidTags = new Set(["area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "param", "source", "track", "wbr"]);
    const tagPattern = /<([a-z][a-z0-9:-]*)(\s[^<>]*?)?(\/?)>/gi;
    let match;
    while ((match = tagPattern.exec(this.html))) {
      const tagName = match[1].toLowerCase();
      const openingTag = match[0];
      const openEnd = tagPattern.lastIndex;
      const isVoid = voidTags.has(tagName) || match[3] === "/";
      let content = "";
      let markup = openingTag;
      if (!isVoid && (tagName === "script" || tagName === "style")) {
        const closePattern = new RegExp(`</${tagName}\\s*>`, "ig");
        closePattern.lastIndex = openEnd;
        const close = closePattern.exec(this.html);
        if (close) {
          content = this.html.slice(openEnd, close.index);
          markup = this.html.slice(match.index, close.index + close[0].length);
          tagPattern.lastIndex = close.index + close[0].length;
        }
      }
      this.elements.push(new FakeElement(this, tagName, parseAttributes(match[2] ?? ""), content, markup, isVoid));
    }
    this.documentElement = { get outerHTML() { return this.owner.html; }, owner: this };
  }

  get head() { return this.elements.find((element) => element.tagName === "HEAD") ?? null; }
  get body() { return this.elements.find((element) => element.tagName === "BODY") ?? null; }
  createElement(tagName) { return new FakeElement(null, tagName, new Map(), "", "", false); }

  querySelectorAll(selector) {
    if (selector === "base" || selector === "style") {
      const tagName = selector.toUpperCase();
      return this.elements.filter((element) => element.tagName === tagName);
    }
    if (selector === "link[href]") {
      return this.elements.filter((element) => element.tagName === "LINK" && element.hasAttribute("href"));
    }
    if (selector === "script[src]") {
      return this.elements.filter((element) => element.tagName === "SCRIPT" && element.hasAttribute("src"));
    }
    if (selector === "[style]") return this.elements.filter((element) => element.hasAttribute("style"));
    if (selector === "[srcset]") return this.elements.filter((element) => element.hasAttribute("srcset"));
    if (selector === "[src], [href], [poster], [data]") {
      return this.elements.filter((element) => ["src", "href", "poster", "data"].some((name) => element.hasAttribute(name)));
    }
    throw new Error(`The preview test DOM does not support selector: ${selector}`);
  }
}

class FakeDOMParser {
  parseFromString(source) { return new FakeDocument(source); }
}

test("sandbox preview resolves linked scripts, stylesheets, root paths, and CSS/image references", () => {
  const previousDOMParser = globalThis.DOMParser;
  const previousCreateObjectURL = URL.createObjectURL;
  let nextBlobId = 0;
  globalThis.DOMParser = FakeDOMParser;
  URL.createObjectURL = () => `blob:gamez-preview-${++nextBlobId}`;

  try {
    const encode = (value) => new TextEncoder().encode(value);
    const imageBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const files = {
      "index.html": encode(`<!doctype html><html lang="en"><head><link rel="stylesheet" href="/style.css"><style>.inline { background-image: url("/assets/bg.png"); }</style></head><body><main id="game"></main><script src="/scripts/game.js" defer></script><script src="./game.js"></script><img srcset="/assets/sprite.png 1x, assets/sprite@2x.png 2x"><div style="background-image:url('/assets/bg.png')"></div></body></html>`),
      "style.css": encode(".game { background-image: url('/assets/bg.png'); }") ,
      "scripts/game.js": encode("document.querySelector('#game').textContent = 'linked nested script';"),
      "game.js": encode(`window.secondaryGameScript = true; const template = "</script>";`),
      "assets/bg.png": imageBytes,
      "assets/sprite.png": imageBytes,
      "assets/sprite@2x.png": imageBytes,
    };

    const preview = createBuildPreview(files);
    assert.match(preview.html, /<style[^>]*data-gamez-preview-source="style\.css"/);
    assert.match(preview.html, /application\/x-gamez-preview-deferred/);
    assert.match(preview.html, /document\.querySelector\('#game'\)\.textContent = 'linked nested script';/);
    assert.match(preview.html, /window\.secondaryGameScript = true;/);
    assert.ok(preview.html.includes(`"<\\/script>"`), "inline source closes cannot break out of the sandbox document");
    assert.doesNotMatch(preview.html, /href="\/style\.css"/);
    assert.doesNotMatch(preview.html, /src="\/scripts\/game\.js"/);
    assert.match(preview.html, /srcset="blob:gamez-preview-\d+ 1x, blob:gamez-preview-\d+ 2x"/);
    assert.match(preview.html, /background-image: url\("blob:gamez-preview-\d+"\)/);
    assert.ok(preview.objectUrls.length >= Object.keys(files).length);
  } finally {
    globalThis.DOMParser = previousDOMParser;
    URL.createObjectURL = previousCreateObjectURL;
  }
});
