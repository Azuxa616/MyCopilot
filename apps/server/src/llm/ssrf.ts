/**
 * Localized-friendly SSRF guard for provider endpoints.
 *
 * Always blocked:
 * - Non http:/https: protocols
 * - Unparseable URLs
 * - Unspecified addresses (0.0.0.0, ::)
 * - Cloud metadata & link-local (169.254.*, fe80:*, metadata.google.internal, metadata.goog)
 *
 * Local loopback (localhost, 127.*, ::1) and RFC1918 private networks:
 * - Allowed by default in local mode (!DEMO_MODE && ALLOW_LOCAL_PROVIDERS !== '0')
 * - Strictly blocked when DEMO_MODE=1 or ALLOW_LOCAL_PROVIDERS=0
 */

const ALWAYS_BLOCKED_HOSTS = new Set([
  '0.0.0.0',
  '::',
  'metadata.google.internal',
  'metadata.goog',
]);

const LOCAL_LOOPBACK_HOSTS = new Set(['localhost', '::1']);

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

function stripIpv6Brackets(hostname: string): string {
  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    return hostname.slice(1, -1);
  }
  return hostname;
}

function extractMappedIpv4(host: string): string | null {
  if (!host.startsWith('::ffff:')) return null;
  const tail = host.slice('::ffff:'.length);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(tail)) {
    return tail;
  }
  // Node URL parser normalizes ::ffff:127.0.0.1 to ::ffff:7f00:1 (hex groups)
  const hexMatch = /^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i.exec(tail);
  if (!hexMatch) return null;
  const hi = parseInt(hexMatch[1]!, 16);
  const lo = parseInt(hexMatch[2]!, 16);
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

function isAlwaysBlockedHost(host: string): boolean {
  if (ALWAYS_BLOCKED_HOSTS.has(host)) return true;
  if (host.startsWith('169.254.')) return true;
  if (host.startsWith('fe80:') || host.startsWith('fe80%')) return true;

  const mapped = extractMappedIpv4(host);
  if (mapped && (mapped === '0.0.0.0' || mapped.startsWith('169.254.'))) {
    return true;
  }
  return false;
}

function isLocalOrPrivateHost(host: string): boolean {
  if (LOCAL_LOOPBACK_HOSTS.has(host)) return true;
  if (host.endsWith('.localhost')) return true;
  if (host.startsWith('127.')) return true;
  if (host.startsWith('10.') || host.startsWith('192.168.')) return true;
  if (RFC1918_172_PREFIXES.some((prefix) => host.startsWith(prefix))) return true;
  if (host.startsWith('fc') || host.startsWith('fd')) {
    // IPv6 unique local fc00::/7 (contains ':')
    if (host.includes(':')) return true;
  }

  const mapped = extractMappedIpv4(host);
  if (mapped) {
    return isLocalOrPrivateHost(mapped);
  }
  return false;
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

  const host = stripIpv6Brackets(parsed.hostname.toLowerCase());
  if (!host) {
    return { allowed: false, reason: 'Missing hostname' };
  }

  if (isAlwaysBlockedHost(host)) {
    return { allowed: false, reason: 'Blocked URL (cloud metadata or link-local address not allowed)' };
  }

  const allowLocal = options?.allowLocal ?? isLocalProvidersAllowed();
  if (!allowLocal && isLocalOrPrivateHost(host)) {
    return { allowed: false, reason: 'Internal URLs not allowed' };
  }

  return { allowed: true };
}
