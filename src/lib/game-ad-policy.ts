import "server-only";

import { extractGameBuild, type ExtractedGameFile } from "@/lib/game-build-archive";
import type { BuildFiles } from "@/lib/game-build-preview";
import {
  findThirdPartyAdCode,
  removeRecognizedExternalAdScripts,
  zipGameBuildFiles,
  type GameBuildCheck,
  type RemovedAdScript,
} from "@/lib/game-builder";

export type ScannedGameArchive = {
  files: ExtractedGameFile[];
  archiveBytes: Uint8Array;
  removedScripts: RemovedAdScript[];
  findings: GameBuildCheck[];
};

/**
 * Validate an uploaded HTML5 ZIP, remove only standalone script tags that load
 * from a recognized ad-provider host, then scan the remaining source. The exact
 * first-party PlayThox SDK v1 URL is allowlisted and preserved. Inline, bundled,
 * obfuscated, or otherwise ambiguous integrations are never rewritten.
 */
export async function scanAndSanitizeGameArchive(archiveBytes: Uint8Array): Promise<ScannedGameArchive> {
  const extracted = extractGameBuild(archiveBytes);
  const buildFiles: BuildFiles = Object.fromEntries(
    extracted.map((file) => [file.path, new Uint8Array(file.data)]),
  );
  const { files: sanitizedBuild, removed: removedScripts } = removeRecognizedExternalAdScripts(buildFiles);
  const findings = findThirdPartyAdCode(sanitizedBuild);
  const sanitizedArchive = removedScripts.length > 0
    ? await zipGameBuildFiles(sanitizedBuild)
    : archiveBytes;

  return {
    files: extracted.map((file) => ({
      ...file,
      data: Buffer.from(sanitizedBuild[file.path]),
    })),
    archiveBytes: sanitizedArchive,
    removedScripts,
    findings,
  };
}
