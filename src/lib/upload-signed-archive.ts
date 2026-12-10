import { createClient } from "@supabase/supabase-js";

type UploadSignedArchiveOptions = {
  supabaseUrl: string;
  supabaseAnonKey: string;
  bucket: string;
  path: string;
  token: string;
  archive: File;
  timeoutMs?: number;
};

export async function uploadSignedArchiveWithTimeout({
  supabaseUrl,
  supabaseAnonKey,
  bucket,
  path,
  token,
  archive,
  timeoutMs = 120_000,
}: UploadSignedArchiveOptions): Promise<void> {
  const timeoutController = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    timeoutController.abort();
  }, timeoutMs);

  const timeoutFetch: typeof fetch = async (input, init = {}) => {
    const requestController = new AbortController();
    const callerSignal = init.signal ?? null;
    const abortForTimeout = () => requestController.abort(timeoutController.signal.reason);
    const abortForCaller = () => requestController.abort(callerSignal?.reason);

    if (timeoutController.signal.aborted) abortForTimeout();
    else timeoutController.signal.addEventListener("abort", abortForTimeout, { once: true });
    if (callerSignal?.aborted) abortForCaller();
    else callerSignal?.addEventListener("abort", abortForCaller, { once: true });

    try {
      return await fetch(input, { ...init, signal: requestController.signal });
    } finally {
      timeoutController.signal.removeEventListener("abort", abortForTimeout);
      callerSignal?.removeEventListener("abort", abortForCaller);
    }
  };

  try {
    const storageClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { autoRefreshToken: false, persistSession: false, detectSessionInUrl: false },
      global: { fetch: timeoutFetch },
    });
    const { error } = await storageClient.storage
      .from(bucket)
      .uploadToSignedUrl(path, token, archive, { contentType: "application/zip", upsert: false });

    if (timedOut) throw new Error("The private ZIP upload took too long. Check your connection and retry.");
    if (error) throw new Error("The private ZIP upload did not finish. Check the file and your connection, then retry.");
  } catch (error) {
    if (timedOut) throw new Error("The private ZIP upload took too long. Check your connection and retry.");
    if (error instanceof Error && error.message.startsWith("The private ZIP upload")) throw error;
    throw new Error("The private ZIP upload could not be completed. Check your connection and retry.");
  } finally {
    clearTimeout(timeoutId);
  }
}
