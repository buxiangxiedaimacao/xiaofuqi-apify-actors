/**
 * GEO / AI-Search Readiness Analyzer & llms.txt Synthesizer (Zero Dependencies, Node 22+ ESM)
 * ------------------------------------------------------------------------------------------
 * Covers:
 *   1. AI bot robots.txt access matrix (8 major search & training crawlers)
 *   2. /llms.txt & /llms-full.txt specification validator (with SPA HTML fallback detection)
 *   3. Sitemap XML (<urlset> & <sitemapindex>) parser and path-tier uniform sampler
 *   4. Single-page GEO metadata, OpenGraph, JSON-LD schema, signal-to-noise & token audit
 *   5. Site-level GEO scoring, prioritized recommendations, and llmstxt.org generator
 */
import { isAllowedByRobots, estimateTokens } from '../vendor/actor-runtime.mjs';

export const AI_BOTS = Object.freeze([
  'GPTBot',
  'OAI-SearchBot',
  'ChatGPT-User',
  'ClaudeBot',
  'Claude-Web',
  'PerplexityBot',
  'Google-Extended',
  'Applebot-Extended'
]);

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '-',
  mdash: '-',
  lsquo: "'",
  rsquo: "'",
  ldquo: '"',
  rdquo: '"',
  hellip: '...',
  copy: '(c)',
  reg: '(R)',
  trade: '(TM)'
};

const LEGAL_PATH_RE = /^\/(?:legal|policies|policy)\/|^\/(?:privacy|terms|legal|cookie|cookies|refund|refunds|dmca|security|compliance|disclaimer|imprint|gdpr|eula|tos|conditions|privacy-policy|terms-of-service|refund-policy|cookie-policy)(?:\.html?)?\/?$/i;
const CORE_PATH_RE = /^\/(?:index\.html?|about|pricing|contact|actors|features|faq|solutions|products|services|docs|support|help|company|team|careers|press|en|zh|ja|ko|de|fr|es)?\/?$/i;

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input).replace(/&(#x[0-9a-fA-F]+|#[0-9]+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity.startsWith('#x') || entity.startsWith('#X')) {
      const code = Number.parseInt(entity.slice(2), 16);
      if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    if (entity.startsWith('#')) {
      const code = Number.parseInt(entity.slice(1), 10);
      if (Number.isInteger(code) && code >= 0 && code <= 0x10ffff) {
        return String.fromCodePoint(code);
      }
      return full;
    }
    const lower = entity.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
      ? NAMED_ENTITIES[lower]
      : full;
  });
}

function collapseWhitespace(text) {
  return String(text || '').replace(/\s+/g, ' ').trim();
}

function stripTagsAndEntities(htmlFragment) {
  return collapseWhitespace(decodeHtmlEntities(String(htmlFragment || '').replace(/<[^>]+>/g, ' ')));
}

function parseTagAttributes(attrString) {
  const attrs = {};
  const attrRe = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match;
  while ((match = attrRe.exec(attrString)) !== null) {
    const key = match[1].toLowerCase();
    const rawVal = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(rawVal).trim();
  }
  return attrs;
}

function normalizeUrlKey(urlStr) {
  const u = new URL(urlStr);
  const cleanPath = u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '');
  return `${u.origin.toLowerCase()}${cleanPath}${u.search}`;
}

function normalizePathKey(urlStr) {
  const u = new URL(urlStr);
  const cleanPath = u.pathname === '/' ? '/' : u.pathname.replace(/\/+$/, '');
  return `${cleanPath}${u.search}`;
}

function extractPathTier(urlStr) {
  const u = new URL(urlStr);
  const segments = u.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return '/';
  if (segments.length === 1) return `/${segments[0].toLowerCase()}`;
  return `/${segments[0].toLowerCase()}/*`;
}

function stripLeadingBom(text) {
  return String(text || '').replace(/^\uFEFF/, '');
}

/**
 * Check all 8 major AI search & training crawlers against the parsed robots.txt for `/`.
 */
export function auditAiBotsRobots(siteUrl, parsedRobots) {
  const u = new URL(siteUrl);
  const rootUrl = `${u.origin}/`;
  const botStatuses = {};
  const blockedBots = [];
  let allowedCount = 0;

  for (const bot of AI_BOTS) {
    const allowed = isAllowedByRobots(rootUrl, parsedRobots, bot);
    if (allowed) {
      botStatuses[bot] = 'allowed';
      allowedCount += 1;
    } else {
      botStatuses[bot] = 'blocked';
      blockedBots.push(bot);
    }
  }

  return {
    checkedUrl: rootUrl,
    robotsFound: Boolean(parsedRobots && parsedRobots.found),
    robotsStatus: parsedRobots && Number.isInteger(parsedRobots.status) ? parsedRobots.status : 0,
    totalBots: AI_BOTS.length,
    allowedCount,
    blockedBots,
    botStatuses,
    sitemapsDeclared: parsedRobots && Array.isArray(parsedRobots.sitemaps) ? [...parsedRobots.sitemaps] : []
  };
}

