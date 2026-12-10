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
  if (decoded.includes("\\") || decoded.startsWith("/")) return null;

  const segments = sourcePath.split("/").slice(0, -1);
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
  return Object.hasOwn(files, path) ? path : null;
}

function rewriteCss(css: string, sourcePath: string, files: BuildFiles, urls: Map<string, string>) {
  return css.replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (match, _quote: string, rawPath: string) => {
    const assetPath = resolveLocalAsset(rawPath, sourcePath, files);
    return assetPath && urls.has(assetPath) ? `url("${urls.get(assetPath)}")` : match;
  }).replace(/@import\s+(['"])(.*?)\1/gi, (match, _quote: string, rawPath: string) => {
    const assetPath = resolveLocalAsset(rawPath, sourcePath, files);
    return assetPath && urls.has(assetPath) ? `@import url("${urls.get(assetPath)}")` : match;
  });
}

export function createBuildPreview(files: BuildFiles): PreviewResult {
  if (!Object.hasOwn(files, "index.html")) throw new Error("Choose a build folder or ZIP with index.html at its root.");
  const objectUrls: string[] = [];
  const urls = new Map<string, string>();

  try {
    for (const [path, bytes] of Object.entries(files)) {
      const buffer = new ArrayBuffer(bytes.byteLength);
      new Uint8Array(buffer).set(bytes);
      const url = URL.createObjectURL(new Blob([buffer], { type: contentTypeForPath(path) }));
      urls.set(path, url);
      objectUrls.push(url);
    }

    for (const [path, bytes] of Object.entries(files)) {
      if (!path.toLowerCase().endsWith(".css")) continue;
      const css = new TextDecoder().decode(bytes);
      const rewritten = rewriteCss(css, path, files, urls);
      const url = URL.createObjectURL(new Blob([rewritten], { type: contentTypeForPath(path) }));
      urls.set(path, url);
      objectUrls.push(url);
    }

    const html = new TextDecoder().decode(files["index.html"]);
    const document = new DOMParser().parseFromString(html, "text/html");
    document.querySelectorAll("base").forEach((base) => base.remove());
    document.querySelectorAll("[src], [href], [poster], [data]").forEach((element) => {
      const attribute = ["src", "href", "poster", "data"].find((name) => element.hasAttribute(name) && element.getAttribute(name));
      if (!attribute) return;
      const value = element.getAttribute(attribute) ?? "";
      const assetPath = resolveLocalAsset(value, "index.html", files);
      if (assetPath && urls.has(assetPath)) element.setAttribute(attribute, urls.get(assetPath) as string);
    });

    return { html: `<!doctype html>${document.documentElement.outerHTML}`, objectUrls };
  } catch (error) {
    for (const url of objectUrls) URL.revokeObjectURL(url);
    throw error;
  }
}
