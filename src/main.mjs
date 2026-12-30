import {
  log,
  readInput,
  pushData,
  setValue,
  safeFetch,
  getOriginRobots,
  isAllowedByRobots,
  estimateTokens,
  runActor
} from '../vendor/actor-runtime.mjs';
import * as safeMaskMod from '../vendor/safemask-engine.js';
import { htmlToMarkdown, chunkMarkdown, decodeHtmlEntities } from './html-to-markdown.mjs';

const SafeMask = (safeMaskMod.default && typeof safeMaskMod.default.MaskSession === 'function')
  ? safeMaskMod.default
  : (typeof safeMaskMod.MaskSession === 'function' ? safeMaskMod : globalThis.SafeMask);

if (!SafeMask || typeof SafeMask.MaskSession !== 'function') {
  throw new Error('Failed to load SafeMask engine: MaskSession constructor not found.');
}

const DEFAULT_INPUT = {
  startUrls: ['https://xiaofuqi.me/'],
  useSitemap: false,
  maxPages: 10,
  maxDepth: 2,
  sameHostnameOnly: true,
  respectRobotsTxt: true,
  chunkSizeChars: 1600,
  chunkOverlapChars: 200,
  redactPii: true,
  piiLang: 'en',
  customRedactTerms: [],
  includePathPrefixes: [],
  excludePathPrefixes: [],
  timeoutMs: 15000,
  _allowLoopbackForTest: false
};

const SKIP_EXTENSION_RE = /\.(?:png|jpe?g|gif|svg|webp|ico|avif|pdf|zip|tar|gz|rar|7z|mp4|webm|mov|mp3|wav|ogg|woff2?|ttf|eot|otf|css|js|mjs|cjs|map)$/i;