/**
 * Validate `/llms.txt` or `/llms-full.txt`, explicitly catching SPA HTML 200 fallbacks.
 */
export function validateLlmsTxt(fetchResult, fileLabel = '/llms.txt') {
  const status = fetchResult && Number.isInteger(fetchResult.status) ? fetchResult.status : 0;
  const contentType = fetchResult && fetchResult.contentType ? String(fetchResult.contentType) : '';
  const byteLength = fetchResult && Number.isInteger(fetchResult.byteLength) ? fetchResult.byteLength : 0;
  const rawText = stripLeadingBom(fetchResult && fetchResult.text ? fetchResult.text : '');
  const trimmed = rawText.trim();
  const lowerHead = trimmed.slice(0, 512).toLowerCase();

  const base = {
    path: fileLabel,
    status,
    contentType,
    byteLength,
    exists: false,
    isHtmlFallback: false,
    valid: false,
    estimatedTokens: 0,
    hasH1: false,
    hasBlockquote: false,
    hasSections: false,
    sectionCount: 0,
    hasLinks: false,
    linkCount: 0,
    complianceScore: 0,
    issues: [],
    error: fetchResult && fetchResult.error ? fetchResult.error : null
  };

  if (!fetchResult || !fetchResult.ok || status !== 200) {
    base.issues.push(`${fileLabel} returned ${status > 0 ? `HTTP ${status}` : (base.error || 'no response')}`);
    return base;
  }

  const ctLower = contentType.toLowerCase();
  const looksLikeHtmlCt = ctLower.includes('text/html') || ctLower.includes('application/xhtml+xml');
  const looksLikeHtmlBody = /^(?:<!doctype\s+html\b|<html\b|<head\b|<body\b)/i.test(lowerHead)
    || /<!doctype\s+html\b|<html[\s>]/i.test(lowerHead);

  if (looksLikeHtmlCt || looksLikeHtmlBody) {
    base.isHtmlFallback = true;
    base.issues.push(`${fileLabel} returned HTTP 200 with HTML content (${contentType || 'HTML body'}) — likely an SPA fallback rather than a real Markdown file`);
    return base;
  }

  if (!trimmed) {
    base.issues.push(`${fileLabel} returned HTTP 200 but the file body is empty`);
    return base;
  }

  base.exists = true;
  base.estimatedTokens = estimateTokens(rawText);

  base.hasH1 = /^#\s+\S+/m.test(rawText);
  base.hasBlockquote = /^>\s+\S+/m.test(rawText);

  const sectionMatches = rawText.match(/^##\s+\S+/gm) || [];
  base.sectionCount = sectionMatches.length;
  base.hasSections = base.sectionCount > 0;

  // Match Markdown links [title](url) while excluding image syntax ![alt](url)
  const linkRe = /(?<!!)\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g;
  let linkCount = 0;
  while (linkRe.exec(rawText) !== null) {
    linkCount += 1;
  }
  base.linkCount = linkCount;
  base.hasLinks = linkCount > 0;

  let score = 0;
  if (base.hasH1) score += 25;
  else base.issues.push(`${fileLabel} is missing a top-level "# Title" H1 heading`);

  if (base.hasBlockquote) score += 25;
  else base.issues.push(`${fileLabel} is missing a "> Summary" blockquote`);

  if (base.hasSections) score += 25;
  else base.issues.push(`${fileLabel} is missing "## Section" headings`);

  if (base.hasLinks) score += 25;
  else base.issues.push(`${fileLabel} is missing Markdown "[title](url)" link entries`);

  base.complianceScore = score;
  base.valid = base.hasH1 && base.hasBlockquote && base.hasSections && base.hasLinks;
  return base;
}

/**
 * Extract `<loc>` entries from XML sitemap (`<urlset>` or `<sitemapindex>`).
 * Preserves canonical URLs when a staging/alias host serves a sitemap pointing to a single canonical origin.
 */
export function extractSitemapUrls(xmlText, baseOrigin) {
  const raw = stripLeadingBom(xmlText);
  const isIndex = /<sitemapindex\b/i.test(raw);
  const isUrlset = /<urlset\b/i.test(raw);

  const locRe = /<loc\b[^>]*>([\s\S]*?)<\/loc>/gi;
  const allValid = [];
  const sameOrigin = [];
  const originCounts = new Map();
  const seenAll = new Set();
  const seenSame = new Set();
  let match;
  while ((match = locRe.exec(raw)) !== null) {
    let val = match[1].trim();
    if (val.startsWith('<![CDATA[') && val.endsWith(']]>')) {
      val = val.slice(9, -3).trim();
    } else {
      val = decodeHtmlEntities(val).trim();
    }
    if (!val || !URL.canParse(val)) continue;
    const parsed = new URL(val);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') continue;

    const fullStr = parsed.toString();
    const key = normalizeUrlKey(fullStr);
    if (seenAll.has(key)) continue;
    seenAll.add(key);
    allValid.push(fullStr);

    const originKey = parsed.origin.toLowerCase();
    originCounts.set(originKey, (originCounts.get(originKey) || 0) + 1);

    if (!baseOrigin || originKey === baseOrigin.toLowerCase()) {
      if (!seenSame.has(key)) {
        seenSame.add(key);
        sameOrigin.push(fullStr);
      }
    }
  }

  let selected = sameOrigin;
  let originMismatch = null;
  let canonicalOrigin = baseOrigin || null;

  if (sameOrigin.length === 0 && allValid.length > 0 && baseOrigin) {
    const uniqueOrigins = Array.from(originCounts.keys());
    if (uniqueOrigins.length === 1) {
      canonicalOrigin = new URL(allValid[0]).origin;
      selected = allValid;
      originMismatch = {
        auditedOrigin: baseOrigin,
        canonicalOrigin,
        urlCount: allValid.length
      };
    }
  }

  return {
    isIndex,
    isUrlset,
    childSitemaps: isIndex ? selected : [],
    urls: isIndex ? [] : selected,
    totalDiscoveredCount: allValid.length,
    canonicalOrigin,
    originMismatch,
    externalOrigins: Array.from(originCounts.keys()).filter((o) => !baseOrigin || o !== baseOrigin.toLowerCase())
  };
}

/**
 * Uniformly sample up to `maxSamplePages` sitemap URLs across distinct path tiers.
 * Uses path-level deduplication when `excludePathKeys` is provided so alias hosts match canonical sitemap entries.
 */
export function sampleSitemapUrls(allUrls, maxSamplePages, excludeKeys = new Set(), options = {}) {
  const limit = Math.max(0, Math.min(50, Number.parseInt(maxSamplePages, 10) || 0));
  if (limit === 0 || !Array.isArray(allUrls) || allUrls.length === 0) return [];

  const matchByPath = Boolean(options.matchByPath);
  const buckets = new Map();
  const seen = new Set(excludeKeys);

  for (const urlStr of allUrls) {
    if (!URL.canParse(urlStr)) continue;
    const key = matchByPath ? normalizePathKey(urlStr) : normalizeUrlKey(urlStr);
    if (seen.has(key)) continue;
    seen.add(key);

    const tier = extractPathTier(urlStr);
    if (!buckets.has(tier)) buckets.set(tier, []);
    buckets.get(tier).push(urlStr);
  }

  const bucketKeys = Array.from(buckets.keys()).sort();
  // Spread picks evenly within each bucket so deep single-prefix sitemaps still span start/middle/end
  const orderedBuckets = bucketKeys.map((tier) => {
    const items = buckets.get(tier);
    const reordered = [];
    const used = new Set();
    if (items.length <= 2) return items;
    const step = Math.max(1, Math.floor(items.length / Math.min(items.length, limit)));
    for (let i = 0; i < items.length; i += step) {
      if (!used.has(i)) {
        used.add(i);
        reordered.push(items[i]);
      }
    }
    for (let i = 0; i < items.length; i += 1) {
      if (!used.has(i)) reordered.push(items[i]);
    }
    return reordered;
  });

  const picked = [];
  let cursor = 0;
  while (picked.length < limit) {
    let addedInRound = false;
    for (const bucket of orderedBuckets) {
      if (cursor < bucket.length) {
        picked.push(bucket[cursor]);
        addedInRound = true;
        if (picked.length >= limit) break;
      }
    }
    if (!addedInRound) break;
    cursor += 1;
  }

  return picked;
}

function collectJsonLdTypes(node, typesSet) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) collectJsonLdTypes(item, typesSet);
    return;
  }
  if (Object.prototype.hasOwnProperty.call(node, '@type')) {
    const t = node['@type'];
    if (typeof t === 'string' && t.trim()) {
      typesSet.add(t.trim());
    } else if (Array.isArray(t)) {
      for (const entry of t) {
        if (typeof entry === 'string' && entry.trim()) typesSet.add(entry.trim());
      }
    }
  }
  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectJsonLdTypes(val, typesSet);
    }
  }
}

