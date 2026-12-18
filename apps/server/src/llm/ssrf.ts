/**
 * Localized-friendly SSRF guard and safe outbound fetch wrapper for provider endpoints.
 *
 * Always blocked:
 * - Non http:/https: protocols & unparseable URLs
 * - Unspecified / "this network" addresses (0.0.0.0/8, ::)
 * - Cloud metadata & link-local:
 *   - 169.254.0.0/16 (IPv4 link-local & AWS/GCP/Azure IMDS)
 *   - fe80::/10 (IPv6 link-local, fe80..febf)
 *   - fd00:ec2::254 (AWS EC2 IPv6 IMDS)
 *   - metadata.google.internal, metadata.goog (including trailing-dot FQDN)
 *   - IPv4-mapped (::ffff:a.b.c.d) & IPv4-compatible (::a.b.c.d) equivalents of any blocked IPv4
 *
 * Local loopback (localhost, *.localhost, 127.0.0.0/8, ::1) and RFC1918 / ULA private networks:
 * - Allowed by default in local mode (!DEMO_MODE && ALLOW_LOCAL_PROVIDERS !== '0')
 * - Strictly blocked when DEMO_MODE=1 or ALLOW_LOCAL_PROVIDERS=0
 *
 * Redirects:
 * - safeProviderFetch sets redirect: 'manual' and rejects 3xx responses to prevent SSRF redirect bypass.
 */

const ALWAYS_BLOCKED_HOSTS = new Set([
  'metadata.google.internal',
  'metadata.goog',
]);

const RFC1918_172_PREFIXES = [
  '172.16.', '172.17.', '172.18.', '172.19.',
  '172.20.', '172.21.', '172.22.', '172.23.',
  '172.24.', '172.25.', '172.26.', '172.27.',
  '172.28.', '172.29.', '172.30.', '172.31.',
];

export interface SsrfCheckResult {
  allowed: boolean;
  reason?: string;
}

export class SsrfBlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SsrfBlockedError';
  }
}

function normalizeHostname(rawHostname: string): string {
  let host = rawHostname.trim().toLowerCase();
  if (host.startsWith('[') && host.endsWith(']')) {
    host = host.slice(1, -1);
  }
  // Strip IPv6 zone identifier if present (e.g. fe80::1%eth0)
  const zoneIdx = host.indexOf('%');
  if (zoneIdx !== -1) {
    host = host.slice(0, zoneIdx);
  }
  // Strip trailing DNS root dot(s) so `localhost.` / `metadata.google.internal.` cannot bypass
  return host.replace(/\.+$/, '');
}

function parseIpv4Octets(host: string): [number, number, number, number] | null {
  const parts = host.split('.');
  if (parts.length !== 4) return null;
  const nums: number[] = [];
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) return null;
    const n = Number(part);
    if (n < 0 || n > 255) return null;
    nums.push(n);
  }
  return [nums[0]!, nums[1]!, nums[2]!, nums[3]!];
}

/**
 * Parse an IPv6 literal into 8 exact 16-bit integer groups.
 * Supports `::` zero compression and embedded dotted-quad IPv4 tails.
 */
function parseIpv6Groups(host: string): number[] | null {
  if (!host.includes(':')) return null;

  let working = host;
  // Convert embedded dotted-quad IPv4 suffix (e.g. ::ffff:169.254.169.254) into two hex groups
  const lastColon = working.lastIndexOf(':');
  const tail = working.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = parseIpv4Octets(tail);
    if (!octets) return null;
    const hi = ((octets[0] << 8) | octets[1]).toString(16);
    const lo = ((octets[2] << 8) | octets[3]).toString(16);
    working = `${working.slice(0, lastColon + 1)}${hi}:${lo}`;
  }

  const halves = working.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (side === '') return [];
    const tokens = side.split(':');
    const out: number[] = [];
    for (const token of tokens) {
      if (!/^[0-9a-f]{1,4}$/i.test(token)) return null;
      out.push(parseInt(token, 16));
    }
    return out;
  };

  const left = parseSide(halves[0]!);
  if (!left) return null;

  if (halves.length === 1) {
    return left.length === 8 ? left : null;
  }

  const right = parseSide(halves[1]!);
  if (!right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;
  return [...left, ...Array<number>(missing).fill(0), ...right];
}

function isAlwaysBlockedIpv4(ipv4: string): boolean {
  return ipv4.startsWith('0.') || ipv4.startsWith('169.254.');
}

function isLocalOrPrivateIpv4(ipv4: string): boolean {
  if (ipv4.startsWith('127.')) return true;
  if (ipv4.startsWith('10.') || ipv4.startsWith('192.168.')) return true;
  return RFC1918_172_PREFIXES.some((prefix) => ipv4.startsWith(prefix));
}

