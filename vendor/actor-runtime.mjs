/**
 * XiaoFuQi Apify Actor Dual-Runtime Core (Node 22+ ESM, Zero Third-Party Dependencies)
 * ------------------------------------------------------------------------------------
 * Supports two execution environments transparently:
 *   1. Apify Cloud Container (`APIFY_IS_AT_HOME === '1'`):
 *      Reads INPUT and writes Dataset items / Key-Value Store records directly via
 *      official Apify REST API v2 (`https://api.apify.com/v2`), eliminating heavy SDK
 *      cold-start overhead and trimming container memory footprint.
 *   2. Local CLI / CI Verification:
 *      Reads `--input-json` / `--input-file` / `storage/key_value_stores/default/INPUT.json`
 *      and writes Dataset items (`storage/datasets/default/000000001.json`...) and
 *      Key-Value Store records (`storage/key_value_stores/default/<key>`).
 *
 * Includes:
 *   - Hop-by-hop SSRF-safe HTTP fetcher (`safeFetch`) blocking private/metadata IPs
 *   - RFC 9309 `robots.txt` parser & longest-path-prefix matcher (`getOriginRobots`, `isAllowedByRobots`)
 *   - Mixed CJK/ASCII LLM token estimator (`estimateTokens`)
 */
import fs from 'node:fs';
import path from 'node:path';
import net from 'node:net';
import dns from 'node:dns';

const APIFY_API_BASE = (process.env.APIFY_API_BASE_URL || 'https://api.apify.com').replace(/\/+$/, '');
const DEFAULT_UA = 'XiaoFuQi-Apify-Actor/1.0 (+https://xiaofuqi.me/actors/)';

let localDatasetSeq = 0;
const robotsCache = new Map();

export const log = {
  info(msg, meta) {
    const suffix = meta !== undefined ? ` ${JSON.stringify(meta)}` : '';
    console.log(`[INFO] ${new Date().toISOString()} ${msg}${suffix}`);
  },
  warn(msg, meta) {
    const suffix = meta !== undefined ? ` ${JSON.stringify(meta)}` : '';
    console.warn(`[WARN] ${new Date().toISOString()} ${msg}${suffix}`);
  },
  error(msg, meta) {
    const suffix = meta !== undefined ? ` ${JSON.stringify(meta)}` : '';
    console.error(`[ERROR] ${new Date().toISOString()} ${msg}${suffix}`);
  }
};

export function resolveStorageDir(customDir) {
  if (customDir) return path.resolve(customDir);
  if (process.env.APIFY_LOCAL_STORAGE_DIR) return path.resolve(process.env.APIFY_LOCAL_STORAGE_DIR);
  return path.resolve(process.cwd(), 'storage');
}

export function resetLocalStorage(customDir) {
  const base = resolveStorageDir(customDir);
  const dsDir = path.join(base, 'datasets', 'default');
  const kvDir = path.join(base, 'key_value_stores', 'default');
  fs.mkdirSync(dsDir, { recursive: true });
  fs.mkdirSync(kvDir, { recursive: true });

  for (const entry of fs.readdirSync(dsDir)) {
    if (entry.endsWith('.json')) {
      fs.unlinkSync(path.join(dsDir, entry));
    }
  }
  for (const entry of fs.readdirSync(kvDir)) {
    if (!/^INPUT\.json$/i.test(entry)) {
      fs.unlinkSync(path.join(kvDir, entry));
    }
  }
  localDatasetSeq = 0;
  robotsCache.clear();
  return { storageDir: base, datasetDir: dsDir, kvDir };
}

function stripBom(str) {
  return String(str || '').replace(/^\uFEFF/, '');
}

