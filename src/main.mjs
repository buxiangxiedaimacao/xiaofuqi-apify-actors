/**
 * Apify Actor: GEO AI-Search Readiness Auditor & Auto llms.txt Builder
 * --------------------------------------------------------------------
 * Audits a target website for Generative Engine Optimization (GEO):
 *   - robots.txt directives for 8 major AI search & training crawlers
 *   - /llms.txt and /llms-full.txt spec validation (detecting SPA HTML fallbacks)
 *   - Sitemap XML discovery (<urlset> & <sitemapindex>) & stratified path sampling
 *   - Per-page HTML metadata, OpenGraph, JSON-LD @type parsing, signal-to-noise & tokens
 *   - Site-level GEO score, actionable fixes, and deployable GENERATED_LLMS.txt
 */
import {
  log,
  readInput,
  pushData,
  setValue,
  safeFetch,
  parseRobotsTxt,
  isAllowedByRobots,
  getOriginRobots,
  estimateTokens,
  runActor
} from '../vendor/actor-runtime.mjs';
import {
  auditAiBotsRobots,
  validateLlmsTxt,
  extractSitemapUrls,
  sampleSitemapUrls,
  auditPageHtml,
  computeSiteGeoScore,
  synthesizeLlmsTxt,
  normalizeUrlKey,
  normalizePathKey
} from './geo-analyzer.mjs';

const ACTOR_NAME = 'geo-llms-txt-seo-auditor';

const DEFAULT_INPUT = {
  siteUrl: 'https://xiaofuqi.me/',
  maxSamplePages: 8,
  generateLlmsTxt: true,
  respectRobotsTxt: true,
  timeoutMs: 15000,
  _allowLoopbackForTest: false
};

