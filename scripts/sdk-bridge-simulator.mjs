import { createServer } from "node:http";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const starter = resolve(root, "examples/playthox-sdk-v1-starter");
const assets = new Map([
  ["/", [resolve(starter, "simulator.html"), "text/html; charset=utf-8"]],
  ["/simulator.html", [resolve(starter, "simulator.html"), "text/html; charset=utf-8"]],
  ["/simulator.css", [resolve(starter, "simulator.css"), "text/css; charset=utf-8"]],
  ["/simulator.js", [resolve(starter, "simulator.js"), "text/javascript; charset=utf-8"]],
  ["/game", [resolve(starter, "game.html"), "text/html; charset=utf-8"]],
  ["/game.js", [resolve(starter, "game.js"), "text/javascript; charset=utf-8"]],
  ["/styles.css", [resolve(starter, "styles.css"), "text/css; charset=utf-8"]],
  ["/sdk/v1.js", [resolve(root, "public/sdk/v1.js"), "text/javascript; charset=utf-8"]],
]);
const port = Number(process.env.PORT || 4178);
if (!Number.isSafeInteger(port) || port < 1 || port > 65535) throw new Error("PORT must be a valid TCP port.");

const server = createServer((request, response) => {
  const pathname = new URL(request.url || "/", "http://localhost").pathname;
  const asset = assets.get(pathname);
  if (!asset) {
    response.writeHead(404, { "content-type": "text/plain; charset=utf-8", "x-content-type-options": "nosniff" });
    response.end("Not found");
    return;
  }

  const [filePath, contentType] = asset;
  response.writeHead(200, {
    "cache-control": "no-store",
    "content-security-policy": "default-src 'self'; frame-src 'self'; script-src 'self'; style-src 'self'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'",
    "content-type": contentType,
    "referrer-policy": "no-referrer",
    "x-content-type-options": "nosniff",
  });
  response.end(readFileSync(filePath));
});

server.listen(port, "0.0.0.0", () => {
  console.log(`Local PlayThox SDK simulator: listening on port ${port}`);
  console.log("Local saves and aggregates stay in this browser; no PlayThox service is contacted.");
});

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => server.close(() => process.exit(0)));
}
