import dns from "node:dns/promises";
import net from "node:net";

/** True if an IP literal is loopback, private, link-local, unspecified, or otherwise non-public. */
export function isPrivateIp(ip: string): boolean {
  const version = net.isIP(ip);
  if (version === 4) {
    const [a, b] = ip.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  if (version === 6) {
    const lower = ip.toLowerCase();
    if (lower === "::" || lower === "::1") return true;
    if (lower.startsWith("::ffff:")) return isPrivateIp(lower.slice(7));
    // fc00::/7 (unique local) and fe80::/10 (link-local)
    return /^f[cd]/.test(lower) || /^fe[89ab]/.test(lower);
  }
  return true;
}

/**
 * Resolves the URL's host and throws if it points at a non-public address.
 * Use before any server-side fetch of a user-supplied URL.
 */
export async function assertPublicHttpUrl(url: string): Promise<void> {
  const parsed = new URL(url);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error("Only http and https URLs are allowed");
  }
  const host = parsed.hostname.replace(/^\[|\]$/g, "");
  if (host === "localhost" || host.endsWith(".localhost")) {
    throw new Error("Private or loopback addresses are not allowed");
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error("Private or loopback addresses are not allowed");
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (records.length === 0 || records.some((r) => isPrivateIp(r.address))) {
    throw new Error("Host resolves to a private or loopback address");
  }
}

/**
 * Reads a Response body up to `maxBytes` UTF-8 bytes to prevent unbounded memory growth.
 */
export async function readBoundedText(response: Response, maxBytes = 16384): Promise<string> {
  if (!response.body) {
    const raw = await response.text().catch(() => "");
    return raw.length > maxBytes ? raw.slice(0, maxBytes) : raw;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      const remaining = maxBytes - total;
      if (remaining <= 0) break;
      if (value.byteLength > remaining) {
        chunks.push(value.subarray(0, remaining));
        total += remaining;
        break;
      }
      chunks.push(value);
      total += value.byteLength;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}
