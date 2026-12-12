import { unzip, zip } from "fflate";
import type { BuildFiles } from "@/lib/game-build-preview";

export const MAX_BUILDER_ZIP_BYTES = 50 * 1024 * 1024;
export const MAX_BUILDER_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_BUILDER_TOTAL_BYTES = 120 * 1024 * 1024;
export const MAX_BUILDER_FILES = 300;
export const MAX_EDITABLE_TEXT_BYTES = 2 * 1024 * 1024;

const editableExtensions = new Set(["html", "htm", "css", "js", "mjs", "json", "txt", "md", "xml", "svg", "webmanifest"]);
const adScanExtensions = new Set(["html", "htm", "css", "js", "mjs", "json", "xml", "svg", "webmanifest"]);
const rawTextHtmlElements = new Set(["style", "textarea", "title", "xmp", "iframe", "noembed", "noframes", "noscript"]);
const thirdPartyAdSignatures: { id: string; provider: string; pattern: RegExp }[] = [
  {
    id: "google-ads",
    provider: "Google AdSense / Google Ad Manager",
    pattern: /(?:adsbygoogle|ca-pub-\d{6,}|googletag\.(?:pubads|defineSlot|display)|googlesyndication\.com|doubleclick\.net|googleadservices\.com|adservice\.google\.com|googletagservices\.com|imasdk\.googleapis\.com)/i,
  },
  { id: "amazon-ads", provider: "Amazon Publisher Services", pattern: /(?:amazon-adsystem\.com|amazonpublisherservices|aax\.amazon)/i },
  { id: "meta-audience-network", provider: "Meta Audience Network", pattern: /(?:facebook\.com\/audiencenetwork|audiencenetwork|audience_network|fb[a-z]*adnw)/i },
  { id: "startio", provider: "Start.io / StartApp", pattern: /(?:start\.io|startapp(?:\.com|sdk)?|com\.startapp)/i },
  { id: "unity-ads", provider: "Unity Ads", pattern: /(?:unityads|unity3d\.com\/ads|unity\.com\/ads)/i },
  { id: "ironsource", provider: "ironSource / LevelPlay", pattern: /(?:ironsource|levelplay|supersonicads)/i },
  { id: "applovin", provider: "AppLovin / MoPub", pattern: /(?:applovin|applvn\.com|mopub)/i },
  { id: "chartboost", provider: "Chartboost", pattern: /chartboost/i },
  { id: "adcolony", provider: "AdColony", pattern: /adcolony/i },
  { id: "vungle", provider: "Vungle / Liftoff Monetize", pattern: /(?:vungle|liftoff\.io\/monetize)/i },
  { id: "inmobi", provider: "InMobi", pattern: /inmobi/i },
  { id: "mintegral", provider: "Mintegral", pattern: /mintegral/i },
  { id: "adsterra", provider: "Adsterra / PropellerAds / PopAds", pattern: /(?:adsterra|propellerads|popads|onclicka)/i },
  { id: "outbrain-taboola", provider: "Outbrain / Taboola", pattern: /(?:outbrain|taboola)/i },
  { id: "other-ad-sdk", provider: "a recognized third-party ad SDK", pattern: /(?:admob\.com|adform\.net|adnxs\.com|smartadserver\.com|revcontent\.com|exoclick\.com|clickadu\.com|playwire\.com)/i },
];

const adScriptHosts: Array<{ provider: string; hosts: string[] }> = [
  { provider: "Google AdSense / Google Ad Manager", hosts: ["googlesyndication.com", "doubleclick.net", "googleadservices.com", "adservice.google.com", "googletagservices.com", "imasdk.googleapis.com", "admob.com"] },
  { provider: "Amazon Publisher Services", hosts: ["amazon-adsystem.com", "amazonpublisherservices.com"] },
  { provider: "Start.io / StartApp", hosts: ["start.io", "startapp.com"] },
  { provider: "Unity Ads", hosts: ["unityads.unity3d.com"] },
  { provider: "ironSource / LevelPlay", hosts: ["ironsrc.com", "supersonicads.com", "levelplay.com"] },
  { provider: "AppLovin / MoPub", hosts: ["applovin.com", "applvn.com", "mopub.com"] },
  { provider: "Chartboost", hosts: ["chartboost.com"] },
  { provider: "AdColony", hosts: ["adcolony.com"] },
  { provider: "Vungle / Liftoff Monetize", hosts: ["vungle.com", "liftoff.io"] },
  { provider: "InMobi", hosts: ["inmobi.com"] },
  { provider: "Mintegral", hosts: ["mintegral.com"] },
  { provider: "Adsterra / PropellerAds / PopAds", hosts: ["adsterra.com", "propellerads.com", "popads.net", "onclicka.com"] },
  { provider: "Outbrain / Taboola", hosts: ["outbrain.com", "taboola.com"] },
  { provider: "a recognized third-party ad SDK", hosts: ["adform.net", "adnxs.com", "smartadserver.com", "revcontent.com", "exoclick.com", "clickadu.com", "playwire.com"] },
];
const PLAYTHOX_SDK_V1_URL = "https://gamez-psi.vercel.app/sdk/v1.js";
const forbiddenExtensions = /\.(?:exe|com|dll|so|dylib|bat|cmd|ps1|sh|bash|php\d*|cgi|py|rb|pl|jar|war|ear|class|msi|msix|appx|apk|ipa|app|dmg|pkg|scr|sys|pif|hta|vbs|vbe|deb|rpm|zip|zipx|7z|rar|tar|tgz|tbz2|txz|gz|bz2|xz|zst|lzma|lz4|cab|iso)$/i;