export async function readInput(defaults = {}, argv = process.argv, options = {}) {
  const storageDir = resolveStorageDir(options.storageDir);
  if (argv.includes('--clean-storage')) {
    resetLocalStorage(storageDir);
  }

  const jsonIdx = argv.indexOf('--input-json');
  if (jsonIdx !== -1 && argv[jsonIdx + 1]) {
    const parsed = JSON.parse(stripBom(argv[jsonIdx + 1]));
    return { ...defaults, ...parsed };
  }

  const fileIdx = argv.indexOf('--input-file');
  if (fileIdx !== -1 && argv[fileIdx + 1]) {
    const raw = stripBom(fs.readFileSync(path.resolve(argv[fileIdx + 1]), 'utf8'));
    const parsed = JSON.parse(raw);
    return { ...defaults, ...parsed };
  }

  const isAtHome = process.env.APIFY_IS_AT_HOME === '1';
  const kvStoreId = process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID;
  const token = process.env.APIFY_TOKEN;
  const inputKey = process.env.APIFY_INPUT_KEY || 'INPUT';

  if (isAtHome && kvStoreId && token) {
    const url = `${APIFY_API_BASE}/v2/key-value-stores/${encodeURIComponent(kvStoreId)}/records/${encodeURIComponent(inputKey)}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}` }
    });
    if (res.status === 404) {
      return { ...defaults };
    }
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Apify Cloud INPUT fetch failed (HTTP ${res.status}): ${errBody.slice(0, 300)}`);
    }
    const text = stripBom(await res.text());
    if (!text.trim()) return { ...defaults };
    const parsed = JSON.parse(text);
    return { ...defaults, ...parsed };
  }

  const localInputPath = path.join(storageDir, 'key_value_stores', 'default', 'INPUT.json');
  if (fs.existsSync(localInputPath)) {
    const raw = stripBom(fs.readFileSync(localInputPath, 'utf8'));
    if (raw.trim()) {
      const parsed = JSON.parse(raw);
      return { ...defaults, ...parsed };
    }
  }

  return { ...defaults };
}

export async function pushData(items, options = {}) {
  const list = Array.isArray(items) ? items : [items];
  if (list.length === 0) return { pushedCount: 0 };

  const isAtHome = process.env.APIFY_IS_AT_HOME === '1';
  const datasetId = process.env.APIFY_DEFAULT_DATASET_ID;
  const token = process.env.APIFY_TOKEN;

  if (isAtHome && datasetId && token) {
    const url = `${APIFY_API_BASE}/v2/datasets/${encodeURIComponent(datasetId)}/items`;
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=utf-8'
      },
      body: JSON.stringify(list)
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Apify Dataset pushData failed (HTTP ${res.status}): ${errBody.slice(0, 300)}`);
    }
  }

  const storageDir = resolveStorageDir(options.storageDir);
  const dsDir = path.join(storageDir, 'datasets', 'default');
  fs.mkdirSync(dsDir, { recursive: true });

  if (localDatasetSeq === 0) {
    const existing = fs.readdirSync(dsDir).filter((f) => /^\d{9}\.json$/.test(f)).sort();
    if (existing.length > 0) {
      localDatasetSeq = Number.parseInt(existing[existing.length - 1].slice(0, 9), 10) || 0;
    }
  }

  for (const item of list) {
    localDatasetSeq += 1;
    const fileName = `${String(localDatasetSeq).padStart(9, '0')}.json`;
    fs.writeFileSync(path.join(dsDir, fileName), JSON.stringify(item, null, 2), 'utf8');
  }

  return { pushedCount: list.length, storageDir, datasetDir: dsDir };
}

