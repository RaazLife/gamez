import "server-only";

import type { SupabaseClient } from "@supabase/supabase-js";
import type { ExtractedGameFile } from "@/lib/game-build-archive";
import { getSubmissionBucket } from "@/lib/supabase-admin";

const uploadConcurrency = 4;

export async function isPublicGameBuildBucket(database: SupabaseClient, bucket: string) {
  if (bucket === getSubmissionBucket()) return false;
  try {
    const { data, error } = await database.storage.getBucket(bucket);
    return !error && data.public;
  } catch {
    return false;
  }
}

export async function removeStaticGameObjects(database: SupabaseClient, bucket: string, paths: string[]) {
  if (paths.length === 0) return;
  try {
    const { error } = await database.storage.from(bucket).remove(paths);
    if (error) console.error("Could not clean up an unpublished static game build.", error.message);
  } catch {
    console.error("Could not clean up an unpublished static game build after a storage request failed.");
  }
}

export async function uploadStaticGameBuild(
  database: SupabaseClient,
  bucket: string,
  releasePrefix: string,
  files: ExtractedGameFile[],
) {
  const objectPaths = new Array<string>(files.length);
  let nextIndex = 0;
  let uploadFailed = false;

  async function worker() {
    while (!uploadFailed) {
      const index = nextIndex++;
      if (index >= files.length) return;
      const file = files[index];
      const objectPath = `${releasePrefix}/${file.path}`;
      objectPaths[index] = objectPath;
      try {
        const { error } = await database.storage.from(bucket).upload(objectPath, file.data, {
          cacheControl: "31536000",
          contentType: file.contentType,
          upsert: false,
        });
        if (error) {
          uploadFailed = true;
          return;
        }
      } catch {
        uploadFailed = true;
        return;
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(uploadConcurrency, files.length) }, () => worker()));
  if (uploadFailed) {
    await removeStaticGameObjects(database, bucket, objectPaths.filter(Boolean));
    throw new Error("The validated game files could not be deployed to static hosting.");
  }

  try {
    const launchUrl = database.storage.from(bucket).getPublicUrl(`${releasePrefix}/index.html`).data.publicUrl;
    return { bucket, objectPaths, launchUrl };
  } catch {
    await removeStaticGameObjects(database, bucket, objectPaths.filter(Boolean));
    throw new Error("The validated build URL could not be created.");
  }
}
