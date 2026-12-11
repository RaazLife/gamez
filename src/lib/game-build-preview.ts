export type BuildFiles = Record<string, Uint8Array>;

type PreviewResult = { html: string; objectUrls: string[] };

const contentTypes: Record<string, string> = {
  css: "text/css;charset=utf-8",
  html: "text/html;charset=utf-8",
  js: "text/javascript;charset=utf-8",
  mjs: "text/javascript;charset=utf-8",
  json: "application/json;charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
  ico: "image/x-icon",
  mp3: "audio/mpeg",
  ogg: "audio/ogg",
  wav: "audio/wav",
  mp4: "video/mp4",
  webm: "video/webm",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  otf: "font/otf",
  wasm: "application/wasm",
};

function contentTypeForPath(path: string) {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return contentTypes[extension] ?? "application/octet-stream";
}

function resolveLocalAsset(value: string, sourcePath: string, files: BuildFiles) {
  const trimmed = value.trim();
  if (!trimmed || /^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(trimmed)) return null;
  const withoutSuffix = trimmed.split(/[?#]/, 1)[0];
  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutSuffix);
  } catch {
    return null;
  }
  if (decoded.includes("\\")) return null;

  const rootRelative = decoded.startsWith("/");
  const segments = rootRelative ? [] : sourcePath.split("/").slice(0, -1);
  for (const segment of decoded.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return null;
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  const path = segments.join("/");
  return path && Object.hasOwn(files, path) ? path : null;
}

function rewriteCss(
  css: string,
  sourcePath: string,
  files: BuildFiles,
  getAssetUrl: (assetPath: string) => string | null,
) {
  const rewriteReference = (value: string) => {
    const assetPath = resolveLocalAsset(value, sourcePath, files);
    return assetPath ? getAssetUrl(assetPath) : null;
  };

  return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote: string, rawPath: string) => {
    const url = rewriteReference(rawPath);
    return url ? `url("${url}")` : match;
  }).replace(/@import\s+(?:url\(\s*)?(["'])(.*?)\1\s*\)?/gi, (match, _quote: string, rawPath: string) => {
    const url = rewriteReference(rawPath);
    return url ? `@import url("${url}")` : match;
  });
}

function protectRawText(text: string, tagName: "script" | "style") {
  const closingTag = tagName === "script" ? /<\/script/gi : /<\/style/gi;
  return text.replace(closingTag, (match) => `<\\/${match.slice(2)}`);
}

function appendDeferredScriptLoader(document: Document) {
  const loader = document.createElement("script");
  loader.textContent = `(() => {
  const sources = document.querySelectorAll('script[type="application/x-gamez-preview-deferred"][data-gamez-preview-source]');
  for (const source of sources) {
    const run = () => {
      if (source.hasAttribute("data-gamez-preview-nomodule") && "noModule" in document.createElement("script")) {
        source.remove();
        return;
      }
      const script = document.createElement("script");
      const originalType = source.getAttribute("data-gamez-preview-type");
      if (originalType) script.setAttribute("type", originalType);
      const sourcePath = source.getAttribute("data-gamez-preview-source");
      if (sourcePath) script.setAttribute("data-gamez-preview-source", sourcePath);
      script.textContent = source.textContent || "";
      source.replaceWith(script);
    };
    if (source.getAttribute("data-gamez-preview-mode") === "async") window.setTimeout(run, 0);
    else run();
  }
})();`;
  (document.body ?? document.documentElement).appendChild(loader);
}

function inlineLinkedScripts(document: Document, files: BuildFiles, urls: Map<string, string>, decoder: TextDecoder) {
  let hasDeferredScripts = false;
  for (const element of Array.from(document.querySelectorAll("script[src]"))) {
    const script = element as HTMLScriptElement;
    const sourcePath = resolveLocalAsset(script.getAttribute("src") ?? "", "index.html", files);
    if (!sourcePath) continue;
    const bytes = files[sourcePath];
    if (bytes.byteLength > 2 * 1024 * 1024) {
      const url = urls.get(sourcePath);
      if (url) script.setAttribute("src", url);
      continue;
    }

    const source = protectRawText(decoder.decode(bytes), "script");
    const originalType = script.getAttribute("type") ?? "";
    const isModule = originalType.trim().toLowerCase() === "module";
    script.removeAttribute("src");
    script.setAttribute("data-gamez-preview-source", sourcePath);

    if (isModule) {
      script.textContent = source;
      continue;
    }

    const isAsync = script.hasAttribute("async");
    const isDeferred = script.hasAttribute("defer");
    if (isAsync || isDeferred) {
      script.setAttribute("type", "application/x-gamez-preview-deferred");
      script.setAttribute("data-gamez-preview-mode", isAsync ? "async" : "defer");
      if (originalType) script.setAttribute("data-gamez-preview-type", originalType);
      if (script.hasAttribute("nomodule")) script.setAttribute("data-gamez-preview-nomodule", "true");
      script.removeAttribute("async");
      script.removeAttribute("defer");
      script.removeAttribute("nomodule");
      script.textContent = source;
      hasDeferredScripts = true;
    } else {
      script.textContent = source;
    }
  }

  if (hasDeferredScripts) appendDeferredScriptLoader(document);
}

function inlineLinkedStylesheets(
  document: Document,
  files: BuildFiles,
  urls: Map<string, string>,
  cssContents: Map<string, string>,
  decoder: TextDecoder,
) {
  for (const element of Array.from(document.querySelectorAll("link[href]"))) {
    const link = element as HTMLLinkElement;
    const relTokens = (link.getAttribute("rel") ?? "").toLowerCase().split(/\s+/);
    if (!relTokens.includes("stylesheet") || relTokens.includes("alternate")) continue;
    const sourcePath = resolveLocalAsset(link.getAttribute("href") ?? "", "index.html", files);
    if (!sourcePath) continue;
    const bytes = files[sourcePath];
    if (bytes.byteLength > 2 * 1024 * 1024) {
      const url = urls.get(sourcePath);
      if (url) link.setAttribute("href", url);
      continue;
    }

    const style = document.createElement("style");
    for (const attribute of ["media", "title", "nonce"]) {
      const value = link.getAttribute(attribute);
      if (value !== null) style.setAttribute(attribute, value);
    }
    if (link.hasAttribute("disabled")) style.setAttribute("disabled", "");
    style.setAttribute("data-gamez-preview-source", sourcePath);
    style.textContent = protectRawText(cssContents.get(sourcePath) ?? decoder.decode(bytes), "style");
    link.replaceWith(style);
  }
}

export function createBuildPreview(files: BuildFiles): PreviewResult {
  if (!Object.hasOwn(files, "index.html")) throw new Error("Choose a build folder or ZIP with index.html at its root.");
  const objectUrls: string[] = [];
  const urls = new Map<string, string>();
  const cssContents = new Map<string, string>();
  const cssStates = new Map<string, "building" | "ready">();
  const decoder = new TextDecoder();

  try {
    for (const [path, bytes] of Object.entries(files)) {
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const url = URL.createObjectURL(new Blob([buffer], { type: contentTypeForPath(path) }));
      urls.set(path, url);
      objectUrls.push(url);
    }

    const cssPaths = new Set(Object.keys(files).filter((path) => path.toLowerCase().endsWith(".css")));
    const createCssUrl = (path: string): string | null => {
      if (cssStates.get(path) === "ready") return urls.get(path) ?? null;
      if (cssStates.get(path) === "building") return urls.get(path) ?? null;
      cssStates.set(path, "building");

      const css = decoder.decode(files[path]);
      const rewritten = rewriteCss(css, path, files, (assetPath) => {
        return cssPaths.has(assetPath) ? createCssUrl(assetPath) : urls.get(assetPath) ?? null;
      });
      cssContents.set(path, rewritten);
      const url = URL.createObjectURL(new Blob([rewritten], { type: contentTypeForPath(path) }));
      urls.set(path, url);
      objectUrls.push(url);
      cssStates.set(path, "ready");
      return url;
    };
    for (const path of cssPaths) createCssUrl(path);

    const html = decoder.decode(files["index.html"]);
    const document = new DOMParser().parseFromString(html, "text/html");
    document.querySelectorAll("base").forEach((base) => base.remove());

    for (const style of Array.from(document.querySelectorAll("style"))) {
      style.textContent = protectRawText(
        rewriteCss(style.textContent ?? "", "index.html", files, (path) => urls.get(path) ?? null),
        "style",
      );
    }
    for (const element of Array.from(document.querySelectorAll("[style]"))) {
      const style = element.getAttribute("style");
      if (style !== null) {
        element.setAttribute("style", rewriteCss(style, "index.html", files, (path) => urls.get(path) ?? null));
      }
    }

    inlineLinkedStylesheets(document, files, urls, cssContents, decoder);
    inlineLinkedScripts(document, files, urls, decoder);

    document.querySelectorAll("[src], [href], [poster], [data]").forEach((element) => {
      const attribute = ["src", "href", "poster", "data"].find((name) => element.hasAttribute(name) && element.getAttribute(name));
      if (!attribute) return;
      const value = element.getAttribute(attribute) ?? "";
      const assetPath = resolveLocalAsset(value, "index.html", files);
      if (assetPath && urls.has(assetPath)) element.setAttribute(attribute, urls.get(assetPath) as string);
    });
    document.querySelectorAll("[srcset]").forEach((element) => {
      const srcset = element.getAttribute("srcset");
      if (!srcset || /\bdata:/i.test(srcset)) return;
      const rewritten = srcset.split(",").map((candidate) => {
        const [url, ...descriptors] = candidate.trim().split(/\s+/);
        const assetPath = resolveLocalAsset(url ?? "", "index.html", files);
        const localUrl = assetPath ? urls.get(assetPath) : null;
        return [localUrl ?? url, ...descriptors].filter(Boolean).join(" ");
      }).join(", ");
      element.setAttribute("srcset", rewritten);
    });

    return { html: `<!doctype html>${document.documentElement.outerHTML}`, objectUrls };
  } catch (error) {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    throw error;
  }
}
