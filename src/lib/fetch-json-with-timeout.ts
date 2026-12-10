export type TimedJsonFetchOptions = {
  timeoutMs?: number;
  timeoutMessage?: string;
};

export async function fetchBodyWithTimeout<T>(
  input: RequestInfo | URL,
  init: RequestInit = {},
  readBody: (response: Response) => Promise<T>,
  options: TimedJsonFetchOptions = {},
): Promise<{ response: Response; body: T }> {
  const timeoutMs = options.timeoutMs ?? 12_000;
  const timeoutMessage = options.timeoutMessage ?? "The request took too long. Please retry.";
  const controller = new AbortController();
  const externalSignal = init.signal ?? null;
  let timedOut = false;

  const abortFromCaller = () => controller.abort(externalSignal?.reason);
  if (externalSignal?.aborted) {
    abortFromCaller();
  } else {
    externalSignal?.addEventListener("abort", abortFromCaller, { once: true });
  }

  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  try {
    const response = await fetch(input, { ...init, signal: controller.signal });
    const body = await readBody(response);
    return { response, body };
  } catch (error) {
    if (timedOut) throw new Error(timeoutMessage);
    throw error;
  } finally {
    clearTimeout(timeoutId);
    externalSignal?.removeEventListener("abort", abortFromCaller);
  }
}

export async function fetchJsonWithTimeout(
  input: RequestInfo | URL,
  init: RequestInit = {},
  options: TimedJsonFetchOptions = {},
): Promise<{ response: Response; body: unknown }> {
  return fetchBodyWithTimeout(input, init, (response) => response.json().catch(() => null), options);
}