export type BuildEditorFile = { bytes: Uint8Array; text: string | null };
export type BuildEditorFiles = Record<string, BuildEditorFile>;

export function isSafeGameBuildPath(path: string) {
  return path.length > 0 && path.length <= 1_024 &&
    !path.startsWith("/") && !path.includes("\\") && !/[\u0000-\u001f\u007f%?#:]/.test(path) &&
    /^[A-Za-z0-9._ /()+,!$&;=@~'-]+$/.test(path) &&
    path.split("/").every((segment) => segment && segment !== "." && segment !== ".." && !segment.startsWith(".")) &&
    !forbiddenExtensions.test(path);
}

export function isEditableGameText(path: string, bytes: Uint8Array) {
  const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  return editableExtensions.has(extension) && bytes.byteLength <= MAX_EDITABLE_TEXT_BYTES;
}

export type GameBuildCheckSeverity = "error" | "warning" | "info";
export type GameBuildCheck = { id: string; severity: GameBuildCheckSeverity; message: string; path?: string };
export type UploadedGameImage = { name: string; bytes: Uint8Array };

export function findThirdPartyAdCode(files: BuildFiles): GameBuildCheck[] {
  const findings: GameBuildCheck[] = [];
  const decoder = new TextDecoder();

  for (const [path, bytes] of Object.entries(files)) {
    const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    if (!adScanExtensions.has(extension) || bytes.byteLength === 0) continue;
    const source = decoder.decode(bytes);
    // Exempt only the exact SDK reference while still scanning the rest of the file.
    const sourceForAdScan = source.replaceAll(PLAYTHOX_SDK_V1_URL, " ");
    for (const signature of thirdPartyAdSignatures) {
      if (!signature.pattern.test(sourceForAdScan)) continue;
      findings.push({
        id: `external-ad:${path}:${signature.id}`,
        severity: "error",
        message: `Potential third-party ad integration detected (${signature.provider}). Remove any remaining provider code before submission.`,
        path,
      });
    }
  }

  return findings;
}

export type RemovedAdScript = { path: string; provider: string };

export function isAllowlistedPlayThoxSdkUrl(source: string) {
  try {
    return new URL(source.trim()).href === PLAYTHOX_SDK_V1_URL;
  } catch {
    return false;
  }
}

function getRecognizedAdScriptProvider(source: string) {
  // This exact, first-party SDK powers developer checkpoint saves, multiplayer,
  // and cooperative PlayThox house promotions. Never sanitize it as ad code.
  if (isAllowlistedPlayThoxSdkUrl(source)) return null;

  let url: URL;
  try {
    url = new URL(source.trim(), "https://ad-script-placeholder.invalid");
  } catch {
    return null;
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null;
  const host = url.hostname.toLowerCase();
  if (host === "ad-script-placeholder.invalid") return null;

  for (const provider of adScriptHosts) {
    if (provider.hosts.some((domain) => host === domain || host.endsWith(`.${domain}`))) return provider.provider;
  }
  if ((host === "connect.facebook.net" || host === "facebook.com" || host.endsWith(".facebook.com")) && /(?:audiencenetwork|audience_network|fb[a-z]*adnw)/i.test(url.pathname)) {
    return "Meta Audience Network";
  }
  if ((host === "unity3d.com" || host.endsWith(".unity3d.com") || host === "unity.com" || host.endsWith(".unity.com")) && /(?:^|\/)ads?(?:\/|$)/i.test(url.pathname)) {
    return "Unity Ads";
  }
  if (host === "liftoff.io" || host.endsWith(".liftoff.io")) {
    if (/(?:^|\/)monetize(?:\/|$)/i.test(url.pathname)) return "Vungle / Liftoff Monetize";
  }
  if (host === "adsterra.com" || host.endsWith(".adsterra.com")) return "Adsterra / PropellerAds / PopAds";
  return null;
}

function getHtmlAttributeValue(tag: string, attributeName: string) {
  const tagName = tag.match(/^<[A-Za-z][A-Za-z0-9:-]*/)?.[0];
  if (!tagName) return null;

  let cursor = tagName.length;
  while (cursor < tag.length) {
    while (/\s/.test(tag[cursor] ?? "")) cursor += 1;
    if (tag[cursor] === ">" || tag[cursor] === "/") break;

    const nameStart = cursor;
    while (cursor < tag.length && !/[\s=/>]/.test(tag[cursor])) cursor += 1;
    if (cursor === nameStart) {
      cursor += 1;
      continue;
    }
    const name = tag.slice(nameStart, cursor).toLowerCase();
    while (/\s/.test(tag[cursor] ?? "")) cursor += 1;

    if (tag[cursor] !== "=") {
      if (name === attributeName.toLowerCase()) return "";
      continue;
    }
    cursor += 1;
    while (/\s/.test(tag[cursor] ?? "")) cursor += 1;

    const quote = tag[cursor];
    let value = "";
    if (quote === "\"" || quote === "'") {
      cursor += 1;
      const valueStart = cursor;
      while (cursor < tag.length && tag[cursor] !== quote) cursor += 1;
      if (tag[cursor] !== quote) return null;
      value = tag.slice(valueStart, cursor);
      cursor += 1;
    } else {
      const valueStart = cursor;
      while (cursor < tag.length && !/[\s>]/.test(tag[cursor])) cursor += 1;
      value = tag.slice(valueStart, cursor);
    }
    if (name === attributeName.toLowerCase()) return value;
  }
  return null;
}

function removeRecognizedAdScriptTags(source: string, path: string) {
  const tagPattern = /<!--[\s\S]*?(?:--!?>|$)|<\/?[A-Za-z][A-Za-z0-9:-]*\b(?:[^>"']|"[^"]*"|'[^']*')*>/gi;
  let cursor = 0;
  let removedAny = false;
  let templateDepth = 0;
  const removed: RemovedAdScript[] = [];
  const output: string[] = [];
  let match: RegExpExecArray | null;

  while ((match = tagPattern.exec(source)) !== null) {
    const openingTag = match[0];
    if (openingTag.startsWith("<!--")) continue;

    const tagMatch = openingTag.match(/^<(\/)?([A-Za-z][A-Za-z0-9:-]*)\b/);
    if (!tagMatch) continue;
    const isClosingTag = Boolean(tagMatch[1]);
    const tagName = tagMatch[2].toLowerCase();
    if (isClosingTag) {
      if (tagName === "template" && templateDepth > 0) templateDepth -= 1;
      continue;
    }
    if (tagName === "template") {
      templateDepth += 1;
      continue;
    }
    if (tagName === "plaintext") break;
    if (rawTextHtmlElements.has(tagName) || (tagName === "script" && templateDepth > 0)) {
      const rawTextClosePattern = new RegExp(`<\\/${tagName}\\s*>`, "gi");
      rawTextClosePattern.lastIndex = tagPattern.lastIndex;
      const rawTextClose = rawTextClosePattern.exec(source);
      if (!rawTextClose) break;
      tagPattern.lastIndex = rawTextClosePattern.lastIndex;
      continue;
    }
    if (templateDepth > 0 || tagName !== "script") continue;

    const scriptSource = getHtmlAttributeValue(openingTag, "src") ?? "";
    const closePattern = /<\/script\s*>/gi;
    closePattern.lastIndex = tagPattern.lastIndex;
    const closeMatch = closePattern.exec(source);
    if (!closeMatch) continue;

    const provider = scriptSource ? getRecognizedAdScriptProvider(scriptSource) : null;
    const scriptContent = source.slice(tagPattern.lastIndex, closeMatch.index);
    const isStandaloneExternalScript = Boolean(provider) && scriptContent.trim().length === 0;
    const scriptEnd = closePattern.lastIndex;
    if (provider && isStandaloneExternalScript) {
      output.push(source.slice(cursor, match.index));
      cursor = scriptEnd;
      removed.push({ path, provider });
      removedAny = true;
    }
    tagPattern.lastIndex = scriptEnd;
  }

  if (!removedAny) return { text: source, removed };
  output.push(source.slice(cursor));
  return { text: output.join(""), removed };
}

export function removeRecognizedExternalAdScripts(files: BuildFiles) {
  const nextFiles: BuildFiles = { ...files };
  const removed: RemovedAdScript[] = [];
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const encoder = new TextEncoder();

  for (const [path, bytes] of Object.entries(files)) {
    const extension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
    if ((extension !== "html" && extension !== "htm") || bytes.byteLength === 0) continue;
    let source: string;
    try {
      source = decoder.decode(bytes);
    } catch {
      continue;
    }
    const sanitized = removeRecognizedAdScriptTags(source, path);
    if (sanitized.removed.length === 0) continue;
    nextFiles[path] = encoder.encode(sanitized.text);
    removed.push(...sanitized.removed);
  }

  return { files: nextFiles, removed };
}

export function rasterGameImageExtension(bytes: Uint8Array): "jpg" | "png" | "webp" | null {
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.byteLength >= pngSignature.length && pngSignature.every((byte, index) => bytes[index] === byte)) return "png";
  if (bytes.byteLength >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "jpg";
  if (
    bytes.byteLength >= 12 &&
    String.fromCharCode(...bytes.subarray(0, 4)) === "RIFF" &&
    String.fromCharCode(...bytes.subarray(8, 12)) === "WEBP"
  ) return "webp";
  return null;
}

function safeImageFileStem(fileName: string, fallbackIndex: number) {
  const leaf = fileName.split(String.fromCharCode(92)).join("/").split("/").pop() ?? "";
  const lastDot = leaf.lastIndexOf(".");
  const rawStem = lastDot > 0 ? leaf.slice(0, lastDot) : leaf;
  const stem = rawStem.normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "")
    .slice(0, 80);
  return stem || `image-${fallbackIndex + 1}`;
}

export function addGameImageAssets(files: BuildFiles, folderPath: string, images: UploadedGameImage[]) {
  if (images.length === 0) throw new Error("Choose at least one JPG, PNG, or WebP image.");
  if (Object.keys(files).length + images.length > MAX_BUILDER_FILES) {
    throw new Error(`A build can contain no more than ${MAX_BUILDER_FILES} files.`);
  }
  const folder = folderPath.trim().replace(/^\/+|\/+$/g, "");
  if (!folder || !isSafeGameBuildPath(`${folder}/image.png`)) {
    throw new Error("Enter a safe asset folder path, such as assets or assets/images.");
  }

  const nextFiles: BuildFiles = { ...files };
  const seenPaths = new Set(Object.keys(files).map((path) => path.toLowerCase()));
  const addedPaths: string[] = [];
  let totalBytes = Object.values(files).reduce((total, bytes) => total + bytes.byteLength, 0);

  for (const [index, image] of images.entries()) {
    if (!(image.bytes instanceof Uint8Array) || image.bytes.byteLength < 1) {
      throw new Error(`Could not read ${image.name || `image ${index + 1}`}.`);
    }
    if (image.bytes.byteLength > MAX_BUILDER_FILE_BYTES) {
      throw new Error(`Each image must be no larger than ${Math.floor(MAX_BUILDER_FILE_BYTES / (1024 * 1024))} MiB.`);
    }
    const extension = rasterGameImageExtension(image.bytes);
    if (!extension) throw new Error(`${image.name || `Image ${index + 1}`} is not a supported JPG, PNG, or WebP image.`);

    const stem = safeImageFileStem(image.name, index);
    let suffix = 1;
    let assetPath = `${folder}/${stem}.${extension}`;
    while (seenPaths.has(assetPath.toLowerCase())) {
      suffix += 1;
      assetPath = `${folder}/${stem}-${suffix}.${extension}`;
    }
    if (!isSafeGameBuildPath(assetPath)) throw new Error(`This image name cannot be added safely: ${image.name}`);

    totalBytes += image.bytes.byteLength;
    if (totalBytes > MAX_BUILDER_TOTAL_BYTES) throw new Error("The build would exceed the 120 MiB extracted-size limit.");
    seenPaths.add(assetPath.toLowerCase());
    nextFiles[assetPath] = new Uint8Array(image.bytes);
    addedPaths.push(assetPath);
  }

  return { files: nextFiles, paths: addedPaths };
}

export function renameGameBuildFile(files: BuildFiles, oldPath: string, newPath: string): BuildFiles {
  if (!Object.hasOwn(files, oldPath)) throw new Error("That file is no longer in this build.");
  const path = newPath.trim();
  if (!isSafeGameBuildPath(path)) throw new Error("Enter a safe relative file path without hidden folders or unsupported file types.");
  if (path === oldPath) return files;
  if (Object.keys(files).some((existingPath) => existingPath !== oldPath && existingPath.toLowerCase() === path.toLowerCase())) {
    throw new Error("A file with that name already exists.");
  }

  const bytes = files[oldPath];
  const previousExtension = oldPath.slice(oldPath.lastIndexOf(".") + 1).toLowerCase();
  const nextExtension = path.slice(path.lastIndexOf(".") + 1).toLowerCase();
  if (isEditableGameText(oldPath, bytes)) {
    if (!isEditableGameText(path, bytes)) {
      throw new Error("Rename text files to a supported text extension such as .html, .css, .js, .json, .txt, or .md.");
    }
  } else if (previousExtension !== nextExtension) {
    throw new Error("Keep the file extension when renaming a binary asset so the preview can identify it correctly.");
  }

  const nextFiles: BuildFiles = {};
  for (const [existingPath, existingBytes] of Object.entries(files)) {
    if (existingPath !== oldPath) nextFiles[existingPath] = existingBytes;
  }
  nextFiles[path] = bytes;
  return nextFiles;
}

export function deleteGameBuildFile(files: BuildFiles, path: string): BuildFiles {
  if (!Object.hasOwn(files, path)) throw new Error("That file is no longer in this build.");
  const nextFiles: BuildFiles = {};
  for (const [existingPath, bytes] of Object.entries(files)) {
    if (existingPath !== path) nextFiles[existingPath] = bytes;
  }
  return nextFiles;
}

function resolveBuildCheckReference(value: string, sourcePath: string) {
  const raw = value.trim();
  if (!raw || raw.startsWith("#") || raw.startsWith("//") || /^[a-z][a-z0-9+.-]*:/i.test(raw)) return null;
  const withoutSuffix = raw.split(/[?#]/, 1)[0];
  if (!withoutSuffix) return null;

  let decoded: string;
  try {
    decoded = decodeURIComponent(withoutSuffix);
  } catch {
    return { path: "", rootRelative: false, invalid: true };
  }
  if (decoded.includes(String.fromCharCode(92))) return { path: "", rootRelative: false, invalid: true };

  const rootRelative = decoded.startsWith("/");
  const segments = rootRelative ? [] : sourcePath.split("/").slice(0, -1);
  for (const segment of decoded.split("/")) {
    if (!segment || segment === ".") continue;
    if (segment === "..") {
      if (segments.length === 0) return { path: "", rootRelative, invalid: true };
      segments.pop();
    } else {
      segments.push(segment);
    }
  }
  return { path: segments.join("/"), rootRelative, invalid: false };
}

export function validateGameBuild(files: BuildFiles): GameBuildCheck[] {
  const checks: GameBuildCheck[] = [];
  const seenCheckIds = new Set<string>();
  const addCheck = (check: GameBuildCheck) => {
    if (seenCheckIds.has(check.id)) return;
    seenCheckIds.add(check.id);
    checks.push(check);
  };
  const paths = Object.keys(files);
  if (paths.length === 0) addCheck({ id: "no-files", severity: "error", message: "Add or import the game files before checking this build." });
  if (paths.length > MAX_BUILDER_FILES) {
    addCheck({ id: "file-count", severity: "error", message: `This build has ${paths.length} files; the maximum is ${MAX_BUILDER_FILES}.` });
  }
  for (const adFinding of findThirdPartyAdCode(files)) addCheck(adFinding);

  const seenPaths = new Set<string>();
  let totalBytes = 0;
  for (const path of paths) {
    const bytes = files[path];
    const lowerPath = path.toLowerCase();
    if (!isSafeGameBuildPath(path)) addCheck({ id: `unsafe-path:${path}`, severity: "error", message: "This path is not allowed in a PlayThox build.", path });
    if (seenPaths.has(lowerPath)) addCheck({ id: `duplicate-path:${lowerPath}`, severity: "error", message: "File paths must be unique even on case-insensitive devices.", path });
    seenPaths.add(lowerPath);
    if (bytes.byteLength > MAX_BUILDER_FILE_BYTES) {
      addCheck({ id: `file-size:${path}`, severity: "error", message: `This file is larger than the ${Math.floor(MAX_BUILDER_FILE_BYTES / (1024 * 1024))} MiB per-file limit.`, path });
    }
    totalBytes += bytes.byteLength;
  }
  if (totalBytes > MAX_BUILDER_TOTAL_BYTES) {
    addCheck({ id: "total-size", severity: "error", message: `The extracted build is larger than the ${Math.floor(MAX_BUILDER_TOTAL_BYTES / (1024 * 1024))} MiB total limit.` });
  }

  if (!Object.hasOwn(files, "index.html")) {
    const differentlyCasedIndex = paths.find((path) => path.toLowerCase() === "index.html");
    addCheck({
      id: "root-index-missing",
      severity: "error",
      message: differentlyCasedIndex
        ? `Rename ${differentlyCasedIndex} to the exact root path index.html.`
        : "A non-empty index.html at the build root is required to preview or submit a game.",
      path: differentlyCasedIndex,
    });
  } else if (files["index.html"].byteLength === 0) {
    addCheck({ id: "root-index-empty", severity: "error", message: "The root index.html file must contain HTML.", path: "index.html" });
  }

  const extensionOf = (filePath: string) => filePath.slice(filePath.lastIndexOf(".") + 1).toLowerCase();
  const htmlPaths = paths.filter((path) => ["html", "htm"].includes(extensionOf(path)));
  const cssPaths = paths.filter((path) => extensionOf(path) === "css");
  const decoder = new TextDecoder();
  const reportReference = (sourcePath: string, reference: string, context: "HTML" | "CSS") => {
    const resolved = resolveBuildCheckReference(reference, sourcePath);
    if (!resolved) return;
    if (resolved.invalid) {
      addCheck({ id: `invalid-reference:${sourcePath}:${reference}`, severity: "warning", message: `Could not resolve local ${context} reference ${reference}. Check its path spelling.`, path: sourcePath });
    } else if (!Object.hasOwn(files, resolved.path)) {
      addCheck({ id: `missing-reference:${sourcePath}:${reference}`, severity: "warning", message: `Local ${context} reference ${reference} does not match a file in this build.`, path: sourcePath });
    } else if (resolved.rootRelative) {
      addCheck({ id: `root-relative-reference:${sourcePath}:${reference}`, severity: "warning", message: `This root-relative ${context} reference is resolved from the build root in preview; confirm the production game host uses the same root.`, path: sourcePath });
    }
  };

  for (const path of [...htmlPaths, ...cssPaths]) {
    const bytes = files[path];
    if (bytes.byteLength > MAX_EDITABLE_TEXT_BYTES) {
      addCheck({ id: `skipped-large-text:${path}`, severity: "info", message: "Static link checks were skipped because this text file is larger than the editor's 2 MiB limit.", path });
      continue;
    }
    const source = decoder.decode(bytes);
    if (htmlPaths.includes(path)) {
      const referencePattern = /\b(src|href|poster|data|srcset)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/gi;
      let match: RegExpExecArray | null;
      while ((match = referencePattern.exec(source))) {
        const attribute = match[1].toLowerCase();
        const value = match[2] ?? match[3] ?? match[4] ?? "";
        const references = attribute === "srcset"
          ? /\bdata:/i.test(value) ? [] : value.split(",").map((candidate) => candidate.trim().split(/\s+/, 1)[0]).filter(Boolean)
          : [value];
        for (const reference of references) reportReference(path, reference, "HTML");
      }
      let imageMatch: RegExpExecArray | null;
      const imagePattern = /<img\b([^>]*)>/gi;
      while ((imageMatch = imagePattern.exec(source))) {
        if (!/\balt\s*=/i.test(imageMatch[1])) {
          addCheck({ id: `image-alt:${path}:${imageMatch.index}`, severity: "warning", message: "Add alt text to this image, or use alt=\"\" when it is decorative.", path });
        }
      }
    } else {
      const cssReferencePattern = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^)]*?))\s*\)/gi;
      let match: RegExpExecArray | null;
      while ((match = cssReferencePattern.exec(source))) {
        const reference = match[1] ?? match[2] ?? match[3] ?? "";
        reportReference(path, reference, "CSS");
      }
      const cssImportPattern = /@import\s+(?:url\(\s*)?["']([^"']+)["']\s*\)?/gi;
      while ((match = cssImportPattern.exec(source))) reportReference(path, match[1], "CSS");
    }
  }

  const indexBytes = files["index.html"];
  if (indexBytes?.byteLength && indexBytes.byteLength <= MAX_EDITABLE_TEXT_BYTES) {
    const indexHtml = decoder.decode(indexBytes);
    if (!/<!doctype\s+html/i.test(indexHtml)) addCheck({ id: "doctype", severity: "warning", message: "Add an HTML5 doctype (<!doctype html>) to help browsers use standards mode.", path: "index.html" });
    if (!/<title\b[^>]*>[\s\S]*?<\/title\s*>/i.test(indexHtml)) addCheck({ id: "page-title", severity: "warning", message: "Add a descriptive <title> for the game tab and accessibility.", path: "index.html" });
    if (!/<html\b[^>]*\blang\s*=/i.test(indexHtml)) addCheck({ id: "html-language", severity: "warning", message: "Set a language on the root element, for example <html lang=\"en\">.", path: "index.html" });
    if (!/<meta\b[^>]*\bname\s*=\s*(?:"viewport"|'viewport'|viewport\b)/i.test(indexHtml)) addCheck({ id: "viewport", severity: "warning", message: "Add a viewport meta tag so the game scales correctly on mobile.", path: "index.html" });
  }

  const readmePath = paths.find((path) => path.toLowerCase() === "readme.md");
  if (!readmePath) {
    addCheck({ id: "readme-recommended", severity: "info", message: "README.md is optional but recommended for the objective, controls, build notes, and third-party asset credits." });
  } else if (files[readmePath].byteLength === 0) {
    addCheck({ id: "readme-empty", severity: "warning", message: "README.md is empty; add brief controls and attribution notes if reviewers need context.", path: readmePath });
  }

  const packagePath = paths.find((path) => path.toLowerCase() === "package.json");
  if (!packagePath) {
    addCheck({ id: "package-optional", severity: "info", message: "package.json is not required. PlayThox previews static HTML5 output and does not run npm install or build scripts." });
  } else {
    if (files[packagePath].byteLength > MAX_EDITABLE_TEXT_BYTES) {
      addCheck({ id: "package-too-large", severity: "warning", message: "package.json is too large for a quick JSON validation check.", path: packagePath });
    } else {
      try {
        const parsed = JSON.parse(decoder.decode(files[packagePath])) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("invalid package manifest");
      } catch {
        addCheck({ id: "package-invalid", severity: "warning", message: "package.json is not valid JSON.", path: packagePath });
      }
    }
    addCheck({ id: "package-static-output", severity: "info", message: "PlayThox does not run package scripts; build locally and include the generated index.html and its assets.", path: packagePath });
  }

  addCheck({ id: "static-check-limits", severity: "info", message: "Static checks inspect build paths and common HTML/CSS references; preview the game to test JavaScript and runtime behavior." });
  return checks;
}

export function toBuildEditorFiles(files: BuildFiles): BuildEditorFiles {
  const output: BuildEditorFiles = {};
  for (const [path, bytes] of Object.entries(files)) {
    output[path] = {
      bytes,
      text: isEditableGameText(path, bytes) ? new TextDecoder().decode(bytes) : null,
    };
  }
  return output;
}

export function toBuildFiles(files: BuildEditorFiles): BuildFiles {
  return Object.fromEntries(Object.entries(files).map(([path, file]) => [path, file.bytes]));
}

export function createStarterGameFiles(): BuildFiles {
  return {
    "index.html": new TextEncoder().encode(`<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Little Star Chase</title>
  <link rel="stylesheet" href="styles.css">
</head>
<body>
  <main class="game-shell">
    <p class="eyebrow">A TINY BROWSER GAME</p>
    <h1>Little Star Chase</h1>
    <p class="intro">Catch the stars before the timer runs out.</p>
    <div class="score-row"><span>Score <strong id="score">0</strong></span><span>Time <strong id="time">30</strong>s</span></div>
    <section id="arena" class="arena" aria-label="Game area">
      <button id="target" class="target" type="button" aria-label="Catch the star">✦</button>
    </section>
    <button id="start" class="start-button" type="button">Start game</button>
    <p id="message" class="message" aria-live="polite">Press start, then tap the star.</p>
  </main>
  <script src="game.js" defer></script>
</body>
</html>`),
    "styles.css": new TextEncoder().encode(`:root { color-scheme: light; font-family: ui-rounded, system-ui, sans-serif; background: #eef2e8; color: #27352c; }
* { box-sizing: border-box; }
body { min-height: 100vh; margin: 0; display: grid; place-items: center; padding: 18px; }
.game-shell { width: min(100%, 560px); padding: clamp(18px, 5vw, 32px); background: #fffefa; border: 1px solid #dfe6d6; border-radius: 22px; box-shadow: 0 20px 60px #27352c18; }
.eyebrow { color: #78934e; font-size: 10px; font-weight: 800; letter-spacing: 1.5px; }
h1 { margin: 8px 0; font-size: clamp(30px, 8vw, 48px); letter-spacing: -2px; }
.intro, .message { color: #758071; font-size: 14px; }
.score-row { margin: 22px 0 10px; display: flex; justify-content: space-between; font-size: 13px; }
.score-row strong { margin-left: 5px; color: #526e37; font-size: 19px; }
.arena { position: relative; height: min(48vh, 270px); min-height: 190px; overflow: hidden; background: radial-gradient(circle at 30% 25%, #f7f5d8, #e6edd9); border: 1px solid #dfe6d6; border-radius: 16px; }
.target { position: absolute; top: 45%; left: 45%; width: 52px; height: 52px; display: grid; place-items: center; color: #fffefa; background: #88a94f; border: 0; border-radius: 50%; font-size: 25px; cursor: pointer; box-shadow: 0 6px 14px #526e3730; touch-action: manipulation; }
.target:disabled { opacity: .55; cursor: default; }
.start-button { min-height: 43px; margin-top: 16px; padding: 0 18px; color: #f8f9f3; background: #2d3d31; border: 0; border-radius: 10px; font: inherit; font-weight: 750; cursor: pointer; }
.message { min-height: 20px; margin-bottom: 0; font-size: 12px; }
`),
    "game.js": new TextEncoder().encode(`(() => {
  const arena = document.querySelector("#arena");
  const target = document.querySelector("#target");
  const start = document.querySelector("#start");
  const scoreOutput = document.querySelector("#score");
  const timeOutput = document.querySelector("#time");
  const message = document.querySelector("#message");
  let score = 0;
  let time = 30;
  let timer = null;
  function moveTarget() {
    const maxX = Math.max(0, arena.clientWidth - target.offsetWidth);
    const maxY = Math.max(0, arena.clientHeight - target.offsetHeight);
    target.style.left = Math.round(Math.random() * maxX) + "px";
    target.style.top = Math.round(Math.random() * maxY) + "px";
  }
  function finish() {
    clearInterval(timer);
    timer = null;
    target.disabled = true;
    start.disabled = false;
    start.textContent = "Play again";
    message.textContent = "Time! You caught " + score + " stars. Try another round.";
  }
  start.addEventListener("click", () => {
    clearInterval(timer);
    score = 0;
    time = 30;
    scoreOutput.textContent = String(score);
    timeOutput.textContent = String(time);
    target.disabled = false;
    start.disabled = true;
    message.textContent = "Go catch those stars!";
    moveTarget();
    timer = setInterval(() => {
      time -= 1;
      timeOutput.textContent = String(time);
      if (time <= 0) finish();
    }, 1000);
  });
  target.addEventListener("click", () => {
    if (target.disabled) return;
    score += 1;
    scoreOutput.textContent = String(score);
    moveTarget();
  });
  window.addEventListener("resize", moveTarget);
})();`),
  };
}

export async function importGameZip(file: File): Promise<BuildFiles> {
  if (!file.name.toLowerCase().endsWith(".zip") || file.size < 1 || file.size > MAX_BUILDER_ZIP_BYTES) {
    throw new Error(`Choose a ZIP file no larger than ${Math.floor(MAX_BUILDER_ZIP_BYTES / (1024 * 1024))} MB.`);
  }
  return importGameZipBytes(new Uint8Array(await file.arrayBuffer()));
}

export async function importGameZipBytes(bytes: Uint8Array): Promise<BuildFiles> {
  if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1 || bytes.byteLength > MAX_BUILDER_ZIP_BYTES) {
    throw new Error(`Choose a ZIP file no larger than ${Math.floor(MAX_BUILDER_ZIP_BYTES / (1024 * 1024))} MB.`);
  }

  const seenPaths = new Set<string>();
  let entryCount = 0;
  let unpackedBytes = 0;
  let validationError = "";
  const extracted = await new Promise<BuildFiles>((resolve, reject) => {
    unzip(bytes, {
      filter: (entry) => {
        if (validationError) return false;
        entryCount += 1;
        if (entryCount > MAX_BUILDER_FILES) {
          validationError = `The ZIP may contain at most ${MAX_BUILDER_FILES} files and folders.`;
          return false;
        }
        const directory = entry.name.endsWith("/");
        const path = directory ? entry.name.slice(0, -1) : entry.name;
        if (!isSafeGameBuildPath(path)) {
          validationError = `This ZIP contains an unsupported or unsafe path: ${entry.name}`;
          return false;
        }
        const key = path.toLowerCase();
        if (seenPaths.has(key)) {
          validationError = `This ZIP contains duplicate file names: ${path}`;
          return false;
        }
        seenPaths.add(key);
        if (directory) return false;
        if (entry.compression !== 0 && entry.compression !== 8) {
          validationError = `The ZIP uses an unsupported compression method: ${path}`;
          return false;
        }
        if (!Number.isSafeInteger(entry.originalSize) || entry.originalSize < 0 || entry.originalSize > MAX_BUILDER_FILE_BYTES) {
          validationError = `Each ZIP file must be no larger than ${Math.floor(MAX_BUILDER_FILE_BYTES / (1024 * 1024))} MB: ${path}`;
          return false;
        }
        unpackedBytes += entry.originalSize;
        if (unpackedBytes > MAX_BUILDER_TOTAL_BYTES) {
          validationError = `The extracted game must be no larger than ${Math.floor(MAX_BUILDER_TOTAL_BYTES / (1024 * 1024))} MB.`;
          return false;
        }
        return true;
      },
    }, (error, result) => {
      if (error) reject(new Error("This ZIP could not be opened. Try a standard HTML5 game ZIP."));
      else resolve(result);
    });
  });

  if (validationError) throw new Error(validationError);
  if (!Object.hasOwn(extracted, "index.html") || extracted["index.html"].byteLength === 0) {
    throw new Error("The ZIP must contain a non-empty index.html at its root.");
  }
  return extracted;
}

