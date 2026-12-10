const localHostSuffixes = [".localhost", ".local", ".internal", ".test"];

export function safeHttpsUrl(value: string, parentOrigin?: string): string | null {
  try {
    const url = new URL(value.trim());
    const hostname = url.hostname.toLowerCase();
    const isIpLiteral = /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.includes(":") || hostname.startsWith("[");

    if (url.protocol !== "https:" || url.username || url.password || isIpLiteral) return null;
    if (url.port && url.port !== "443") return null;
    if (!hostname.includes(".") || localHostSuffixes.some((suffix) => hostname.endsWith(suffix))) return null;
    if (parentOrigin && url.origin === parentOrigin) return null;

    return url.toString();
  } catch {
    return null;
  }
}

export function safeGameLaunchUrl(value: string, parentOrigin?: string): string | null {
  return safeHttpsUrl(value, parentOrigin);
}

export function isGamezOrigin(value: string, knownOrigins: readonly string[]) {
  try {
    const hostname = new URL(value).hostname.toLowerCase();
    return knownOrigins.some((knownOrigin) => {
      const knownHost = new URL(knownOrigin).hostname.toLowerCase();
      return hostname === knownHost || hostname.endsWith(`.${knownHost}`);
    });
  } catch {
    return true;
  }
}