function extractJsonLd(html) {
  const typesSet = new Set();
  const parseErrors = [];
  let blockCount = 0;
  let validBlockCount = 0;
  const brandCandidates = [];

  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let match;
  while ((match = scriptRe.exec(html)) !== null) {
    const attrs = parseTagAttributes(match[1]);
    const typeVal = (attrs.type || '').toLowerCase();
    if (!typeVal.includes('application/ld+json')) continue;

    blockCount += 1;
    const rawJson = match[2].trim();
    if (!rawJson) {
      parseErrors.push(`JSON-LD script block #${blockCount} is empty`);
      continue;
    }

    let parsed;
    try {
      parsed = JSON.parse(rawJson);
    } catch (err) {
      parseErrors.push(`JSON-LD block #${blockCount} JSON parse error: ${err.message}`);
      continue;
    }

    validBlockCount += 1;
    collectJsonLdTypes(parsed, typesSet);

    const nodes = Array.isArray(parsed)
      ? parsed
      : (Array.isArray(parsed?.['@graph']) ? parsed['@graph'] : [parsed]);
    for (const node of nodes) {
      if (!node || typeof node !== 'object') continue;
      const t = Array.isArray(node['@type']) ? node['@type'].join(',') : String(node['@type'] || '');
      if (/(?:WebSite|Organization|SoftwareApplication|Brand)/i.test(t) && typeof node.name === 'string' && node.name.trim()) {
        brandCandidates.push({
          type: t,
          name: node.name.trim(),
          description: typeof node.description === 'string' ? node.description.trim() : ''
        });
      }
    }
  }

  return {
    blockCount,
    validBlockCount,
    types: Array.from(typesSet),
    parseErrors,
    brandCandidates
  };
}