export async function zipGameBuildFiles(files: BuildFiles): Promise<Uint8Array> {
  const paths = Object.keys(files);
  if (paths.length === 0 || paths.length > MAX_BUILDER_FILES) {
    throw new Error(`The build must contain 1–${MAX_BUILDER_FILES} files.`);
  }
  if (!Object.hasOwn(files, "index.html") || files["index.html"].byteLength === 0) {
    throw new Error("The build must contain a non-empty index.html at its root.");
  }

  let totalBytes = 0;
  const archiveFiles: Record<string, Uint8Array> = {};
  const seenPaths = new Set<string>();
  for (const [path, bytes] of Object.entries(files)) {
    if (!isSafeGameBuildPath(path)) throw new Error(`This build contains an unsupported or unsafe path: ${path}`);
    const key = path.toLowerCase();
    if (seenPaths.has(key)) throw new Error(`This build contains duplicate file names: ${path}`);
    seenPaths.add(key);
    if (bytes.byteLength > MAX_BUILDER_FILE_BYTES) throw new Error(`Each build file must be 32 MB or smaller: ${path}`);
    totalBytes += bytes.byteLength;
    if (totalBytes > MAX_BUILDER_TOTAL_BYTES) throw new Error("The build expands to more than 120 MB.");
    archiveFiles[path] = bytes;
  }

  const result = await new Promise<Uint8Array>((resolve, reject) => {
    zip(archiveFiles, { level: 3 }, (error, data) => error ? reject(error) : resolve(data));
  });
  if (result.byteLength < 1 || result.byteLength > MAX_BUILDER_ZIP_BYTES) {
    throw new Error("The packaged game ZIP must be no larger than 50 MB. Remove large assets and try again.");
  }
  return result;
}