function normalizeCrawlUrl(rawUrl) {
  let u;
  try {
    u = new URL(String(rawUrl || '').trim());
  } catch (err) {
    return null;
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return null;
  u.hash = '';
  if (!u.pathname) u.pathname = '/';
  return u;
}

function normalizeStartUrls(rawList) {
  const list = Array.isArray(rawList) ? rawList : [];
  const urls = [];
  const seen = new Set();
  for (const entry of list) {
    const candidate = typeof entry === 'string'
      ? entry
      : (entry && typeof entry === 'object' && typeof entry.url === 'string' ? entry.url : '');
    const parsed = normalizeCrawlUrl(candidate);
    if (!parsed) {
      if (candidate) log.warn('Skipping invalid start URL', { url: candidate });
      continue;
    }
    const normalized = parsed.toString();
    if (!seen.has(normalized)) {
      seen.add(normalized);
      urls.push(parsed);
    }
  }
  return urls;
}

function matchesPathFilters(urlObj, includePrefixes, excludePrefixes) {
  const pathname = urlObj.pathname || '/';
  if (includePrefixes.length > 0 && !includePrefixes.some((p) => pathname.startsWith(p))) {
    return false;
  }
  if (excludePrefixes.length > 0 && excludePrefixes.some((p) => pathname.startsWith(p))) {
    return false;
  }
  return true;
}

function shouldEnqueueUrl(urlObj, allowedHosts, sameHostnameOnly, includePrefixes, excludePrefixes) {
  if (SKIP_EXTENSION_RE.test(urlObj.pathname)) return false;
  if (sameHostnameOnly && !allowedHosts.has(urlObj.hostname.toLowerCase())) return false;
  if (!matchesPathFilters(urlObj, includePrefixes, excludePrefixes)) return false;
  return true;
}

function extractXmlLocs(xmlText) {
  const locs = [];
  const re = /<loc\b[^>]*>([\s\S]*?)<\/loc>/gi;
  let m;
  while ((m = re.exec(String(xmlText || ''))) !== null) {
    const value = decodeHtmlEntities(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')).trim();
    if (value) locs.push(value);
  }
  return locs;
}

async function discoverSitemapUrls(seedUrlObjs, opts) {
  const {
    allowLoopback,
    timeoutMs,
    allowedHosts,
    sameHostnameOnly,
    includePrefixes,
    excludePrefixes,
    maxDiscover
  } = opts;

  const origins = new Set(seedUrlObjs.map((u) => u.origin));
  const sitemapQueue = [];
  const seenSitemaps = new Set();

  for (const origin of origins) {
    try {
      const robots = await getOriginRobots(`${origin}/`, { allowLoopback, timeoutMs });
      if (Array.isArray(robots.sitemaps)) {
        for (const sm of robots.sitemaps) {
          const parsed = normalizeCrawlUrl(sm);
          if (parsed && !seenSitemaps.has(parsed.toString())) {
            seenSitemaps.add(parsed.toString());
            sitemapQueue.push(parsed.toString());
          }
        }
      }
    } catch (err) {
      log.warn('Failed reading robots.txt during sitemap discovery', { origin, error: err.message });
    }
    const fallback = `${origin}/sitemap.xml`;
    if (!seenSitemaps.has(fallback)) {
      seenSitemaps.add(fallback);
      sitemapQueue.push(fallback);
    }
  }

  const discoveredPages = [];
  const seenPages = new Set();
  const maxSitemapsToFetch = 6;
  let fetchedCount = 0;

  while (sitemapQueue.length > 0 && fetchedCount < maxSitemapsToFetch && discoveredPages.length < maxDiscover) {
    const smUrl = sitemapQueue.shift();
    fetchedCount += 1;
    let res;
    try {
      res = await safeFetch(smUrl, { timeoutMs, allowLoopback, maxBytes: 2_500_000 });
    } catch (err) {
      log.warn('Sitemap fetch rejected', { sitemapUrl: smUrl, error: err.message });
      continue;
    }
    if (!res.ok || !res.text) continue;

    const isIndex = /<sitemapindex\b/i.test(res.text);
    const locs = extractXmlLocs(res.text);
    if (isIndex) {
      for (const child of locs) {
        const parsed = normalizeCrawlUrl(child);
        if (!parsed) continue;
        if (sameHostnameOnly && !allowedHosts.has(parsed.hostname.toLowerCase())) continue;
        const s = parsed.toString();
        if (!seenSitemaps.has(s) && seenSitemaps.size < maxSitemapsToFetch * 2) {
          seenSitemaps.add(s);
          sitemapQueue.push(s);
        }
      }
    } else {
      for (const loc of locs) {
        if (discoveredPages.length >= maxDiscover) break;
        const parsed = normalizeCrawlUrl(loc);
        if (!parsed) continue;
        if (!shouldEnqueueUrl(parsed, allowedHosts, sameHostnameOnly, includePrefixes, excludePrefixes)) continue;
        const s = parsed.toString();
        if (!seenPages.has(s)) {
          seenPages.add(s);
          discoveredPages.push(s);
        }
      }
    }
  }

  return { sitemapsChecked: fetchedCount, urls: discoveredPages };
}

function buildFrontmatterMarkdown(record) {
  const lines = [
    '---',
    `url: ${JSON.stringify(record.url)}`,
    `finalUrl: ${JSON.stringify(record.finalUrl)}`,
    `title: ${JSON.stringify(record.title)}`,
    `description: ${JSON.stringify(record.description)}`,
    `canonical: ${JSON.stringify(record.canonical)}`,
    `lang: ${JSON.stringify(record.lang)}`,
    `statusCode: ${record.statusCode}`,
    `estimatedTokens: ${record.estimatedTokens}`,
    `chunkCount: ${record.chunkCount}`,
    `piiRedactedCount: ${record.piiRedactedCount}`,
    `crawledAt: ${JSON.stringify(record.crawledAt)}`,
    '---',
    '',
    record.markdown
  ];
  return lines.join('\n').trim() + '\n';
}

function mergeStats(target, source) {
  if (!source) return;
  for (const [k, v] of Object.entries(source)) {
    target[k] = (target[k] || 0) + Number(v || 0);
  }
}

await runActor('ai-rag-markdown-crawler', async () => {
  const startedAt = Date.now();
  const input = await readInput(DEFAULT_INPUT, process.argv);

  const allowLoopback = Boolean(input._allowLoopbackForTest);
  const maxPages = Math.max(1, Math.min(500, Number.parseInt(input.maxPages, 10) || DEFAULT_INPUT.maxPages));
  const maxDepth = Math.max(0, Math.min(6, Number.isInteger(Number(input.maxDepth)) ? Number(input.maxDepth) : DEFAULT_INPUT.maxDepth));
  const sameHostnameOnly = input.sameHostnameOnly !== false;
  const respectRobotsTxt = input.respectRobotsTxt !== false;
  const useSitemap = Boolean(input.useSitemap);
  const chunkSizeChars = Math.max(200, Math.min(8000, Number.parseInt(input.chunkSizeChars, 10) || DEFAULT_INPUT.chunkSizeChars));
  const chunkOverlapChars = Math.max(0, Math.min(1000, Number.isFinite(Number(input.chunkOverlapChars)) ? Number(input.chunkOverlapChars) : DEFAULT_INPUT.chunkOverlapChars));
  const redactPii = input.redactPii !== false;
  const piiLang = input.piiLang === 'zh' ? 'zh' : 'en';
  const customRedactTerms = Array.isArray(input.customRedactTerms)
    ? input.customRedactTerms.map((w) => String(w || '').trim()).filter(Boolean)
    : [];
  const includePathPrefixes = Array.isArray(input.includePathPrefixes)
    ? input.includePathPrefixes.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const excludePathPrefixes = Array.isArray(input.excludePathPrefixes)
    ? input.excludePathPrefixes.map((p) => String(p || '').trim()).filter(Boolean)
    : [];
  const timeoutMs = Math.max(1000, Math.min(60000, Number.parseInt(input.timeoutMs, 10) || DEFAULT_INPUT.timeoutMs));

  const seedUrlObjs = normalizeStartUrls(input.startUrls);
  if (seedUrlObjs.length === 0) {
    throw new Error('Input "startUrls" must contain at least one valid HTTP/HTTPS URL.');
  }

  const allowedHosts = new Set(seedUrlObjs.map((u) => u.hostname.toLowerCase()));
  const visited = new Set();
  const queued = new Set();
  const queue = [];

  const enqueue = (urlStr, depth) => {
    if (visited.has(urlStr) || queued.has(urlStr)) return;
    queued.add(urlStr);
    queue.push({ url: urlStr, depth });
  };

  for (const seed of seedUrlObjs) {
    enqueue(seed.toString(), 0);
  }

  let sitemapsChecked = 0;
  let sitemapUrlsQueued = 0;
  if (useSitemap) {
    const smResult = await discoverSitemapUrls(seedUrlObjs, {
      allowLoopback,
      timeoutMs,
      allowedHosts,
      sameHostnameOnly,
      includePrefixes: includePathPrefixes,
      excludePrefixes: excludePathPrefixes,
      maxDiscover: maxPages * 3
    });
    sitemapsChecked = smResult.sitemapsChecked;
    for (const smUrl of smResult.urls) {
      if (!queued.has(smUrl)) {
        enqueue(smUrl, 0);
        sitemapUrlsQueued += 1;
      }
    }
    log.info('Sitemap discovery finished', { sitemapsChecked, sitemapUrlsQueued });
  }

  let pagesCrawled = 0;
  let skippedByRobots = 0;
  let skippedNonHtml = 0;
  let totalChunks = 0;
  let totalEstimatedTokens = 0;
  let totalPiiRedacted = 0;
  const piiStatsTotal = Object.create(null);
  const failedPages = [];
  const skippedRobotUrls = [];
  const corpusSections = [];

  while (queue.length > 0 && pagesCrawled < maxPages) {
    const item = queue.shift();
    const currentUrl = item.url;
    const depth = item.depth;
    if (visited.has(currentUrl)) continue;
    visited.add(currentUrl);

    if (respectRobotsTxt) {
      try {
        const robots = await getOriginRobots(currentUrl, { allowLoopback, timeoutMs });
        if (!isAllowedByRobots(currentUrl, robots)) {
          skippedByRobots += 1;
          skippedRobotUrls.push(currentUrl);
          log.info('Skipped URL disallowed by robots.txt', { url: currentUrl });
          continue;
        }
      } catch (err) {
        log.warn('robots.txt check failed; skipping URL safely', { url: currentUrl, error: err.message });
        failedPages.push({ url: currentUrl, status: 0, error: `robots check error: ${err.message}` });
        continue;
      }
    }

    let res;
    try {
      res = await safeFetch(currentUrl, {
        timeoutMs,
        allowLoopback,
        respectRobotsOnRedirect: respectRobotsTxt
      });
    } catch (err) {
      failedPages.push({ url: currentUrl, status: 0, error: err.message });
      log.warn('Fetch blocked or failed', { url: currentUrl, error: err.message });
      continue;
    }

    if (res.blockedByRobots) {
      skippedByRobots += 1;
      skippedRobotUrls.push(res.finalUrl || currentUrl);
      log.info('Skipped redirect target disallowed by robots.txt', { from: currentUrl, to: res.finalUrl });
      continue;
    }

    if (!res.ok) {
      failedPages.push({ url: currentUrl, status: res.status || 0, error: res.error || `HTTP ${res.status}` });
      log.warn('Non-OK response', { url: currentUrl, status: res.status, error: res.error });
      continue;
    }

    const finalParsed = normalizeCrawlUrl(res.finalUrl || currentUrl);
    const finalUrl = finalParsed ? finalParsed.toString() : currentUrl;
    visited.add(finalUrl);

    if (finalParsed) {
      const finalHost = finalParsed.hostname.replace(/\.+$/, '').toLowerCase();
      if (sameHostnameOnly && !allowedHosts.has(finalHost)) {
        log.info('Skipped cross-hostname redirect target', { from: currentUrl, to: finalUrl });
        continue;
      }
      if (!matchesPathFilters(finalParsed, includePathPrefixes, excludePathPrefixes)) {
        log.info('Skipped redirect target outside path prefix filters', { from: currentUrl, to: finalUrl });
        continue;
      }
      if (respectRobotsTxt && finalUrl !== currentUrl) {
        const finalRobots = await getOriginRobots(finalUrl, { allowLoopback, timeoutMs });
        if (!isAllowedByRobots(finalUrl, finalRobots)) {
          skippedByRobots += 1;
          skippedRobotUrls.push(finalUrl);
          log.info('Skipped final redirect URL disallowed by robots.txt', { from: currentUrl, to: finalUrl });
          continue;
        }
      }
    }

    const ct = String(res.contentType || '').toLowerCase();
    const isHtml = ct.includes('text/html') || ct.includes('application/xhtml+xml') || (!ct && /^\s*(?:<!doctype\s+html|<html\b)/i.test(res.text));
    const isTextOrMd = ct.includes('text/markdown') || ct.includes('text/plain');
    if (!isHtml && !isTextOrMd) {
      skippedNonHtml += 1;
      log.info('Skipped non-HTML/text resource', { url: finalUrl, contentType: ct });
      continue;
    }

    let parsed;
    if (isHtml) {
      parsed = htmlToMarkdown(res.text, finalUrl);
    } else {
      parsed = {
        title: finalParsed ? finalParsed.pathname : finalUrl,
        description: '',
        canonical: finalUrl,
        lang: '',
        markdown: String(res.text || '').trim(),
        links: []
      };
    }

    let title = parsed.title;
    let description = parsed.description;
    let markdown = parsed.markdown;
    const canonical = parsed.canonical || finalUrl;
    const pageLang = parsed.lang || '';

    let piiRedactedCount = 0;
    const piiStats = Object.create(null);

    if (redactPii) {
      const session = new SafeMask.MaskSession({
        lang: piiLang,
        customWords: customRedactTerms
      });
      if (title) {
        const maskedTitle = session.maskText(title);
        title = maskedTitle.maskedText;
        piiRedactedCount += maskedTitle.totalHits;
        mergeStats(piiStats, maskedTitle.stats);
      }
      if (description) {
        const maskedDesc = session.maskText(description);
        description = maskedDesc.maskedText;
        piiRedactedCount += maskedDesc.totalHits;
        mergeStats(piiStats, maskedDesc.stats);
      }
      if (markdown) {
        const maskedBody = session.maskText(markdown);
        markdown = maskedBody.maskedText;
        piiRedactedCount += maskedBody.totalHits;
        mergeStats(piiStats, maskedBody.stats);
      }
    }

    const chunks = chunkMarkdown(markdown, {
      chunkSizeChars,
      chunkOverlapChars,
      estimateTokensFn: estimateTokens
    });
    const pageTokens = estimateTokens(markdown);
    const crawledAt = new Date().toISOString();

    const frontmatterMarkdown = buildFrontmatterMarkdown({
      url: currentUrl,
      finalUrl,
      title,
      description,
      canonical,
      lang: pageLang,
      statusCode: res.status,
      estimatedTokens: pageTokens,
      chunkCount: chunks.length,
      piiRedactedCount,
      crawledAt,
      markdown
    });

    const record = {
      url: currentUrl,
      finalUrl,
      title,
      description,
      canonical,
      statusCode: res.status,
      depth,
      estimatedTokens: pageTokens,
      chunkCount: chunks.length,
      piiRedactedCount,
      piiStats,
      frontmatterMarkdown,
      markdown,
      chunks,
      crawledAt
    };

    await pushData(record);
    corpusSections.push(frontmatterMarkdown);
    pagesCrawled += 1;
    totalChunks += chunks.length;
    totalEstimatedTokens += pageTokens;
    totalPiiRedacted += piiRedactedCount;
    mergeStats(piiStatsTotal, piiStats);

    log.info('Crawled page', {
      index: pagesCrawled,
      url: finalUrl,
      statusCode: res.status,
      estimatedTokens: pageTokens,
      chunkCount: chunks.length,
      piiRedactedCount
    });

    if (depth < maxDepth && Array.isArray(parsed.links)) {
      for (const link of parsed.links) {
        const linkObj = normalizeCrawlUrl(link);
        if (!linkObj) continue;
        if (!shouldEnqueueUrl(linkObj, allowedHosts, sameHostnameOnly, includePathPrefixes, excludePathPrefixes)) {
          continue;
        }
        enqueue(linkObj.toString(), depth + 1);
      }
    }
  }

  const summary = {
    actor: 'ai-rag-markdown-crawler',
    startUrls: seedUrlObjs.map((u) => u.toString()),
    useSitemap,
    sitemapsChecked,
    sitemapUrlsQueued,
    pagesCrawled,
    pagesFailed: failedPages.length,
    skippedByRobots,
    skippedNonHtml,
    totalChunks,
    totalEstimatedTokens,
    totalPiiRedacted,
    piiStatsTotal,
    redactPii,
    piiLang,
    failedUrls: failedPages.slice(0, 50),
    skippedRobotUrls: skippedRobotUrls.slice(0, 50),
    durationMs: Date.now() - startedAt,
    finishedAt: new Date().toISOString()
  };

  const combinedCorpusMarkdown = corpusSections.length > 0
    ? corpusSections.join('\n\n---\n\n')
    : `# RAG Corpus\n\nNo pages were crawled (pagesFailed: ${failedPages.length}, skippedByRobots: ${skippedByRobots}).\n`;

  await setValue('SUMMARY', summary);
  await setValue('RAG_CORPUS.md', combinedCorpusMarkdown, {
    contentType: 'text/markdown; charset=utf-8'
  });

  log.info('Summary written', {
    pagesCrawled,
    pagesFailed: failedPages.length,
    totalChunks,
    totalEstimatedTokens,
    totalPiiRedacted
  });
});
