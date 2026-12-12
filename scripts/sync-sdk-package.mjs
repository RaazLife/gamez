import { copyFileSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const canonicalPath = resolve(repositoryRoot, "public/sdk/v1.js");
const packagePath = resolve(repositoryRoot, "packages/playthox-sdk/v1.js");

copyFileSync(canonicalPath, packagePath);

const canonical = readFileSync(canonicalPath, "utf8");
const packaged = readFileSync(packagePath, "utf8");
if (canonical !== packaged) throw new Error("The PlayThox SDK package copy is out of sync.");
console.log("Synced packages/playthox-sdk/v1.js from public/sdk/v1.js");
