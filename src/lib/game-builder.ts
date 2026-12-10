import { unzip, zip } from "fflate";
import type { BuildFiles } from "@/lib/game-build-preview";

export const MAX_BUILDER_ZIP_BYTES = 50 * 1024 * 1024;
export const MAX_BUILDER_FILE_BYTES = 32 * 1024 * 1024;
export const MAX_BUILDER_TOTAL_BYTES = 120 * 1024 * 1024;
export const MAX_BUILDER_FILES = 300;
export const MAX_EDITABLE_TEXT_BYTES = 2 * 1024 * 1024;

const editableExtensions = new Set(["html", "htm", "css", "js", "mjs", "json", "txt", "md", "xml", "svg", "webmanifest"]);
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

  const bytes = new Uint8Array(await file.arrayBuffer());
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
