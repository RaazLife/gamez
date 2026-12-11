import { isIP } from "node:net";

export type AccountRequestDetails = {
  ipAddress: string | null;
  country: string | null;
  region: string | null;
  city: string | null;
  browserName: string | null;
  browserVersion: string | null;
  operatingSystem: string | null;
  deviceType: string | null;
  userAgent: string | null;
};

function safeHeader(headers: Headers, name: string, maximumLength: number) {
  const value = headers.get(name);
  if (!value) return null;
  const clean = value.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, maximumLength) : null;
}

function decodeLocation(value: string | null, maximumLength: number) {
  if (!value) return null;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    // Keep the sanitized raw header when an edge value is not valid URI encoding.
  }
  const clean = decoded.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
  return clean ? clean.slice(0, maximumLength) : null;
}

function normalizeIpCandidate(value: string | null) {
  if (!value) return null;
  let candidate = value.trim().replace(/^"|"$/g, "");
  if (candidate.startsWith("[")) {
    const close = candidate.indexOf("]");
    if (close > 0) candidate = candidate.slice(1, close);
  }
  const ipv4WithPort = candidate.match(/^((?:\d{1,3}\.){3}\d{1,3}):\d{1,5}$/);
  if (ipv4WithPort) candidate = ipv4WithPort[1];
  return isIP(candidate) ? candidate : null;
}

function clientIp(headers: Headers) {
  const trustedSingleValueHeaders = ["cf-connecting-ip", "x-real-ip", "x-vercel-forwarded-for"];
  for (const name of trustedSingleValueHeaders) {
    const candidate = normalizeIpCandidate(headers.get(name));
    if (candidate) return candidate;
  }

  // The edge proxy appends the connecting address to X-Forwarded-For. Prefer
  // the right-most valid value to avoid accepting a client-supplied left prefix.
  const forwardedValues = (headers.get("x-forwarded-for") ?? "").split(",").map((value) => value.trim()).reverse();
  for (const value of forwardedValues) {
    const candidate = normalizeIpCandidate(value);
    if (candidate) return candidate;
  }
  return null;
}

function parseBrowser(userAgent: string | null) {
  if (!userAgent) return { browserName: null, browserVersion: null };
  const browsers: Array<[string, RegExp]> = [
    ["Microsoft Edge", /(?:EdgA?|EdgiOS)\/([\d.]+)/i],
    ["Opera", /(?:OPR|Opera)\/([\d.]+)/i],
    ["Samsung Internet", /SamsungBrowser\/([\d.]+)/i],
    ["Firefox", /(?:Firefox|FxiOS)\/([\d.]+)/i],
    ["Chrome", /(?:Chrome|CriOS)\/([\d.]+)/i],
    ["Safari", /Version\/([\d.]+).*Safari/i],
  ];
  for (const [browserName, pattern] of browsers) {
    const match = userAgent.match(pattern);
    if (match) return { browserName, browserVersion: match[1]?.slice(0, 32) ?? null };
  }
  return { browserName: null, browserVersion: null };
}

function parsePlatform(userAgent: string | null) {
  if (!userAgent) return { operatingSystem: null, deviceType: null };
  let operatingSystem: string | null = null;
  if (/iPhone|iPad|iPod/i.test(userAgent)) operatingSystem = "iOS";
  else if (/Android/i.test(userAgent)) operatingSystem = "Android";
  else if (/Windows NT/i.test(userAgent)) operatingSystem = "Windows";
  else if (/Macintosh|Mac OS X/i.test(userAgent)) operatingSystem = "macOS";
  else if (/CrOS/i.test(userAgent)) operatingSystem = "ChromeOS";
  else if (/Linux/i.test(userAgent)) operatingSystem = "Linux";

  const deviceType = /iPad|Tablet/i.test(userAgent)
    ? "Tablet"
    : /Mobile|iPhone|iPod|Android/i.test(userAgent)
      ? "Mobile"
      : operatingSystem
        ? "Desktop"
        : null;
  return { operatingSystem, deviceType };
}

export function captureAccountRequestDetails(headers: Headers): AccountRequestDetails {
  const userAgent = safeHeader(headers, "user-agent", 512);
  const { browserName, browserVersion } = parseBrowser(userAgent);
  const { operatingSystem, deviceType } = parsePlatform(userAgent);
  const countryHeader = safeHeader(headers, "x-vercel-ip-country", 20) ?? safeHeader(headers, "cf-ipcountry", 20);
  const country = countryHeader && /^[A-Za-z]{2}$/.test(countryHeader) ? countryHeader.toUpperCase() : countryHeader;
  const region = decodeLocation(safeHeader(headers, "x-vercel-ip-country-region", 100) ?? safeHeader(headers, "cf-region", 100), 100);
  const city = decodeLocation(safeHeader(headers, "x-vercel-ip-city", 100) ?? safeHeader(headers, "cf-ipcity", 100), 100);

  return {
    ipAddress: clientIp(headers),
    country,
    region,
    city,
    browserName,
    browserVersion,
    operatingSystem,
    deviceType,
    userAgent,
  };
}