function extractEmbeddedIpv4FromIpv6(groups: number[]): string | null {
  const isAllZeroPrefix =
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0;
  if (!isAllZeroPrefix) return null;

  // IPv4-mapped ::ffff:a.b.c.d (group 5 === 0xffff)
  // IPv4-compatible ::a.b.c.d (group 5 === 0, excluding :: and ::1)
  if (groups[5] === 0xffff) {
    const g6 = groups[6]!;
    const g7 = groups[7]!;
    return `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
  }
  if (groups[5] === 0) {
    const g6 = groups[6]!;
    const g7 = groups[7]!;
    // Exclude :: (0,0) and ::1 (0,1)
    if (g6 === 0 && (g7 === 0 || g7 === 1)) return null;
    return `${(g6 >> 8) & 0xff}.${g6 & 0xff}.${(g7 >> 8) & 0xff}.${g7 & 0xff}`;
  }
  return null;
}

function classifyIpv6(groups: number[]): 'always-blocked' | 'local-private' | 'public' {
  // Unspecified ::
  if (groups.every((g) => g === 0)) {
    return 'always-blocked';
  }
  // Link-local fe80::/10 (fe80..febf)
  if ((groups[0]! & 0xffc0) === 0xfe80) {
    return 'always-blocked';
  }
  // AWS EC2 IPv6 IMDS fd00:ec2::254
  if (
    groups[0] === 0xfd00 &&
    groups[1] === 0x0ec2 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 0x0254
  ) {
    return 'always-blocked';
  }
  // Loopback ::1
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 1
  ) {
    return 'local-private';
  }
  // IPv4-mapped (::ffff:a.b.c.d) & IPv4-compatible (::a.b.c.d)
  const embeddedIpv4 = extractEmbeddedIpv4FromIpv6(groups);
  if (embeddedIpv4) {
    if (isAlwaysBlockedIpv4(embeddedIpv4)) return 'always-blocked';
    if (isLocalOrPrivateIpv4(embeddedIpv4)) return 'local-private';
    return 'public';
  }
  // Unique Local Addresses fc00::/7 (fc00..fdff)
  if ((groups[0]! & 0xfe00) === 0xfc00) {
    return 'local-private';
  }
  return 'public';
}

export function isLocalProvidersAllowed(): boolean {
  return process.env.DEMO_MODE !== '1' && process.env.ALLOW_LOCAL_PROVIDERS !== '0';
}

export function checkProviderUrlSsrf(
  urlStr: string,
  options?: { allowLocal?: boolean },
): SsrfCheckResult {
  let parsed: URL;
  try {
    parsed = new URL(urlStr);
  } catch {
    return { allowed: false, reason: 'Invalid URL' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { allowed: false, reason: 'Only http:// and https:// URLs are allowed' };
  }

  const host = normalizeHostname(parsed.hostname);
  if (!host) {
    return { allowed: false, reason: 'Missing hostname' };
  }

  if (ALWAYS_BLOCKED_HOSTS.has(host)) {
    return { allowed: false, reason: 'Blocked URL (cloud metadata or link-local address not allowed)' };
  }

  const allowLocal = options?.allowLocal ?? isLocalProvidersAllowed();

  // Check IPv6 literal mathematically
  const ipv6Groups = parseIpv6Groups(host);
  if (ipv6Groups) {
    const kind = classifyIpv6(ipv6Groups);
    if (kind === 'always-blocked') {
      return { allowed: false, reason: 'Blocked URL (cloud metadata or link-local address not allowed)' };
    }
    if (kind === 'local-private' && !allowLocal) {
      return { allowed: false, reason: 'Internal URLs not allowed' };
    }
    return { allowed: true };
  }

  // Check IPv4 literal
  if (parseIpv4Octets(host)) {
    if (isAlwaysBlockedIpv4(host)) {
      return { allowed: false, reason: 'Blocked URL (cloud metadata or link-local address not allowed)' };
    }
    if (isLocalOrPrivateIpv4(host) && !allowLocal) {
      return { allowed: false, reason: 'Internal URLs not allowed' };
    }
    return { allowed: true };
  }

  // Check local hostnames (after trailing-dot normalization)
  if ((host === 'localhost' || host.endsWith('.localhost')) && !allowLocal) {
    return { allowed: false, reason: 'Internal URLs not allowed' };
  }

  return { allowed: true };
}

/**
 * Safe outbound fetch for all provider requests:
 * 1. Validates URL against checkProviderUrlSsrf before sending any network traffic.
 * 2. Forces `redirect: 'manual'` and rejects 3xx redirect responses so an upstream
 *    cannot bounce requests to cloud metadata or internal services.
 */
export async function safeProviderFetch(
  url: string,
  init?: RequestInit,
  options?: { allowLocal?: boolean },
): Promise<Response> {
  const ssrf = checkProviderUrlSsrf(url, { allowLocal: options?.allowLocal });
  if (!ssrf.allowed) {
    throw new SsrfBlockedError(ssrf.reason ?? 'Blocked URL');
  }

  const response = await fetch(url, {
    ...init,
    redirect: 'manual',
  });

  if (response.type === 'opaqueredirect' || (response.status >= 300 && response.status < 400)) {
    throw new SsrfBlockedError('HTTP redirects are not allowed for provider endpoints');
  }

  return response;
}