export async function setValue(key, value, options = {}) {
  if (!key || typeof key !== 'string') {
    throw new Error('setValue requires a non-empty string key');
  }
  const isBinary = value instanceof Uint8Array || Buffer.isBuffer(value);
  const isString = typeof value === 'string';
  const contentType = options.contentType || (isBinary
    ? 'application/octet-stream'
    : (isString ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8'));

  const payload = isBinary
    ? value
    : (isString ? value : JSON.stringify(value, null, 2));

  const isAtHome = process.env.APIFY_IS_AT_HOME === '1';
  const kvStoreId = process.env.APIFY_DEFAULT_KEY_VALUE_STORE_ID;
  const token = process.env.APIFY_TOKEN;

  const cloudKey = key.replace(/\.json$/i, '');
  if (isAtHome && kvStoreId && token) {
    const url = `${APIFY_API_BASE}/v2/key-value-stores/${encodeURIComponent(kvStoreId)}/records/${encodeURIComponent(key.includes('.') && !key.endsWith('.json') ? key : cloudKey)}`;
    const res = await fetch(url, {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': contentType
      },
      body: payload
    });
    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Apify Key-Value Store setValue(${key}) failed (HTTP ${res.status}): ${errBody.slice(0, 300)}`);
    }
  }

  const storageDir = resolveStorageDir(options.storageDir);
  const kvDir = path.join(storageDir, 'key_value_stores', 'default');
  fs.mkdirSync(kvDir, { recursive: true });

  const safeKey = key.replace(/[^a-zA-Z0-9._-]/g, '_');
  const hasExt = /\.[a-zA-Z0-9]{1,8}$/.test(safeKey);
  const localFile = (!hasExt && contentType.includes('json')) ? `${safeKey}.json` : safeKey;
  const outPath = path.join(kvDir, localFile);
  if (isBinary) {
    fs.writeFileSync(outPath, payload);
  } else {
    fs.writeFileSync(outPath, payload, 'utf8');
  }

  return { key, localPath: outPath };
}

function isPrivateOrReservedIpv4Parts(parts, allowLoopback) {
  if (!Array.isArray(parts) || parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  // Always block cloud instance metadata (169.254.0.0/16) & 0.0.0.0/8
  if (a === 169 && b === 254) return true;
  if (a === 0) return true;
  if (a === 127) return !allowLoopback;
  if (a === 10) return true;
  if (a === 192 && b === 168) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // Benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // Multicast & Reserved
  return false;
}

function expandIpv6ToWords(ipv6Str) {
  let addr = ipv6Str.split('%')[0].toLowerCase();
  // Convert trailing dotted-quad IPv4 (e.g. ::ffff:169.254.169.254 or 64:ff9b::10.0.0.1) into two 16-bit hex groups
  const lastColon = addr.lastIndexOf(':');
  if (lastColon !== -1 && addr.slice(lastColon + 1).includes('.')) {
    const v4Part = addr.slice(lastColon + 1);
    if (net.isIP(v4Part) !== 4) return null;
    const oct = v4Part.split('.').map((x) => Number.parseInt(x, 10));
    const hi = ((oct[0] << 8) | oct[1]).toString(16);
    const lo = ((oct[2] << 8) | oct[3]).toString(16);
    addr = `${addr.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const dblParts = addr.split('::');
  if (dblParts.length > 2) return null;
  const left = dblParts[0] ? dblParts[0].split(':') : [];
  const right = dblParts.length === 2 && dblParts[1] ? dblParts[1].split(':') : [];
  const missing = 8 - (left.length + right.length);
  if ((dblParts.length === 1 && missing !== 0) || (dblParts.length === 2 && missing < 1)) {
    return null;
  }
  const full = dblParts.length === 2
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;
  if (full.length !== 8) return null;

  const words = [];
  for (const g of full) {
    if (!/^[0-9a-f]{1,4}$/.test(g)) return null;
    words.push(Number.parseInt(g, 16));
  }
  return words;
}

export function isPrivateOrReservedIp(ip, allowLoopback = false) {
  const clean = String(ip || '').replace(/^\[|\]$/g, '').split('%')[0].toLowerCase();
  const v = net.isIP(clean);
  if (v === 4) {
    const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
    return isPrivateOrReservedIpv4Parts(parts, allowLoopback);
  }
  if (v === 6) {
    const w = expandIpv6ToWords(clean);
    if (!w) return true;
    const isAllZeroPrefix6 = w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0;
    // :: (unspecified)
    if (isAllZeroPrefix6 && w[6] === 0 && w[7] === 0) return true;
    // ::1 (loopback)
    if (isAllZeroPrefix6 && w[6] === 0 && w[7] === 1) return !allowLoopback;
    // IPv4-compatible ::w6:w7
    if (isAllZeroPrefix6) {
      return isPrivateOrReservedIpv4Parts([w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff], allowLoopback);
    }
    // IPv4-mapped ::ffff:w6:w7
    if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0 && w[5] === 0xffff) {
      return isPrivateOrReservedIpv4Parts([w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff], allowLoopback);
    }
    // IPv4-translated ::ffff:0:w6:w7 (RFC 2765)
    if (w[0] === 0 && w[1] === 0 && w[2] === 0 && w[3] === 0 && w[4] === 0xffff && w[5] === 0) {
      return isPrivateOrReservedIpv4Parts([w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff], allowLoopback);
    }
    // NAT64 well-known prefixes 64:ff9b::/96 and 64:ff9b:1::/48
    if (w[0] === 0x0064 && w[1] === 0xff9b && (w[2] === 0 || w[2] === 1)) {
      return isPrivateOrReservedIpv4Parts([w[6] >> 8, w[6] & 0xff, w[7] >> 8, w[7] & 0xff], allowLoopback);
    }
    // 6to4 2002::/16 embeds IPv4 in w[1], w[2]
    if (w[0] === 0x2002) {
      return isPrivateOrReservedIpv4Parts([w[1] >> 8, w[1] & 0xff, w[2] >> 8, w[2] & 0xff], allowLoopback);
    }
    // Teredo 2001:0000::/32 embeds XORed IPv4 in w[6], w[7]
    if (w[0] === 0x2001 && w[1] === 0x0000) {
      const x6 = w[6] ^ 0xffff;
      const x7 = w[7] ^ 0xffff;
      return isPrivateOrReservedIpv4Parts([x6 >> 8, x6 & 0xff, x7 >> 8, x7 & 0xff], allowLoopback);
    }
    // Benchmarking (2001:2::/48), Documentation (2001:db8::/32), ORCHID (2001:10::/28)
    if (w[0] === 0x2001 && (w[1] === 0x0002 || w[1] === 0x0db8 || (w[1] & 0xfff0) === 0x0010)) {
      return true;
    }
    // Unique Local fc00::/7, Link-Local fe80::/10, Multicast ff00::/8
    if ((w[0] & 0xfe00) === 0xfc00) return true;
    if ((w[0] & 0xffc0) === 0xfe80) return true;
    if ((w[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function validateUrlSafety(urlStr, options = {}) {
  const allowLoopback = Boolean(options.allowLoopback);
  let parsed;
  try {
    parsed = new URL(urlStr);
  } catch (err) {
    throw new Error(`Invalid URL "${urlStr}": ${err.message}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol "${parsed.protocol}" in ${urlStr}`);
  }
  if (parsed.username || parsed.password) {
    throw new Error(`Embedded URL credentials are not allowed in ${urlStr}`);
  }

  // Strip IPv6 brackets and trailing FQDN dots (e.g. "localhost." or "metadata.google.internal.")
  const rawHost = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  const host = rawHost.replace(/\.+$/, '');
  if (!host) throw new Error(`Empty hostname in ${urlStr}`);

  if (
    host === 'metadata.google.internal' ||
    host === 'metadata' ||
    host === 'instance-data' ||
    host.endsWith('.internal') ||
    host.endsWith('.local')
  ) {
    throw new Error(`Blocked internal hostname "${rawHost}"`);
  }
  if (host === 'localhost' || host.endsWith('.localhost')) {
    if (!allowLoopback) {
      throw new Error(`Blocked loopback hostname "${rawHost}" (pass allowLoopback:true only in local unit tests)`);
    }
    return parsed;
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host, allowLoopback)) {
      throw new Error(`Blocked private or reserved IP address "${rawHost}"`);
    }
    return parsed;
  }
  return parsed;
}

export async function assertSafeUrlAndDns(urlStr, options = {}) {
  const allowLoopback = Boolean(options.allowLoopback);
  const parsed = validateUrlSafety(urlStr, { allowLoopback });
  const host = parsed.hostname.replace(/^\[|\]$/g, '').replace(/\.+$/, '').toLowerCase();
  if (net.isIP(host)) {
    return parsed;
  }
  if (allowLoopback && (host === 'localhost' || host.endsWith('.localhost'))) {
    return parsed;
  }

  let records;
  try {
    records = await dns.promises.lookup(host, { all: true, verbatim: true });
  } catch (dnsErr) {
    throw new Error(`DNS resolution failed for "${host}": ${dnsErr.message}`);
  }
  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`DNS returned no records for "${host}"`);
  }
  for (const rec of records) {
    if (!rec || !rec.address || isPrivateOrReservedIp(rec.address, allowLoopback)) {
      throw new Error(`Blocked hostname "${host}" resolving to private or reserved IP "${rec ? rec.address : 'unknown'}"`);
    }
  }
  return parsed;
}

export async function safeFetch(urlStr, options = {}) {
  const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 15000;
  const maxBytes = Number(options.maxBytes) > 0 ? Number(options.maxBytes) : 2_500_000;
  const maxRedirects = Number.isInteger(options.maxRedirects) ? options.maxRedirects : 5;
  const allowLoopback = Boolean(options.allowLoopback);
  const userAgent = options.userAgent || DEFAULT_UA;
  const method = (options.method || 'GET').toUpperCase();

  const startedAt = Date.now();
  let currentUrl = urlStr;
  let redirectCount = 0;

  while (true) {
    validateUrlSafety(currentUrl, { allowLoopback });
    try {
      await assertSafeUrlAndDns(currentUrl, { allowLoopback });
    } catch (ssrfErr) {
      if (ssrfErr && typeof ssrfErr.message === 'string' && ssrfErr.message.startsWith('Blocked ')) {
        throw ssrfErr;
      }
      return {
        ok: false,
        status: 0,
        finalUrl: currentUrl,
        redirected: redirectCount > 0,
        contentType: '',
        headers: {},
        text: '',
        byteLength: 0,
        durationMs: Date.now() - startedAt,
        error: ssrfErr && ssrfErr.message ? ssrfErr.message : String(ssrfErr)
      };
    }

    if (redirectCount > 0 && options.respectRobotsOnRedirect) {
      const hopRobots = await getOriginRobots(currentUrl, { allowLoopback, timeoutMs });
      if (!isAllowedByRobots(currentUrl, hopRobots, options.botToken)) {
        return {
          ok: false,
          status: 403,
          finalUrl: currentUrl,
          redirected: true,
          blockedByRobots: true,
          contentType: '',
          headers: {},
          text: '',
          byteLength: 0,
          durationMs: Date.now() - startedAt,
          error: `Redirect target disallowed by robots.txt: ${currentUrl}`
        };
      }
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(new Error(`Timeout after ${timeoutMs}ms`)), timeoutMs);

    let res;
    try {
      res = await fetch(currentUrl, {
        method,
        redirect: 'manual',
        signal: controller.signal,
        headers: {
          'User-Agent': userAgent,
          Accept: options.accept || 'text/html,application/xhtml+xml,application/xml,text/plain,application/json;q=0.9,*/*;q=0.8',
          ...(options.headers || {})
        }
      });
    } catch (err) {
      clearTimeout(timer);
      return {
        ok: false,
        status: 0,
        finalUrl: currentUrl,
        redirected: redirectCount > 0,
        contentType: '',
        headers: {},
        text: '',
        byteLength: 0,
        durationMs: Date.now() - startedAt,
        error: err && err.message ? err.message : String(err)
      };
    }

    if ([301, 302, 303, 307, 308].includes(res.status)) {
      clearTimeout(timer);
      if (res.body) {
        try {
          await res.body.cancel();
        } catch (cancelErr) {
          log.warn('Redirect body cancel warning', { url: currentUrl, error: cancelErr.message });
        }
      }
      const loc = res.headers.get('location');
      if (!loc) {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          redirected: redirectCount > 0,
          contentType: '',
          headers: Object.fromEntries(res.headers.entries()),
          text: '',
          byteLength: 0,
          durationMs: Date.now() - startedAt,
          error: `Redirect HTTP ${res.status} without Location header`
        };
      }
      redirectCount += 1;
      if (redirectCount > maxRedirects) {
        return {
          ok: false,
          status: res.status,
          finalUrl: currentUrl,
          redirected: true,
          contentType: '',
          headers: Object.fromEntries(res.headers.entries()),
          text: '',
          byteLength: 0,
          durationMs: Date.now() - startedAt,
          error: `Exceeded maxRedirects (${maxRedirects})`
        };
      }
      currentUrl = new URL(loc, currentUrl).toString();
      continue;
    }

    const headersObj = {};
    for (const [k, v] of res.headers.entries()) {
      headersObj[k.toLowerCase()] = v;
    }
    const contentType = headersObj['content-type'] || '';

    if (method === 'HEAD' || !res.body) {
      clearTimeout(timer);
      return {
        ok: res.ok,
        status: res.status,
        finalUrl: currentUrl,
        redirected: redirectCount > 0,
        contentType,
        headers: headersObj,
        text: '',
        byteLength: 0,
        durationMs: Date.now() - startedAt,
        error: res.ok ? null : `HTTP ${res.status}`
      };
    }

    const chunks = [];
    let totalBytes = 0;
    let truncated = false;
    try {
      const reader = res.body.getReader();
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          if (totalBytes + value.byteLength > maxBytes) {
            const sliceLen = Math.max(0, maxBytes - totalBytes);
            if (sliceLen > 0) {
              chunks.push(value.subarray(0, sliceLen));
              totalBytes += sliceLen;
            }
            truncated = true;
            await reader.cancel();
            break;
          }
          chunks.push(value);
          totalBytes += value.byteLength;
        }
      }
    } catch (readErr) {
      clearTimeout(timer);
      return {
        ok: false,
        status: res.status,
        finalUrl: currentUrl,
        redirected: redirectCount > 0,
        contentType,
        headers: headersObj,
        text: '',
        byteLength: totalBytes,
        durationMs: Date.now() - startedAt,
        error: readErr && readErr.message ? readErr.message : String(readErr)
      };
    } finally {
      clearTimeout(timer);
    }

    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    const text = new TextDecoder('utf-8', { fatal: false }).decode(merged);

    return {
      ok: res.ok,
      status: res.status,
      finalUrl: currentUrl,
      redirected: redirectCount > 0,
      contentType,
      headers: headersObj,
      text,
      byteLength: totalBytes,
      truncated,
      durationMs: Date.now() - startedAt,
      error: res.ok ? null : `HTTP ${res.status}`
    };
  }
}