function extractVisibleText(html) {
  let cleaned = String(html || '');
  cleaned = cleaned.replace(/<!--[\s\S]*?-->/g, ' ');
  cleaned = cleaned.replace(/<(script|style|noscript|template|svg|iframe|object)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ');
  cleaned = cleaned.replace(/<\/?(?:p|div|section|article|main|header|footer|nav|aside|li|ul|ol|h[1-6]|tr|td|th|br|hr|blockquote|pre|dt|dd|figure|figcaption)\b[^>]*>/gi, '\n');
  cleaned = cleaned.replace(/<[^>]+>/g, ' ');
  cleaned = decodeHtmlEntities(cleaned);
  return cleaned
    .split(/\r?\n/)
    .map((line) => collapseWhitespace(line))
    .filter(Boolean)
    .join('\n');
}

/**
 * Audit a single fetched HTML page for GEO signals, structured data, and token efficiency.
 */
export function auditPageHtml(url, fetchResult) {
  const status = fetchResult && Number.isInteger(fetchResult.status) ? fetchResult.status : 0;
  const finalUrl = fetchResult && fetchResult.finalUrl ? fetchResult.finalUrl : url;
  const contentType = fetchResult && fetchResult.contentType ? String(fetchResult.contentType) : '';

  if (!fetchResult || !fetchResult.ok) {
    const errorMsg = fetchResult && fetchResult.error ? fetchResult.error : `HTTP ${status || 'error'}`;
    return {
      url,
      finalUrl,
      recordType: 'PAGE_AUDIT',
      status,
      isHtml: false,
      skippedByRobots: false,
      title: '',
      titleLength: 0,
      metaDescription: '',
      metaDescriptionLength: 0,
      canonical: '',
      h1Count: 0,
      h1Text: '',
      lang: '',
      noindex: false,
      openGraph: {},
      jsonLdTypes: [],
      jsonLdBlockCount: 0,
      jsonLdErrors: [],
      brandCandidates: [],
      rawBytes: fetchResult?.byteLength || 0,
      visibleTextBytes: 0,
      signalToNoisePct: 0,
      estimatedTokens: 0,
      pageGeoScore: 0,
      error: errorMsg,
      issues: [`Fetch failed: ${errorMsg}`],
      issuesFlat: `Fetch failed: ${errorMsg}`
    };
  }

  const ctLower = contentType.toLowerCase();
  if (ctLower && !ctLower.includes('text/html') && !ctLower.includes('application/xhtml+xml')) {
    const msg = `Non-HTML content-type: ${contentType}`;
    return {
      url,
      finalUrl,
      recordType: 'PAGE_AUDIT',
      status,
      isHtml: false,
      skippedByRobots: false,
      title: '',
      titleLength: 0,
      metaDescription: '',
      metaDescriptionLength: 0,
      canonical: '',
      h1Count: 0,
      h1Text: '',
      lang: '',
      noindex: false,
      openGraph: {},
      jsonLdTypes: [],
      jsonLdBlockCount: 0,
      jsonLdErrors: [],
      brandCandidates: [],
      rawBytes: fetchResult.byteLength || Buffer.byteLength(fetchResult.text || '', 'utf8'),
      visibleTextBytes: 0,
      signalToNoisePct: 0,
      estimatedTokens: 0,
      pageGeoScore: 0,
      error: null,
      issues: [msg],
      issuesFlat: msg
    };
  }

  const html = String(fetchResult.text || '');
  const rawBytes = fetchResult.byteLength > 0 ? fetchResult.byteLength : Buffer.byteLength(html, 'utf8');
  const issues = [];

  // <html lang="...">
  const htmlTagMatch = /<html\b([^>]*)>/i.exec(html);
  const lang = htmlTagMatch ? (parseTagAttributes(htmlTagMatch[1]).lang || '') : '';

  // <title>
  const titleMatch = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  const title = titleMatch ? stripTagsAndEntities(titleMatch[1]) : '';
  const titleLength = title.length;

  // <meta> tags
  let metaDescription = '';
  let robotsMeta = '';
  const openGraph = {};
  const metaRe = /<meta\b([^>]*)>/gi;
  let metaMatch;
  while ((metaMatch = metaRe.exec(html)) !== null) {
    const attrs = parseTagAttributes(metaMatch[1]);
    const name = (attrs.name || '').toLowerCase();
    const prop = (attrs.property || '').toLowerCase();
    const content = attrs.content || '';
    if (name === 'description' && content && !metaDescription) {
      metaDescription = collapseWhitespace(content);
    }
    if (name === 'robots' && content) {
      robotsMeta = `${robotsMeta} ${content}`.trim().toLowerCase();
    }
    if (prop.startsWith('og:') && content) {
      openGraph[prop] = collapseWhitespace(content);
    }
  }
  const metaDescriptionLength = metaDescription.length;
  const noindex = /\bnoindex\b/i.test(robotsMeta);

  // <link rel="canonical">
  let canonical = '';
  const linkRe = /<link\b([^>]*)>/gi;
  let linkMatch;
  while ((linkMatch = linkRe.exec(html)) !== null) {
    const attrs = parseTagAttributes(linkMatch[1]);
    const relTokens = (attrs.rel || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (relTokens.includes('canonical') && attrs.href) {
      canonical = attrs.href.trim();
      break;
    }
  }

  // <h1> tags (ignore script/style bodies first so template strings don't inflate h1 count)
  const htmlNoScripts = html.replace(/<(script|style|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  const h1Matches = [];
  const h1Re = /<h1\b[^>]*>([\s\S]*?)<\/h1>/gi;
  let h1Match;
  while ((h1Match = h1Re.exec(htmlNoScripts)) !== null) {
    const text = stripTagsAndEntities(h1Match[1]);
    if (text) h1Matches.push(text);
  }
  const h1Count = h1Matches.length;
  const h1Text = h1Matches[0] || '';

  // JSON-LD structured data
  const jsonLd = extractJsonLd(html);

  // Visible text, signal-to-noise ratio, token count
  const visibleText = extractVisibleText(html);
  const visibleTextBytes = Buffer.byteLength(visibleText, 'utf8');
  const signalToNoisePct = rawBytes > 0
    ? Number(((visibleTextBytes / rawBytes) * 100).toFixed(2))
    : 0;
  const estimatedTokens = estimateTokens(visibleText);

  // Score calculation (0..100)
  let score = 0;

  if (!title) {
    issues.push('Missing <title> tag');
  } else if (titleLength < 15) {
    score += 8;
    issues.push(`<title> is too short (${titleLength} chars; recommended 15-75)`);
  } else if (titleLength > 75) {
    score += 8;
    issues.push(`<title> is too long (${titleLength} chars; recommended 15-75)`);
  } else {
    score += 15;
  }

  if (!metaDescription) {
    issues.push('Missing <meta name="description"> tag');
  } else if (metaDescriptionLength < 40) {
    score += 8;
    issues.push(`<meta name="description"> is too short (${metaDescriptionLength} chars; recommended 40-200)`);
  } else if (metaDescriptionLength > 200) {
    score += 8;
    issues.push(`<meta name="description"> is too long (${metaDescriptionLength} chars; recommended 40-200)`);
  } else {
    score += 15;
  }

  if (!canonical) {
    issues.push('Missing <link rel="canonical"> tag');
  } else {
    score += 10;
    if (!/^https?:\/\//i.test(canonical)) {
      issues.push(`Canonical URL is relative (${canonical}); absolute HTTPS URL is safer for citations`);
    }
  }

  if (h1Count === 1) {
    score += 10;
  } else if (h1Count === 0) {
    issues.push('Missing <h1> heading');
  } else {
    score += 5;
    issues.push(`Multiple <h1> headings found (${h1Count}); single clear H1 improves passage attribution`);
  }

  let ogScore = 0;
  const missingOg = [];
  if (openGraph['og:title']) ogScore += 3; else missingOg.push('og:title');
  if (openGraph['og:description']) ogScore += 3; else missingOg.push('og:description');
  if (openGraph['og:type']) ogScore += 2; else missingOg.push('og:type');
  if (openGraph['og:url'] || openGraph['og:image']) ogScore += 2; else missingOg.push('og:url/og:image');
  score += ogScore;
  if (missingOg.length > 0) {
    issues.push(`Missing OpenGraph tags: ${missingOg.join(', ')}`);
  }

  if (jsonLd.parseErrors.length > 0) {
    for (const errMsg of jsonLd.parseErrors) issues.push(errMsg);
  }
  if (jsonLd.validBlockCount === 0) {
    issues.push('No valid JSON-LD structured data (<script type="application/ld+json">) found');
  } else if (jsonLd.types.length === 0) {
    score += 8;
    issues.push('JSON-LD parsed successfully but contains no @type declarations');
  } else {
    const richnessBonus = Math.min(6, Math.max(0, jsonLd.types.length - 1) * 3);
    const parsePenalty = Math.min(8, jsonLd.parseErrors.length * 4);
    score += Math.max(0, 14 + richnessBonus - parsePenalty);
  }

  if (signalToNoisePct >= 15) {
    score += 10;
  } else if (signalToNoisePct >= 8) {
    score += 7;
  } else if (signalToNoisePct >= 3) {
    score += 4;
    issues.push(`Low text-to-HTML signal ratio (${signalToNoisePct}%)`);
  } else {
    if (visibleTextBytes > 0) score += 1;
    issues.push(`Very low text-to-HTML signal ratio (${signalToNoisePct}%) — heavy markup or client-rendered shell`);
  }

  if (estimatedTokens >= 120) {
    score += 10;
  } else if (estimatedTokens >= 50) {
    score += 7;
  } else if (estimatedTokens >= 15) {
    score += 4;
    issues.push(`Thin readable content (${estimatedTokens} estimated tokens)`);
  } else {
    if (estimatedTokens > 0) score += 1;
    issues.push(`Minimal readable content (${estimatedTokens} estimated tokens) — risk of empty SPA render for non-JS crawlers`);
  }

  if (noindex) {
    score -= 15;
    issues.push('Page declares meta robots "noindex" which blocks search & AI-search indexing');
  }

  if (!lang) {
    issues.push('Missing lang attribute on <html> element');
  }

  const pageGeoScore = Math.max(0, Math.min(100, Math.round(score)));

  return {
    url,
    finalUrl,
    recordType: 'PAGE_AUDIT',
    status,
    isHtml: true,
    skippedByRobots: false,
    title,
    titleLength,
    metaDescription,
    metaDescriptionLength,
    canonical,
    h1Count,
    h1Text,
    lang,
    noindex,
    openGraph,
    jsonLdTypes: jsonLd.types,
    jsonLdBlockCount: jsonLd.blockCount,
    jsonLdErrors: jsonLd.parseErrors,
    brandCandidates: jsonLd.brandCandidates,
    rawBytes,
    visibleTextBytes,
    signalToNoisePct,
    estimatedTokens,
    pageGeoScore,
    error: null,
    issues,
    issuesFlat: issues.join('; ')
  };
}

/**
 * Compute overall site GEO readiness score (0-100) and transparent component breakdown.
 */
export function computeSiteGeoScore({ aiBots, llmsTxt, llmsFullTxt, sitemapFound, sitemapUrlCount, sitemapOriginMismatch, auditedPages }) {
  const htmlPages = auditedPages.filter((p) => p.isHtml && !p.skippedByRobots);
  const avgPageGeoScore = htmlPages.length > 0
    ? Number((htmlPages.reduce((sum, p) => sum + p.pageGeoScore, 0) / htmlPages.length).toFixed(1))
    : 0;

  const robotsBotsScore = aiBots.totalBots > 0
    ? Math.round((aiBots.allowedCount / aiBots.totalBots) * 25)
    : 0;

  const llmsTxtScore = llmsTxt.exists && !llmsTxt.isHtmlFallback
    ? Math.round((llmsTxt.complianceScore / 100) * 20)
    : 0;

  const sitemapScore = sitemapFound
    ? (sitemapUrlCount > 0 ? 10 : 3)
    : 0;

  const pageQualityScore = Math.round((avgPageGeoScore / 100) * 45);
  const siteGeoScore = Math.max(0, Math.min(100, robotsBotsScore + llmsTxtScore + sitemapScore + pageQualityScore));

  let grade = 'F';
  if (siteGeoScore >= 85) grade = 'A';
  else if (siteGeoScore >= 70) grade = 'B';
  else if (siteGeoScore >= 55) grade = 'C';
  else if (siteGeoScore >= 40) grade = 'D';

  const recommendations = [];
  if (!aiBots.robotsFound) {
    recommendations.push('Publish /robots.txt with explicit rules for search crawlers and a Sitemap: directive.');
  }
  if (aiBots.blockedBots.length > 0) {
    recommendations.push(`Review robots.txt rules blocking AI crawlers on /: ${aiBots.blockedBots.join(', ')}. Allow search-retrieval bots (OAI-SearchBot, ChatGPT-User, PerplexityBot, ClaudeBot) if citation visibility is a goal.`);
  }
  if (llmsTxt.isHtmlFallback) {
    recommendations.push('Deploy a real Markdown /llms.txt file and ensure your SPA rewrite rule excludes /llms.txt so it does not return an HTML fallback.');
  } else if (!llmsTxt.exists) {
    recommendations.push('Deploy /llms.txt at the site root (use GENERATED_LLMS.txt from this run as your starting draft).');
  } else if (!llmsTxt.valid) {
    recommendations.push(`Fix /llms.txt spec gaps: ${llmsTxt.issues.join('; ')}.`);
  }
  if (llmsFullTxt && !llmsFullTxt.exists && llmsTxt.exists) {
    recommendations.push('Consider adding /llms-full.txt with expanded Markdown documentation for deeper context ingestion.');
  }
  if (!sitemapFound) {
    recommendations.push('Publish /sitemap.xml and declare it inside /robots.txt via "Sitemap: <url>".');
  } else if (sitemapUrlCount === 0) {
    recommendations.push('Populate /sitemap.xml with canonical URLs (<loc>) so crawlers can discover inner pages.');
  }
  if (sitemapOriginMismatch) {
    recommendations.push(`Sitemap <loc> entries use canonical origin ${sitemapOriginMismatch.canonicalOrigin} while auditing ${sitemapOriginMismatch.auditedOrigin} (${sitemapOriginMismatch.urlCount} URLs). Sampled pages were fetched on ${sitemapOriginMismatch.auditedOrigin} by pathname without cross-origin crawling.`);
  }

  const missingSchemaPages = htmlPages.filter((p) => p.jsonLdTypes.length === 0);
  if (missingSchemaPages.length > 0) {
    recommendations.push(`Add JSON-LD structured data (WebSite, Organization, SoftwareApplication, Article, or FAQPage) to ${missingSchemaPages.length}/${htmlPages.length} audited HTML pages missing @type declarations.`);
  }
  const jsonLdErrPages = htmlPages.filter((p) => p.jsonLdErrors.length > 0);
  if (jsonLdErrPages.length > 0) {
    recommendations.push(`Repair JSON syntax errors in <script type="application/ld+json"> on ${jsonLdErrPages.length} page(s).`);
  }
  const titleIssuePages = htmlPages.filter((p) => !p.title || p.titleLength < 15 || p.titleLength > 75);
  if (titleIssuePages.length > 0) {
    recommendations.push(`Optimize <title> length (15-75 chars) on ${titleIssuePages.length}/${htmlPages.length} audited HTML pages.`);
  }
  const descIssuePages = htmlPages.filter((p) => !p.metaDescription || p.metaDescriptionLength < 40 || p.metaDescriptionLength > 200);
  if (descIssuePages.length > 0) {
    recommendations.push(`Optimize <meta name="description"> length (40-200 chars) on ${descIssuePages.length}/${htmlPages.length} audited HTML pages.`);
  }
  const missingCanonicalPages = htmlPages.filter((p) => !p.canonical);
  if (missingCanonicalPages.length > 0) {
    recommendations.push(`Add absolute <link rel="canonical"> tags on ${missingCanonicalPages.length}/${htmlPages.length} audited HTML pages.`);
  }
  const lowSignalPages = htmlPages.filter((p) => p.signalToNoisePct < 8);
  if (lowSignalPages.length > 0) {
    recommendations.push(`Improve text-to-HTML ratio (>=8%) or pre-render key copy on ${lowSignalPages.length}/${htmlPages.length} audited HTML pages.`);
  }
  const noindexPages = htmlPages.filter((p) => p.noindex);
  if (noindexPages.length > 0) {
    recommendations.push(`Confirm whether meta robots "noindex" is intentional on ${noindexPages.length} audited page(s).`);
  }

  return {
    siteGeoScore,
    grade,
    avgPageGeoScore,
    scoreBreakdown: {
      aiBotAccess: robotsBotsScore,
      aiBotAccessMax: 25,
      llmsTxtCompliance: llmsTxtScore,
      llmsTxtComplianceMax: 20,
      sitemapCoverage: sitemapScore,
      sitemapCoverageMax: 10,
      pageGeoQuality: pageQualityScore,
      pageGeoQualityMax: 45
    },
    recommendations
  };
}

function truncateClean(text, maxLen = 140) {
  const clean = collapseWhitespace(text);
  if (clean.length <= maxLen) return clean;
  const slice = clean.slice(0, maxLen - 3);
  const lastSpace = slice.lastIndexOf(' ');
  return `${(lastSpace > maxLen * 0.6 ? slice.slice(0, lastSpace) : slice).trim()}...`;
}

function formatSlugTitle(urlStr) {
  const u = new URL(urlStr);
  const segments = u.pathname.split('/').filter(Boolean);
  if (segments.length === 0) return 'Home';
  const last = segments[segments.length - 1].replace(/\.html?$/i, '');
  const words = decodeURIComponent(last)
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!words) return u.pathname;
  return words.replace(/\b[a-z]/g, (ch) => ch.toUpperCase());
}

function classifyUrlSection(urlStr) {
  const u = new URL(urlStr);
  const pathname = u.pathname || '/';
  if (LEGAL_PATH_RE.test(pathname)) return 'legal';
  if (CORE_PATH_RE.test(pathname)) return 'core';
  return 'tools';
}

function sanitizeMdInline(text) {
  return collapseWhitespace(text).replace(/[\[\]\r\n]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/**
 * Synthesize a deployable `llms.txt` following llmstxt.org conventions.
 */
export function synthesizeLlmsTxt(siteMeta, auditedPages, allSitemapUrls = []) {
  const auditedOrigin = siteMeta.origin || new URL(siteMeta.siteUrl).origin;
  const canonicalOrigin = siteMeta.canonicalOrigin || auditedOrigin;
  const usePathMatch = canonicalOrigin.toLowerCase() !== auditedOrigin.toLowerCase();
  const keyFn = usePathMatch ? normalizePathKey : normalizeUrlKey;
  const hostname = new URL(canonicalOrigin).hostname;
  const brandTitle = sanitizeMdInline(siteMeta.brandName || siteMeta.title || hostname);
  const summaryText = truncateClean(
    siteMeta.summary || `Public pages and resources discovered on ${hostname}.`,
    240
  );

  const auditedByKey = new Map();
  for (const page of auditedPages) {
    if (!page || !page.url || !URL.canParse(page.url)) continue;
    auditedByKey.set(keyFn(page.url), page);
  }

  const orderedKeys = [];
  const seenKeys = new Set();
  const urlByKey = new Map();

  const registerUrl = (rawUrl) => {
    if (!rawUrl || !URL.canParse(rawUrl)) return;
    const key = keyFn(rawUrl);
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    orderedKeys.push(key);
    urlByKey.set(key, rawUrl);
  };

  // Prefer canonical sitemap URLs first when sitemap specifies a canonical origin
  if (usePathMatch) {
    for (const smUrl of allSitemapUrls) registerUrl(smUrl);
    for (const page of auditedPages) {
      if (page && page.url && !page.skippedByRobots && (!page.status || page.status < 400)) {
        registerUrl(page.url);
      }
    }
  } else {
    for (const page of auditedPages) {
      if (page && page.url && !page.skippedByRobots && (!page.status || page.status < 400)) {
        registerUrl(page.url);
      }
    }
    for (const smUrl of allSitemapUrls) registerUrl(smUrl);
  }

  const sections = {
    core: [],
    tools: [],
    legal: []
  };

  for (const key of orderedKeys) {
    const urlStr = urlByKey.get(key);
    const audited = auditedByKey.get(key);
    const section = classifyUrlSection(urlStr);

    const rawTitle = (audited && audited.title) ? audited.title : formatSlugTitle(urlStr);
    const label = sanitizeMdInline(rawTitle) || urlStr;

    const descRaw = audited && audited.metaDescription
      ? truncateClean(audited.metaDescription, 140)
      : '';
    const line = descRaw
      ? `- [${label}](${urlStr}): ${sanitizeMdInline(descRaw)}`
      : `- [${label}](${urlStr})`;

    sections[section].push(line);
  }

  const lines = [
    `# ${brandTitle}`,
    '',
    `> ${summaryText}`,
    '',
    usePathMatch
      ? `Canonical site: ${canonicalOrigin}/ (audited host: ${auditedOrigin}/)`
      : `Canonical site: ${canonicalOrigin}/`,
    `Audited pages: ${auditedPages.filter((p) => p.isHtml && !p.skippedByRobots).length} | Sitemap URLs discovered: ${allSitemapUrls.length}`,
    ''
  ];

  if (sections.core.length > 0) {
    lines.push('## Core Pages', '');
    lines.push(...sections.core, '');
  }
  if (sections.tools.length > 0) {
    lines.push('## Tools & Resources', '');
    lines.push(...sections.tools, '');
  }
  if (sections.legal.length > 0) {
    lines.push('## Legal & Policies', '');
    lines.push(...sections.legal, '');
  }

  return `${lines.join('\n').trim()}\n`;
}

export { normalizeUrlKey, normalizePathKey };