function clampInt(val, min, max, fallback) {
  const num = Number.parseInt(val, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

async function discoverSitemapUrls(origin, robotsSitemaps, fetchOptions) {
  const candidates = [];
  const seenCandidates = new Set();
  const sources = [];

  const addCandidate = (candidateUrl) => {
    if (!candidateUrl || !URL.canParse(candidateUrl)) {
      sources.push({ url: String(candidateUrl || ''), status: 0, found: false, error: 'Malformed sitemap URL in robots.txt' });
      return;
    }
    const u = new URL(candidateUrl);
    if (u.origin.toLowerCase() !== origin.toLowerCase()) {
      sources.push({
        url: u.toString(),
        status: 0,
        found: false,
        skippedCrossOrigin: true,
        error: `Skipped cross-origin sitemap declared in robots.txt (${u.origin} != ${origin})`
      });
      return;
    }
    const key = u.toString();
    if (seenCandidates.has(key)) return;
    seenCandidates.add(key);
    candidates.push(key);
  };

  for (const sm of robotsSitemaps || []) {
    addCandidate(sm);
  }
  addCandidate(`${origin}/sitemap.xml`);

  const allUrls = [];
  const seenUrls = new Set();
  let found = false;
  let isIndex = false;
  let originMismatch = null;
  let canonicalOrigin = origin;

  const pushUniqueUrls = (urls) => {
    for (const u of urls) {
      if (!URL.canParse(u)) continue;
      const key = normalizeUrlKey(u);
      if (seenUrls.has(key)) continue;
      seenUrls.add(key);
      allUrls.push(u);
    }
  };

  const mapToAuditedOrigin = (rawUrl) => {
    const u = new URL(rawUrl);
    return `${origin}${u.pathname}${u.search}`;
  };

  for (const candidateUrl of candidates) {
    const res = await safeFetch(candidateUrl, {
      ...fetchOptions,
      maxBytes: 5_000_000,
      accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5'
    });
    if (!res.ok || res.status !== 200) {
      sources.push({ url: candidateUrl, status: res.status, found: false, error: res.error || null });
      continue;
    }

    const ct = (res.contentType || '').toLowerCase();
    const looksLikeXml = /<(?:urlset|sitemapindex)\b/i.test(res.text.slice(0, 1024));
    if (!looksLikeXml && ct.includes('text/html')) {
      sources.push({
        url: candidateUrl,
        status: res.status,
        found: false,
        error: `HTTP 200 returned HTML (${res.contentType}) instead of XML sitemap`
      });
      continue;
    }
    if (!looksLikeXml) {
      sources.push({
        url: candidateUrl,
        status: res.status,
        found: false,
        error: 'Response body does not contain <urlset> or <sitemapindex>'
      });
      continue;
    }

    found = true;
    const parsed = extractSitemapUrls(res.text, origin);
    if (parsed.originMismatch) {
      originMismatch = parsed.originMismatch;
      canonicalOrigin = parsed.canonicalOrigin;
    }
    if (parsed.isIndex) {
      isIndex = true;
      sources.push({
        url: candidateUrl,
        status: res.status,
        found: true,
        isIndex: true,
        childCount: parsed.childSitemaps.length,
        canonicalOrigin: parsed.canonicalOrigin
      });
      const children = parsed.childSitemaps.slice(0, 10);
      for (const childUrl of children) {
        const fetchChildUrl = parsed.originMismatch ? mapToAuditedOrigin(childUrl) : childUrl;
        const childRes = await safeFetch(fetchChildUrl, {
          ...fetchOptions,
          maxBytes: 5_000_000,
          accept: 'application/xml,text/xml;q=0.9,*/*;q=0.5'
        });
        if (!childRes.ok || childRes.status !== 200) {
          sources.push({ url: fetchChildUrl, canonicalUrl: childUrl, status: childRes.status, found: false, error: childRes.error || null });
          continue;
        }
        const childParsed = extractSitemapUrls(childRes.text, origin);
        if (childParsed.originMismatch && !originMismatch) {
          originMismatch = childParsed.originMismatch;
          canonicalOrigin = childParsed.canonicalOrigin;
        }
        pushUniqueUrls(childParsed.urls);
        sources.push({
          url: fetchChildUrl,
          canonicalUrl: childUrl !== fetchChildUrl ? childUrl : undefined,
          status: childRes.status,
          found: true,
          urlCount: childParsed.urls.length
        });
      }
    } else {
      pushUniqueUrls(parsed.urls);
      sources.push({
        url: candidateUrl,
        status: res.status,
        found: true,
        urlCount: parsed.urls.length,
        canonicalOrigin: parsed.canonicalOrigin
      });
    }

    if (allUrls.length > 0) break;
  }

  return {
    found,
    isIndex,
    sources,
    canonicalOrigin,
    originMismatch,
    urls: allUrls.slice(0, 5000)
  };
}

function buildSkippedRecord(url) {
  const issue = 'Skipped: disallowed by robots.txt for generic crawler';
  return {
    url,
    finalUrl: url,
    recordType: 'PAGE_AUDIT',
    status: 0,
    isHtml: false,
    skippedByRobots: true,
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
    rawBytes: 0,
    visibleTextBytes: 0,
    signalToNoisePct: 0,
    estimatedTokens: 0,
    pageGeoScore: 0,
    error: null,
    issues: [issue],
    issuesFlat: issue
  };
}

function pickSiteMeta(origin, targetUrl, homeAudit) {
  const hostname = new URL(origin).hostname;
  const brandCandidate = (homeAudit && Array.isArray(homeAudit.brandCandidates) && homeAudit.brandCandidates.length > 0)
    ? homeAudit.brandCandidates[0]
    : null;
  const brandName = (brandCandidate && brandCandidate.name)
    || (homeAudit && homeAudit.openGraph && homeAudit.openGraph['og:site_name'])
    || (homeAudit && homeAudit.title)
    || hostname;
  const summary = (brandCandidate && brandCandidate.description)
    || (homeAudit && homeAudit.metaDescription)
    || (homeAudit && homeAudit.openGraph && homeAudit.openGraph['og:description'])
    || `Public web pages and resources audited at ${origin}/`;

  return {
    origin,
    siteUrl: targetUrl,
    brandName,
    title: (homeAudit && homeAudit.title) || hostname,
    summary
  };
}

await runActor(ACTOR_NAME, async () => {
  const input = await readInput(DEFAULT_INPUT, process.argv);

  const rawSiteUrl = typeof input.siteUrl === 'string' ? input.siteUrl.trim() : '';
  if (!rawSiteUrl) {
    throw new Error('Input "siteUrl" is required and must be a non-empty http/https URL.');
  }

  let parsedSiteUrl;
  try {
    parsedSiteUrl = new URL(rawSiteUrl);
  } catch (err) {
    throw new Error(`Invalid input "siteUrl" (${rawSiteUrl}): ${err.message}`);
  }
  if (parsedSiteUrl.protocol !== 'http:' && parsedSiteUrl.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsedSiteUrl.protocol}" in siteUrl.`);
  }

  const origin = parsedSiteUrl.origin;
  const homeUrl = `${origin}/`;
  const targetStartUrl = parsedSiteUrl.toString();
  const maxSamplePages = clampInt(input.maxSamplePages, 1, 50, DEFAULT_INPUT.maxSamplePages);
  const timeoutMs = clampInt(input.timeoutMs, 1000, 60000, DEFAULT_INPUT.timeoutMs);
  const generateLlmsTxt = Boolean(input.generateLlmsTxt);
  const respectRobotsTxt = input.respectRobotsTxt !== false;
  const allowLoopback = Boolean(input._allowLoopbackForTest);

  const fetchOptions = { timeoutMs, allowLoopback };

  log.info('Auditing robots.txt and AI bot access', { origin, maxSamplePages, respectRobotsTxt, generateLlmsTxt });

  // 1. robots.txt & AI bot matrix
  const originRobots = await getOriginRobots(homeUrl, fetchOptions);
  const parsedRobots = originRobots.found
    ? { ...parseRobotsTxt(originRobots.raw), status: originRobots.status, found: true, url: originRobots.url }
    : originRobots;
  const aiBots = auditAiBotsRobots(homeUrl, parsedRobots);

  log.info('AI bot robots.txt matrix complete', {
    robotsFound: aiBots.robotsFound,
    allowedCount: aiBots.allowedCount,
    totalBots: aiBots.totalBots,
    blockedBots: aiBots.blockedBots
  });

  // 2. /llms.txt and /llms-full.txt checks
  const [llmsTxtRes, llmsFullTxtRes] = await Promise.all([
    safeFetch(`${origin}/llms.txt`, { ...fetchOptions, maxBytes: 1_000_000, accept: 'text/plain,text/markdown;q=0.9,*/*;q=0.5' }),
    safeFetch(`${origin}/llms-full.txt`, { ...fetchOptions, maxBytes: 2_000_000, accept: 'text/plain,text/markdown;q=0.9,*/*;q=0.5' })
  ]);
  const llmsTxt = validateLlmsTxt(llmsTxtRes, '/llms.txt');
  const llmsFullTxt = validateLlmsTxt(llmsFullTxtRes, '/llms-full.txt');

  log.info('llms.txt validation complete', {
    llmsTxtExists: llmsTxt.exists,
    llmsTxtIsHtmlFallback: llmsTxt.isHtmlFallback,
    llmsTxtValid: llmsTxt.valid,
    llmsFullTxtExists: llmsFullTxt.exists,
    llmsFullTxtIsHtmlFallback: llmsFullTxt.isHtmlFallback
  });

  // 3. Sitemap discovery & stratified sampling
  const sitemap = await discoverSitemapUrls(origin, aiBots.sitemapsDeclared, fetchOptions);
  const matchByPath = Boolean(sitemap.originMismatch);
  const excludeKeys = new Set([matchByPath ? normalizePathKey(homeUrl) : normalizeUrlKey(homeUrl)]);
  if (normalizeUrlKey(targetStartUrl) !== normalizeUrlKey(homeUrl)) {
    excludeKeys.add(matchByPath ? normalizePathKey(targetStartUrl) : normalizeUrlKey(targetStartUrl));
  }
  const sampledCanonicalUrls = sampleSitemapUrls(sitemap.urls, maxSamplePages, excludeKeys, { matchByPath });

  // Fetch sampled pages strictly from audited `origin` (never cross-origin crawling)
  const pageTargets = [{ fetchUrl: homeUrl, sitemapUrl: null }];
  if (normalizeUrlKey(targetStartUrl) !== normalizeUrlKey(homeUrl)) {
    pageTargets.push({ fetchUrl: targetStartUrl, sitemapUrl: null });
  }
  for (const smUrl of sampledCanonicalUrls) {
    const u = new URL(smUrl);
    const fetchUrl = u.origin.toLowerCase() === origin.toLowerCase()
      ? smUrl
      : `${origin}${u.pathname}${u.search}`;
    pageTargets.push({ fetchUrl, sitemapUrl: fetchUrl !== smUrl ? smUrl : null });
  }

  log.info('Sitemap discovery complete', {
    sitemapFound: sitemap.found,
    isIndex: sitemap.isIndex,
    canonicalOrigin: sitemap.canonicalOrigin,
    originMismatch: Boolean(sitemap.originMismatch),
    totalUrls: sitemap.urls.length,
    sampledCount: sampledCanonicalUrls.length,
    pagesToAuditCount: pageTargets.length
  });

  // 4. Page audits
  const auditedPages = [];
  for (const target of pageTargets) {
    const pageUrl = target.fetchUrl;
    if (respectRobotsTxt && !isAllowedByRobots(pageUrl, parsedRobots)) {
      log.warn('Skipping URL disallowed by robots.txt', { url: pageUrl });
      const skipped = buildSkippedRecord(pageUrl);
      if (target.sitemapUrl) skipped.sitemapUrl = target.sitemapUrl;
      auditedPages.push(skipped);
      continue;
    }

    const res = await safeFetch(pageUrl, {
      ...fetchOptions,
      maxBytes: 2_500_000,
      accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.5'
    });
    const audit = auditPageHtml(pageUrl, res);
    if (target.sitemapUrl) audit.sitemapUrl = target.sitemapUrl;
    auditedPages.push(audit);
    log.info('Audited page', {
      url: pageUrl,
      status: audit.status,
      pageGeoScore: audit.pageGeoScore,
      jsonLdTypes: audit.jsonLdTypes,
      signalToNoisePct: audit.signalToNoisePct,
      estimatedTokens: audit.estimatedTokens
    });
  }

  // 5. Site-level score & summary aggregation
  const scoring = computeSiteGeoScore({
    aiBots,
    llmsTxt,
    llmsFullTxt,
    sitemapFound: sitemap.found,
    sitemapUrlCount: sitemap.urls.length,
    sitemapOriginMismatch: sitemap.originMismatch,
    auditedPages
  });

  const htmlPages = auditedPages.filter((p) => p.isHtml && !p.skippedByRobots);
  const failedPages = auditedPages.filter((p) => !p.skippedByRobots && (!p.isHtml || p.status >= 400 || p.status === 0));
  const skippedPages = auditedPages.filter((p) => p.skippedByRobots);
  const unionJsonLdTypes = Array.from(new Set(htmlPages.flatMap((p) => p.jsonLdTypes)));
  const totalEstimatedTokens = htmlPages.reduce((sum, p) => sum + p.estimatedTokens, 0);
  const avgSignalToNoisePct = htmlPages.length > 0
    ? Number((htmlPages.reduce((sum, p) => sum + p.signalToNoisePct, 0) / htmlPages.length).toFixed(2))
    : 0;

  const homeAudit = auditedPages.find((p) => normalizeUrlKey(p.url) === normalizeUrlKey(homeUrl)) || auditedPages[0] || null;
  const siteMeta = {
    ...pickSiteMeta(origin, targetStartUrl, homeAudit),
    canonicalOrigin: sitemap.canonicalOrigin
  };

  // 6. Optional llms.txt synthesis
  let generatedLlmsMeta = {
    generated: false,
    key: null,
    bytes: 0,
    estimatedTokens: 0
  };
  if (generateLlmsTxt) {
    const synthesized = synthesizeLlmsTxt(siteMeta, auditedPages, sitemap.urls);
    await setValue('GENERATED_LLMS.txt', synthesized, { contentType: 'text/markdown; charset=utf-8' });
    generatedLlmsMeta = {
      generated: true,
      key: 'GENERATED_LLMS.txt',
      bytes: Buffer.byteLength(synthesized, 'utf8'),
      estimatedTokens: estimateTokens(synthesized)
    };
    log.info('Generated deployable llms.txt', generatedLlmsMeta);
  }

  const siteSummary = {
    url: homeUrl,
    siteUrl: targetStartUrl,
    recordType: 'SITE_SUMMARY',
    auditedAt: new Date().toISOString(),
    title: siteMeta.brandName,
    siteGeoScore: scoring.siteGeoScore,
    pageGeoScore: scoring.siteGeoScore,
    grade: scoring.grade,
    scoreBreakdown: scoring.scoreBreakdown,
    jsonLdTypes: unionJsonLdTypes,
    signalToNoisePct: avgSignalToNoisePct,
    estimatedTokens: totalEstimatedTokens,
    robotsTxt: {
      url: originRobots.url,
      found: aiBots.robotsFound,
      status: aiBots.robotsStatus,
      aiBots
    },
    llmsTxt,
    llmsFullTxt,
    sitemap: {
      found: sitemap.found,
      isIndex: sitemap.isIndex,
      canonicalOrigin: sitemap.canonicalOrigin,
      originMismatch: sitemap.originMismatch,
      sources: sitemap.sources,
      totalUrls: sitemap.urls.length,
      sampledUrlCount: sampledCanonicalUrls.length,
      sampleUrls: sampledCanonicalUrls
    },
    pages: {
      requestedSampleLimit: maxSamplePages,
      auditedCount: auditedPages.length,
      fetchedHtmlCount: htmlPages.length,
      failedOrNonHtmlCount: failedPages.length,
      skippedByRobotsCount: skippedPages.length,
      avgPageGeoScore: scoring.avgPageGeoScore,
      totalEstimatedTokens,
      avgSignalToNoisePct
    },
    recommendations: scoring.recommendations,
    issuesFlat: scoring.recommendations.join('; '),
    generatedLlmsTxt: generatedLlmsMeta
  };

  // Strip internal brandCandidates field from Dataset page records
  const datasetPageRecords = auditedPages.map(({ brandCandidates, ...publicFields }) => publicFields);

  await setValue('SUMMARY', siteSummary);
  await pushData([siteSummary, ...datasetPageRecords]);

  log.info('Saved SUMMARY and Dataset records', {
    siteGeoScore: siteSummary.siteGeoScore,
    grade: siteSummary.grade,
    sitemapTotalUrls: sitemap.urls.length,
    jsonLdTypes: unionJsonLdTypes,
    datasetRecordCount: 1 + datasetPageRecords.length
  });
});