function compileRobotsPattern(pattern) {
  let pat = pattern.trim();
  const hasEndAnchor = pat.endsWith('$');
  if (hasEndAnchor) pat = pat.slice(0, -1);
  const escaped = pat.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}${hasEndAnchor ? '$' : ''}`);
}

export function parseRobotsTxt(robotsText) {
  const groups = [];
  const sitemaps = [];
  let currentAgents = [];
  let currentRules = [];
  let seenRuleInGroup = false;

  const flushGroup = () => {
    if (currentAgents.length > 0) {
      groups.push({
        agents: currentAgents.map((a) => a.toLowerCase()),
        rules: currentRules
      });
    }
    currentAgents = [];
    currentRules = [];
    seenRuleInGroup = false;
  };

  const lines = String(robotsText || '').split(/\r?\n/);
  for (const rawLine of lines) {
    const clean = rawLine.replace(/#.*$/, '').trim();
    if (!clean) continue;
    const colonIdx = clean.indexOf(':');
    if (colonIdx === -1) continue;
    const field = clean.slice(0, colonIdx).trim().toLowerCase();
    const val = clean.slice(colonIdx + 1).trim();

    if (field === 'user-agent') {
      if (seenRuleInGroup) {
        flushGroup();
      }
      if (val) currentAgents.push(val);
    } else if (field === 'allow' || field === 'disallow') {
      if (currentAgents.length === 0) continue;
      seenRuleInGroup = true;
      if (!val) continue; // Empty Disallow means allow all
      currentRules.push({
        type: field,
        pattern: val,
        length: val.length,
        regex: compileRobotsPattern(val)
      });
    } else if (field === 'sitemap') {
      if (val) sitemaps.push(val);
    }
  }
  flushGroup();

  return { groups, sitemaps, raw: String(robotsText || '') };
}

export function isAllowedByRobots(urlStr, parsedRobots, botToken = 'xiaofuqi-apify-actor') {
  if (!parsedRobots || !Array.isArray(parsedRobots.groups) || parsedRobots.groups.length === 0) {
    return true;
  }
  const u = new URL(urlStr);
  const pathAndQuery = `${u.pathname || '/'}${u.search || ''}`;
  const needle = String(botToken || '*').toLowerCase();

  const specificRules = [];
  const wildcardRules = [];
  for (const grp of parsedRobots.groups) {
    if (grp.agents.some((a) => a !== '*' && needle.includes(a))) {
      specificRules.push(...grp.rules);
    } else if (grp.agents.includes('*')) {
      wildcardRules.push(...grp.rules);
    }
  }

  const activeRules = specificRules.length > 0 ? specificRules : wildcardRules;
  if (activeRules.length === 0) return true;

  let best = null;
  for (const rule of activeRules) {
    if (rule.regex.test(pathAndQuery)) {
      if (!best || rule.length > best.length || (rule.length === best.length && rule.type === 'allow')) {
        best = rule;
      }
    }
  }
  return best ? best.type === 'allow' : true;
}

export async function getOriginRobots(urlStr, fetchOptions = {}) {
  const u = new URL(urlStr);
  const origin = u.origin;
  if (robotsCache.has(origin)) {
    return robotsCache.get(origin);
  }
  const robotsUrl = `${origin}/robots.txt`;
  const res = await safeFetch(robotsUrl, {
    ...fetchOptions,
    timeoutMs: Math.min(Number(fetchOptions.timeoutMs) || 10000, 10000),
    maxBytes: 512_000
  });
  const parsed = (res.ok && res.status === 200)
    ? { ...parseRobotsTxt(res.text), status: res.status, found: true, url: robotsUrl }
    : { groups: [], sitemaps: [], raw: '', status: res.status, found: false, url: robotsUrl };
  robotsCache.set(origin, parsed);
  return parsed;
}

export function estimateTokens(text) {
  const str = String(text || '');
  if (!str) return 0;
  let cjkCount = 0;
  let otherCount = 0;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (
      (code >= 0x4e00 && code <= 0x9fff) ||
      (code >= 0x3400 && code <= 0x4dbf) ||
      (code >= 0x3000 && code <= 0x303f) ||
      (code >= 0xff00 && code <= 0xffef)
    ) {
      cjkCount += 1;
    } else {
      otherCount += 1;
    }
  }
  return Math.ceil(cjkCount * 1.5 + otherCount / 4);
}

export async function runActor(actorName, handler) {
  const startedAt = Date.now();
  log.info(`Starting Actor: ${actorName}`);
  try {
    const result = await handler();
    log.info(`Completed Actor: ${actorName}`, { durationMs: Date.now() - startedAt });
    return result;
  } catch (err) {
    log.error(`Actor ${actorName} failed: ${err && err.message ? err.message : String(err)}`);
    process.exitCode = 1;
    throw err;
  }
}

export const ActorRuntime = {
  log,
  resolveStorageDir,
  resetLocalStorage,
  readInput,
  pushData,
  setValue,
  isPrivateOrReservedIp,
  validateUrlSafety,
  assertSafeUrlAndDns,
  safeFetch,
  parseRobotsTxt,
  isAllowedByRobots,
  getOriginRobots,
  estimateTokens,
  runActor
};

export default ActorRuntime;
