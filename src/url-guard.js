import net from "node:net";

const BLOCKED_HOSTNAMES = new Set([
  "localhost",
  "localhost.localdomain",
  "ip6-localhost",
  "ip6-loopback",
  "metadata.google.internal",
  "metadata.goog"
]);

function isPrivateIpv4(ip) {
  const parts = ip.split(".").map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a >= 224) return true; // multicast / reserved
  return false;
}

function isPrivateIpv6(ip) {
  const lower = ip.toLowerCase().replace(/^\[|\]$/g, "");
  if (lower === "::" || lower === "::1") return true;
  if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
  if (lower.startsWith("::ffff:")) {
    const mapped = lower.slice("::ffff:".length);
    if (net.isIPv4(mapped)) return isPrivateIpv4(mapped);
  }
  return false;
}

export function isBlockedIp(ip) {
  const clean = String(ip || "").replace(/^\[|\]$/g, "");
  if (net.isIPv4(clean)) return isPrivateIpv4(clean);
  if (net.isIPv6(clean)) return isPrivateIpv6(clean);
  return false;
}

export function validatePublicUrl(rawUrl) {
  const input = String(rawUrl ?? "").trim();
  if (!input) {
    throw new Error("URL is required.");
  }
  if (input.length > 2048) {
    throw new Error("URL is too long.");
  }

  let parsed;
  try {
    parsed = new URL(input);
  } catch {
    throw new Error("Invalid URL format. Include http:// or https://.");
  }

  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Unsupported protocol "${parsed.protocol}". Only http: and https: are allowed.`);
  }
  if (parsed.username || parsed.password) {
    throw new Error("URLs containing embedded credentials are not allowed.");
  }

  const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
  const unbracketed = host.replace(/^\[|\]$/g, "");

  if (!unbracketed || BLOCKED_HOSTNAMES.has(unbracketed)) {
    throw new Error(`Blocked host "${parsed.hostname}". Localhost and metadata endpoints are not allowed.`);
  }
  if (
    unbracketed.endsWith(".localhost") ||
    unbracketed.endsWith(".local") ||
    unbracketed.endsWith(".internal")
  ) {
    throw new Error(`Blocked internal hostname "${parsed.hostname}".`);
  }
  if (net.isIP(unbracketed) && isBlockedIp(unbracketed)) {
    throw new Error(`Blocked private or loopback IP "${parsed.hostname}".`);
  }
  if (!net.isIP(unbracketed) && !unbracketed.includes(".")) {
    throw new Error(`Blocked non-public hostname "${parsed.hostname}".`);
  }

  return parsed;
}
