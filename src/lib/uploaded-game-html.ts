export const maximumUploadedGameHtmlBytes = 32 * 1024 * 1024;

export async function readUploadedGameHtml(response: Response, maxBytes = maximumUploadedGameHtmlBytes) {
  const contentLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new Error("The uploaded game entry page is too large to load.");
  }

  const reader = response.body?.getReader();
  if (!reader) throw new Error("The uploaded game entry page could not be read.");

  const decoder = new TextDecoder("utf-8");
  let text = "";
  let bytesRead = 0;

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytesRead += value.byteLength;
      if (bytesRead > maxBytes) {
        await reader.cancel();
        throw new Error("The uploaded game entry page is too large to load.");
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } finally {
    reader.releaseLock();
  }

  if (bytesRead === 0) throw new Error("The uploaded game entry page is empty.");
  return text;
}

export function addUploadedGameBaseHref(html: string, launchUrl: string) {
  const pageUrl = new URL(launchUrl);
  if (pageUrl.protocol !== "https:" || pageUrl.username || pageUrl.password) {
    throw new Error("The uploaded game URL is not safe to use as a base URL.");
  }

  const baseHref = new URL(".", pageUrl).href
    .replaceAll("&", "&amp;")
    .replaceAll("\"", "&quot;")
    .replaceAll("<", "&lt;");
  const baseTag = `<base href="${baseHref}">`;
  const withoutProvidedBase = html.replace(/<base\b[^>]*\/?>/gi, "");
  const headTag = /<head\b[^>]*>/i;

  if (headTag.test(withoutProvidedBase)) {
    return withoutProvidedBase.replace(headTag, (head) => `${head}${baseTag}`);
  }

  const htmlTag = /<html\b[^>]*>/i;
  if (htmlTag.test(withoutProvidedBase)) {
    return withoutProvidedBase.replace(htmlTag, (root) => `${root}<head>${baseTag}</head>`);
  }

  return `<!doctype html><html><head>${baseTag}</head><body>${withoutProvidedBase}</body></html>`;
}
