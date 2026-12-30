/**
 * B2B Website Tech Stack, MoR Compliance & Contact Intel Actor
 * ------------------------------------------------------------
 * Node 22+ ESM, zero third-party dependencies.
 * Reads configuration via Actor dual-runtime (`vendor/actor-runtime.mjs`),
 * enforces SSRF safety and robots.txt compliance, detects 44 technology
 * fingerprints, scores Merchant-of-Record (MoR) onboarding readiness (0-100),
 * and extracts verified public business contacts & social profiles.
 */
import {
  log,
  readInput,
  pushData,
  setValue,
  safeFetch,
  getOriginRobots,
  isAllowedByRobots,
  runActor
} from '../vendor/actor-runtime.mjs';
import { detectTechnologies, FINGERPRINT_RULES } from './fingerprints.mjs';

const DEFAULTS = {
  domains: ['https://xiaofuqi.me'],
  probeStandardPaths: true,
  respectRobotsTxt: true,
  concurrency: 3,
  timeoutMs: 15000,
  _allowLoopbackForTest: false
};

const STANDARD_PROBE_PATHS = {
  terms: ['/legal/terms.html', '/terms'],
  privacy: ['/legal/privacy.html', '/privacy'],
  refund: ['/legal/refund.html', '/refund'],
  contact: ['/contact'],
  securityTxt: ['/.well-known/security.txt'],
  llmsTxt: ['/llms.txt']
};

const BLOCKED_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'domain.com',
  'yourdomain.com',
  'yourcompany.com',
  'company.com',
  'mycompany.com',
  'email.com',
  'test.com',
  'localhost',
  'sentry.io',
  'w3.org',
  'schema.org',
  'wixpress.com',
  'placeholder.com'
]);

const ASSET_EXTENSION_RE = /\.(?:png|jpe?g|gif|svg|webp|avif|ico|bmp|css|js|mjs|cjs|woff2?|ttf|eot|otf|map|json|xml|pdf|mp4|webm|zip|gz)$/i;
const EMAIL_TEXT_RE = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,24}/g;
const EMAIL_STRICT_RE = /^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,24}$/;

const SUPPORT_WIDGET_NAMES = new Set(['Intercom', 'Crisp', 'Zendesk']);

function decodeHtmlEntities(str = '') {
  return String(str)
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = Number.parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    })
    .replace(/&#([0-9]+);/g, (_, dec) => {
      const code = Number.parseInt(dec, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
    });
}

function getAttr(attrStr, attrName) {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
  const m = re.exec(attrStr);
  if (!m) return null;
  return decodeHtmlEntities((m[1] ?? m[2] ?? m[3] ?? '').trim());
}

function normalizeTargetUrl(rawInput) {
  const trimmed = String(rawInput || '').trim();
  if (!trimmed) {
    throw new Error('Empty domain entry');
  }
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(withScheme);
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Unsupported protocol "${parsed.protocol}" in "${trimmed}"`);
  }
  // Keep explicit path/query if supplied; bare origin defaults to trailing slash
  return parsed.toString();
}

function getDomainLabel(urlStr) {
  const u = new URL(urlStr);
  return u.port ? `${u.hostname}:${u.port}` : u.hostname;
}

function isSameSiteHostname(candidateHost, baseHost) {
  const a = candidateHost.toLowerCase().replace(/^www\./, '');
  const b = baseHost.toLowerCase().replace(/^www\./, '');
  return a === b;
}

function extractTitle(html = '') {
  const m = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  if (!m) return '';
  return decodeHtmlEntities(m[1]).replace(/\s+/g, ' ').trim();
}

function extractMetaDescription(html = '') {
  const metaRe = /<meta\b([^>]*)>/gi;
  let m;
  let ogDesc = '';
  while ((m = metaRe.exec(html)) !== null) {
    const attrs = m[1] || '';
    const name = (getAttr(attrs, 'name') || '').toLowerCase();
    const prop = (getAttr(attrs, 'property') || '').toLowerCase();
    const content = getAttr(attrs, 'content');
    if (!content) continue;
    if (name === 'description') {
      return content.replace(/\s+/g, ' ').trim();
    }
    if (!ogDesc && prop === 'og:description') {
      ogDesc = content.replace(/\s+/g, ' ').trim();
    }
  }
  return ogDesc;
}

function extractVisibleText(html = '') {
  return decodeHtmlEntities(
    String(html || '')
      .replace(/<!--[\s\S]*?-->/g, ' ')
      .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractAnchors(html = '', baseUrl = '') {
  const anchors = [];
  const mailtos = [];
  const withoutComments = String(html || '').replace(/<!--[\s\S]*?-->/g, ' ');
  const re = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi;
  let m;
  while ((m = re.exec(withoutComments)) !== null) {
    const rawHref = getAttr(m[1] || '', 'href');
    if (!rawHref) continue;
    const trimmed = rawHref.trim();
    if (/^mailto:/i.test(trimmed)) {
      mailtos.push(trimmed);
      continue;
    }
    if (/^(?:javascript|tel|data|#):/i.test(trimmed) || trimmed.startsWith('#')) {
      continue;
    }
    if (!URL.canParse(trimmed, baseUrl)) {
      continue;
    }
    const resolved = new URL(trimmed, baseUrl).toString();
    const text = decodeHtmlEntities((m[2] || '').replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    anchors.push({ href: resolved, text });
  }
  return { anchors, mailtos };
}

function sanitizeEmail(rawCandidate) {
  let cleaned = String(rawCandidate || '').trim();
  if (/^mailto:/i.test(cleaned)) {
    cleaned = cleaned.slice('mailto:'.length).split('?')[0];
  }
  try {
    cleaned = decodeURIComponent(cleaned);
  } catch (err) {
    log.warn(`Skipped malformed percent-encoded email candidate "${cleaned}": ${err.message}`);
    return null;
  }
  cleaned = cleaned.trim().replace(/^[<("']+|[>),.;:"'\]]+$/g, '').toLowerCase();
  if (!cleaned || !EMAIL_STRICT_RE.test(cleaned)) return null;
  if (ASSET_EXTENSION_RE.test(cleaned)) return null;

  const atIdx = cleaned.lastIndexOf('@');
  if (atIdx <= 0) return null;
  const local = cleaned.slice(0, atIdx);
  const domain = cleaned.slice(atIdx + 1);

  if (local.includes('..') || domain.includes('..') || domain.startsWith('-') || domain.endsWith('-')) {
    return null;
  }
  if (ASSET_EXTENSION_RE.test(local) || /^\d+x\d+$/i.test(local)) {
    return null;
  }
  for (const blocked of BLOCKED_EMAIL_DOMAINS) {
    if (domain === blocked || domain.endsWith(`.${blocked}`)) {
      return null;
    }
  }
  return cleaned;
}

function collectEmailsFromSources(mailtos = [], visibleTexts = [], targetSet = new Set()) {
  for (const rawMailto of mailtos) {
    const body = rawMailto.replace(/^mailto:/i, '').split('?')[0];
    for (const part of body.split(/[,;]/)) {
      const email = sanitizeEmail(part);
      if (email) targetSet.add(email);
    }
  }
  for (const text of visibleTexts) {
    if (!text) continue;
    const matches = text.match(EMAIL_TEXT_RE) || [];
    for (const candidate of matches) {
      const email = sanitizeEmail(candidate);
      if (email) targetSet.add(email);
    }
  }
}

function collectSocialProfiles(anchors = [], socialSets = null) {
  const sets = socialSets || {
    linkedin: new Set(),
    x: new Set(),
    github: new Set(),
    youtube: new Set(),
    discord: new Set()
  };

  for (const { href } of anchors) {
    if (!URL.canParse(href)) continue;
    const u = new URL(href);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    const p = u.pathname;
    const canonical = `${u.origin}${u.pathname.replace(/\/+$/, '')}`;

    if (host === 'linkedin.com' && /^\/(?:company|in|school)\/[^/]+/i.test(p)) {
      sets.linkedin.add(canonical);
    } else if (
      (host === 'x.com' || host === 'twitter.com') &&
      /^\/[A-Za-z0-9_]{1,30}\/?$/.test(p) &&
      !/^\/(?:home|explore|search|intent|share|hashtag|i|login|signup|settings|tos|privacy)\/?$/i.test(p)
    ) {
      sets.x.add(canonical);
    } else if (
      host === 'github.com' &&
      /^\/[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})(?:\/[A-Za-z0-9._-]+)?\/?$/.test(p) &&
      !/^\/(?:features|pricing|login|signup|sponsors|about|topics|explore|marketplace|enterprise|team|collections|security|settings|notifications|orgs)\b/i.test(p)
    ) {
      sets.github.add(canonical);
    } else if (
      (host === 'youtube.com' || host === 'm.youtube.com') &&
      /^\/(?:@[A-Za-z0-9._-]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)/i.test(p)
    ) {
      sets.youtube.add(canonical);
    } else if (
      (host === 'discord.gg' && /^\/[A-Za-z0-9-]+/.test(p)) ||
      (host === 'discord.com' && /^\/invite\/[A-Za-z0-9-]+/i.test(p))
    ) {
      sets.discord.add(canonical);
    }
  }

  return sets;
}

function classifyInternalComplianceLinks(anchors = [], baseUrl = '') {
  const base = new URL(baseUrl);
  const candidates = {
    terms: [],
    privacy: [],
    refund: [],
    contact: [],
    about: [],
    pricing: [],
    support: [],
    securityTxt: [],
    llmsTxt: []
  };

  const pushUnique = (bucket, urlStr) => {
    const clean = urlStr.split('#')[0];
    if (!candidates[bucket].includes(clean)) {
      candidates[bucket].push(clean);
    }
  };

  for (const { href, text } of anchors) {
    if (!URL.canParse(href)) continue;
    const u = new URL(href);
    if (!isSameSiteHostname(u.hostname, base.hostname)) continue;
    const p = u.pathname.toLowerCase();
    const label = String(text || '').toLowerCase();

    if (/\/(?:terms|tos|terms-of-service|terms-of-use|terms-and-conditions)(?:\.html|\/|$)/i.test(p) || /\bterms(?:\s+of\s+(?:service|use)|\s*&\s*conditions)?\b/.test(label)) {
      if (!/privacy|refund|cookie/.test(p)) pushUnique('terms', u.toString());
    }
    if (/\/(?:privacy|privacy-policy)(?:\.html|\/|$)/i.test(p) || /\bprivacy(?:\s+policy)?\b/.test(label)) {
      if (!/terms|refund/.test(p)) pushUnique('privacy', u.toString());
    }
    if (/\/(?:refund|refunds|refund-policy|cancellation|cancellation-policy|return-policy|returns)(?:\.html|\/|$)/i.test(p) || /\b(?:refund|cancellation|return)\s*policy\b/.test(label)) {
      pushUnique('refund', u.toString());
    }
    if (/\/(?:contact|contact-us)(?:\.html|\/|$)/i.test(p) || /\bcontact(?:\s+us)?\b/.test(label)) {
      pushUnique('contact', u.toString());
    }
    if (/\/(?:support|help)(?:\.html|\/|$)/i.test(p) || /\b(?:support|help\s*center)\b/.test(label)) {
      pushUnique('support', u.toString());
    }
    if (/\/(?:about|about-us)(?:\.html|\/|$)/i.test(p) || /\babout(?:\s+us)?\b/.test(label)) {
      pushUnique('about', u.toString());
    }
    if (/\/(?:pricing|plans)(?:\.html|\/|$)/i.test(p) || /\bpricing\b/.test(label)) {
      pushUnique('pricing', u.toString());
    }
    if (p === '/.well-known/security.txt') {
      pushUnique('securityTxt', u.toString());
    }
    if (p === '/llms.txt') {
      pushUnique('llmsTxt', u.toString());
    }
  }

  return candidates;
}

function summarizeSecurityHeaders(headers = {}) {
  const csp = headers['content-security-policy'] || null;
  const xFrameOptions = headers['x-frame-options'] || null;
  const xContentTypeOptions = headers['x-content-type-options'] || null;
  const strictTransportSecurity = headers['strict-transport-security'] || null;

  const corePresent = [];
  if (csp) corePresent.push('content-security-policy');
  if (xFrameOptions) corePresent.push('x-frame-options');
  if (xContentTypeOptions) corePresent.push('x-content-type-options');

  return {
    contentSecurityPolicy: Boolean(csp),
    xFrameOptions: Boolean(xFrameOptions),
    xContentTypeOptions: Boolean(xContentTypeOptions),
    strictTransportSecurity: Boolean(strictTransportSecurity),
    presentCoreHeaders: corePresent,
    presentCoreCount: corePresent.length
  };
}

function buildEmptyRecord(rawTarget, domainLabel, errorMessage, extra = {}) {
  return {
    domain: domainLabel,
    url: rawTarget,
    finalUrl: extra.finalUrl || rawTarget,
    title: '',
    metaDescription: '',
    statusCode: extra.statusCode ?? 0,
    robotsAllowed: extra.robotsAllowed ?? true,
    robotsFound: extra.robotsFound ?? false,
    durationMs: extra.durationMs ?? 0,
    techCount: 0,
    technologiesFlat: '',
    technologies: [],
    technologiesByCategory: {
      hosting_cdn: [],
      framework_cms: [],
      payments_mor: [],
      analytics_crm: []
    },
    morReadinessScore: 0,
    morCompliance: {
      readinessScore: 0,
      checks: {
        httpsEnabled: { passed: false, points: 0, maxPoints: 15 },
        termsOfService: { passed: false, points: 0, maxPoints: 20 },
        privacyPolicy: { passed: false, points: 0, maxPoints: 20 },
        refundPolicy: { passed: false, points: 0, maxPoints: 20 },
        publicContact: { passed: false, points: 0, maxPoints: 15 },
        securityHeaders: { passed: false, points: 0, maxPoints: 10, presentCoreCount: 0, presentCoreHeaders: [] }
      },
      discoveredLegalUrls: {
        terms: null,
        privacy: null,
        refund: null,
        contact: null,
        support: null,
        about: null,
        pricing: null,
        securityTxt: null,
        llmsTxt: null
      },
      missingItems: [errorMessage]
    },
    publicEmails: [],
    socialProfiles: {
      linkedin: [],
      x: [],
      github: [],
      youtube: [],
      discord: []
    },
    securityHeaders: summarizeSecurityHeaders({}),
    error: errorMessage,
    scannedAt: new Date().toISOString()
  };
}

async function scanSingleDomain(rawTarget, options) {
  const startedAt = Date.now();
  const { probeStandardPaths, respectRobotsTxt, timeoutMs, allowLoopback } = options;

  let targetUrl;
  try {
    targetUrl = normalizeTargetUrl(rawTarget);
  } catch (err) {
    return buildEmptyRecord(String(rawTarget || ''), String(rawTarget || ''), `Invalid target URL: ${err.message}`, {
      durationMs: Date.now() - startedAt
    });
  }

  const domainLabel = getDomainLabel(targetUrl);
  let robots = null;

  if (respectRobotsTxt) {
    try {
      robots = await getOriginRobots(targetUrl, {
        allowLoopback,
        timeoutMs: Math.min(timeoutMs, 10000)
      });
    } catch (err) {
      log.warn(`robots.txt safety/fetch error for ${domainLabel}: ${err.message}`);
      return buildEmptyRecord(targetUrl, domainLabel, `Blocked or failed during robots.txt check: ${err.message}`, {
        durationMs: Date.now() - startedAt
      });
    }

    if (!isAllowedByRobots(targetUrl, robots)) {
      log.info(`Skipping ${domainLabel}: disallowed by robots.txt`);
      return buildEmptyRecord(targetUrl, domainLabel, 'Disallowed by robots.txt', {
        robotsAllowed: false,
        robotsFound: Boolean(robots && robots.found),
        durationMs: Date.now() - startedAt
      });
    }
  }

  let homeRes;
  try {
    homeRes = await safeFetch(targetUrl, {
      allowLoopback,
      timeoutMs,
      maxBytes: 2_000_000
    });
  } catch (err) {
    log.warn(`URL safety blocked homepage fetch for ${domainLabel}: ${err.message}`);
    return buildEmptyRecord(targetUrl, domainLabel, `Blocked by URL safety check: ${err.message}`, {
      robotsAllowed: true,
      robotsFound: Boolean(robots && robots.found),
      durationMs: Date.now() - startedAt
    });
  }

  if (!homeRes.ok || homeRes.status === 0) {
    const errText = homeRes.error || `HTTP ${homeRes.status}`;
    log.warn(`Homepage unreachable for ${domainLabel}: ${errText}`);
    return buildEmptyRecord(targetUrl, domainLabel, `Homepage fetch failed: ${errText}`, {
      finalUrl: homeRes.finalUrl || targetUrl,
      statusCode: homeRes.status,
      robotsAllowed: true,
      robotsFound: Boolean(robots && robots.found),
      durationMs: Date.now() - startedAt
    });
  }

  const finalUrl = homeRes.finalUrl || targetUrl;
  const homeOrigin = new URL(finalUrl).origin;
  const homeHtml = homeRes.text || '';
  const homeTrimmed = homeHtml.trim();

  const title = extractTitle(homeHtml);
  const metaDescription = extractMetaDescription(homeHtml);
  const techResult = detectTechnologies(homeRes.headers, homeHtml);
  const securityHeaders = summarizeSecurityHeaders(homeRes.headers);

  const { anchors: homeAnchors, mailtos: homeMailtos } = extractAnchors(homeHtml, finalUrl);
  const homeVisibleText = extractVisibleText(homeHtml);

  const emailSet = new Set();
  collectEmailsFromSources(homeMailtos, [homeVisibleText], emailSet);
  const socialSets = collectSocialProfiles(homeAnchors);

  const linkCandidates = classifyInternalComplianceLinks(homeAnchors, finalUrl);
  const discoveredLegalUrls = {
    terms: null,
    privacy: null,
    refund: null,
    contact: null,
    support: null,
    about: null,
    pricing: null,
    securityTxt: null,
    llmsTxt: null
  };

  const fetchedCache = new Map();
  fetchedCache.set(finalUrl.split('#')[0], homeRes);

  const fetchCandidate = async (candidateUrl, { requireNonHtml = false } = {}) => {
    const cleanUrl = candidateUrl.split('#')[0];
    if (fetchedCache.has(cleanUrl)) {
      const cached = fetchedCache.get(cleanUrl);
      const isOk = cached && cached.ok && cached.status === 200 && (cached.text || '').trim().length > 0;
      if (isOk && requireNonHtml && /text\/html/i.test(cached.contentType || '')) return null;
      return isOk ? cached : null;
    }

    if (respectRobotsTxt && robots && !isAllowedByRobots(cleanUrl, robots)) {
      fetchedCache.set(cleanUrl, null);
      return null;
    }

    let res;
    try {
      res = await safeFetch(cleanUrl, {
        allowLoopback,
        timeoutMs: Math.min(timeoutMs, 10000),
        maxBytes: 512_000
      });
    } catch (err) {
      log.warn(`Skipped candidate path ${cleanUrl}: ${err.message}`);
      fetchedCache.set(cleanUrl, null);
      return null;
    }
    fetchedCache.set(cleanUrl, res);

    if (!res.ok || res.status !== 200) return null;
    const bodyTrimmed = (res.text || '').trim();
    if (!bodyTrimmed) return null;

    if (requireNonHtml && /text\/html/i.test(res.contentType || '')) {
      return null;
    }

    // Reject SPA catch-all fallbacks returning the exact homepage HTML for another path
    const candPath = new URL(cleanUrl).pathname;
    const homePath = new URL(finalUrl).pathname;
    if (candPath !== homePath && homeTrimmed.length > 200 && bodyTrimmed === homeTrimmed) {
      return null;
    }
    return res;
  };

  // Resolve homepage-discovered compliance/contact links (verify HTTP 200 reachability)
  const checkCategories = ['terms', 'privacy', 'refund', 'contact', 'support', 'about', 'pricing'];
  for (const cat of checkCategories) {
    const list = linkCandidates[cat].slice(0, 2);
    for (const url of list) {
      const res = await fetchCandidate(url);
      if (res) {
        discoveredLegalUrls[cat] = res.finalUrl || url;
        if (cat === 'contact' || cat === 'support') {
          const { anchors: cAnchors, mailtos: cMailtos } = extractAnchors(res.text, res.finalUrl || url);
          collectEmailsFromSources(cMailtos, [extractVisibleText(res.text)], emailSet);
          collectSocialProfiles(cAnchors, socialSets);
        } else if (cat === 'terms' || cat === 'privacy' || cat === 'refund') {
          // Only pick up explicit mailto: links on legal pages to avoid third-party prose noise
          const { mailtos: lMailtos } = extractAnchors(res.text, res.finalUrl || url);
          collectEmailsFromSources(lMailtos, [], emailSet);
        }
        break;
      }
    }
  }

  for (const cat of ['securityTxt', 'llmsTxt']) {
    const list = linkCandidates[cat].slice(0, 1);
    for (const url of list) {
      const res = await fetchCandidate(url, { requireNonHtml: true });
      if (res) {
        discoveredLegalUrls[cat] = res.finalUrl || url;
        if (cat === 'securityTxt') {
          const contactLines = (res.text || '')
            .split(/\r?\n/)
            .filter((l) => /^contact\s*:/i.test(l.trim()))
            .map((l) => l.replace(/^contact\s*:/i, '').trim());
          collectEmailsFromSources(
            contactLines.filter((c) => /^mailto:/i.test(c)),
            contactLines.filter((c) => !/^mailto:/i.test(c)),
            emailSet
          );
        }
        break;
      }
    }
  }

  // Probe standard paths if not yet discovered and probeStandardPaths is enabled
  if (probeStandardPaths) {
    for (const [cat, paths] of Object.entries(STANDARD_PROBE_PATHS)) {
      if (discoveredLegalUrls[cat]) continue;
      const requireNonHtml = cat === 'securityTxt' || cat === 'llmsTxt';
      for (const relPath of paths) {
        const probeUrl = `${homeOrigin}${relPath}`;
        const res = await fetchCandidate(probeUrl, { requireNonHtml });
        if (res) {
          discoveredLegalUrls[cat] = res.finalUrl || probeUrl;
          if (cat === 'contact') {
            const { anchors: cAnchors, mailtos: cMailtos } = extractAnchors(res.text, res.finalUrl || probeUrl);
            collectEmailsFromSources(cMailtos, [extractVisibleText(res.text)], emailSet);
            collectSocialProfiles(cAnchors, socialSets);
          } else if (cat === 'terms' || cat === 'privacy' || cat === 'refund') {
            const { mailtos: lMailtos } = extractAnchors(res.text, res.finalUrl || probeUrl);
            collectEmailsFromSources(lMailtos, [], emailSet);
          } else if (cat === 'securityTxt') {
            const contactLines = (res.text || '')
              .split(/\r?\n/)
              .filter((l) => /^contact\s*:/i.test(l.trim()))
              .map((l) => l.replace(/^contact\s*:/i, '').trim());
            collectEmailsFromSources(
              contactLines.filter((c) => /^mailto:/i.test(c)),
              contactLines.filter((c) => !/^mailto:/i.test(c)),
              emailSet
            );
          }
          break;
        }
      }
    }
  }

  const publicEmails = Array.from(emailSet).sort();
  const socialProfiles = {
    linkedin: Array.from(socialSets.linkedin).sort(),
    x: Array.from(socialSets.x).sort(),
    github: Array.from(socialSets.github).sort(),
    youtube: Array.from(socialSets.youtube).sort(),
    discord: Array.from(socialSets.discord).sort()
  };

  // MoR / SaaS Onboarding Readiness Scoring (0-100)
  const hasSupportWidget = techResult.technologies.some((t) => SUPPORT_WIDGET_NAMES.has(t.name));
  const httpsPassed = finalUrl.startsWith('https://');
  const termsPassed = Boolean(discoveredLegalUrls.terms);
  const privacyPassed = Boolean(discoveredLegalUrls.privacy);
  const refundPassed = Boolean(discoveredLegalUrls.refund);
  const contactPassed =
    publicEmails.length > 0 ||
    Boolean(discoveredLegalUrls.contact) ||
    Boolean(discoveredLegalUrls.support) ||
    hasSupportWidget;
  const secHeadersPassed = securityHeaders.presentCoreCount >= 2;

  const checks = {
    httpsEnabled: { passed: httpsPassed, points: httpsPassed ? 15 : 0, maxPoints: 15 },
    termsOfService: { passed: termsPassed, points: termsPassed ? 20 : 0, maxPoints: 20 },
    privacyPolicy: { passed: privacyPassed, points: privacyPassed ? 20 : 0, maxPoints: 20 },
    refundPolicy: { passed: refundPassed, points: refundPassed ? 20 : 0, maxPoints: 20 },
    publicContact: { passed: contactPassed, points: contactPassed ? 15 : 0, maxPoints: 15 },
    securityHeaders: {
      passed: secHeadersPassed,
      points: secHeadersPassed ? 10 : 0,
      maxPoints: 10,
      presentCoreCount: securityHeaders.presentCoreCount,
      presentCoreHeaders: securityHeaders.presentCoreHeaders
    }
  };

  const readinessScore =
    checks.httpsEnabled.points +
    checks.termsOfService.points +
    checks.privacyPolicy.points +
    checks.refundPolicy.points +
    checks.publicContact.points +
    checks.securityHeaders.points;

  const missingItems = [];
  if (!httpsPassed) missingItems.push('HTTPS not enabled on final URL');
  if (!termsPassed) missingItems.push('Terms of Service page not found or unreachable');
  if (!privacyPassed) missingItems.push('Privacy Policy page not found or unreachable');
  if (!refundPassed) missingItems.push('Refund / Cancellation Policy page not found or unreachable');
  if (!contactPassed) missingItems.push('No public business email, /contact page, or live support channel found');
  if (!secHeadersPassed) {
    missingItems.push(
      `Fewer than 2 core security headers present (CSP / X-Frame-Options / X-Content-Type-Options; found ${securityHeaders.presentCoreCount})`
    );
  }

  return {
    domain: getDomainLabel(finalUrl),
    url: targetUrl,
    finalUrl,
    title,
    metaDescription,
    statusCode: homeRes.status,
    robotsAllowed: true,
    robotsFound: Boolean(robots && robots.found),
    durationMs: Date.now() - startedAt,
    techCount: techResult.techCount,
    technologiesFlat: techResult.technologiesFlat,
    technologies: techResult.technologies,
    technologiesByCategory: techResult.byCategory,
    morReadinessScore: readinessScore,
    morCompliance: {
      readinessScore,
      checks,
      discoveredLegalUrls,
      missingItems
    },
    publicEmails,
    socialProfiles,
    securityHeaders,
    error: null,
    scannedAt: new Date().toISOString()
  };
}

runActor('b2b-domain-tech-compliance-intel', async () => {
  const startedAt = Date.now();
  const input = await readInput(DEFAULTS, process.argv);

  const rawDomains = Array.isArray(input.domains) ? input.domains : DEFAULTS.domains;
  const dedupedTargets = [];
  const seenKeys = new Set();
  for (const entry of rawDomains) {
    const trimmed = String(entry || '').trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seenKeys.has(key)) continue;
    seenKeys.add(key);
    dedupedTargets.push(trimmed);
  }

  if (dedupedTargets.length === 0) {
    throw new Error('Input "domains" must contain at least one non-empty domain or URL');
  }

  const probeStandardPaths = input.probeStandardPaths !== false;
  const respectRobotsTxt = input.respectRobotsTxt !== false;
  const concurrencyRaw = Number.parseInt(input.concurrency, 10);
  const concurrency = Number.isFinite(concurrencyRaw)
    ? Math.max(1, Math.min(10, concurrencyRaw))
    : DEFAULTS.concurrency;
  const timeoutRaw = Number.parseInt(input.timeoutMs, 10);
  const timeoutMs = Number.isFinite(timeoutRaw)
    ? Math.max(1000, Math.min(60000, timeoutRaw))
    : DEFAULTS.timeoutMs;
  const allowLoopback = Boolean(input._allowLoopbackForTest);

  log.info('Configuration loaded', {
    domainsCount: dedupedTargets.length,
    probeStandardPaths,
    respectRobotsTxt,
    concurrency,
    timeoutMs,
    fingerprintRules: FINGERPRINT_RULES.length,
    allowLoopback
  });

  const results = new Array(dedupedTargets.length);
  let nextIndex = 0;

  const workerCount = Math.min(concurrency, dedupedTargets.length);
  const workers = Array.from({ length: workerCount }, async () => {
    while (true) {
      const idx = nextIndex;
      nextIndex += 1;
      if (idx >= dedupedTargets.length) return;
      const target = dedupedTargets[idx];
      log.info(`Scanning [${idx + 1}/${dedupedTargets.length}]: ${target}`);
      try {
        results[idx] = await scanSingleDomain(target, {
          probeStandardPaths,
          respectRobotsTxt,
          timeoutMs,
          allowLoopback
        });
      } catch (err) {
        log.error(`Unexpected error scanning "${target}": ${err.message}`);
        results[idx] = buildEmptyRecord(target, target, `Unexpected scan error: ${err.message}`);
      }
    }
  });

  await Promise.all(workers);

  await pushData(results);

  const succeeded = results.filter((r) => !r.error);
  const blockedByRobots = results.filter((r) => r.robotsAllowed === false);
  const failed = results.filter((r) => r.error && r.robotsAllowed !== false);

  const techFreq = {};
  for (const row of succeeded) {
    for (const tech of row.technologies) {
      techFreq[tech.name] = (techFreq[tech.name] || 0) + 1;
    }
  }
  const topTechnologies = Object.entries(techFreq)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 15)
    .map(([name, count]) => ({ name, count }));

  const avgMorReadinessScore = succeeded.length > 0
    ? Math.round((succeeded.reduce((acc, r) => acc + r.morReadinessScore, 0) / succeeded.length) * 10) / 10
    : 0;
  const avgTechCount = succeeded.length > 0
    ? Math.round((succeeded.reduce((acc, r) => acc + r.techCount, 0) / succeeded.length) * 10) / 10
    : 0;
  const totalEmailsFound = results.reduce((acc, r) => acc + r.publicEmails.length, 0);

  const summary = {
    actor: 'b2b-domain-tech-compliance-intel',
    totalDomains: results.length,
    succeeded: succeeded.length,
    failed: failed.length,
    blockedByRobots: blockedByRobots.length,
    avgMorReadinessScore,
    avgTechCount,
    totalEmailsFound,
    topTechnologies,
    fingerprintRulesCount: FINGERPRINT_RULES.length,
    respectRobotsTxt,
    probeStandardPaths,
    durationMs: Date.now() - startedAt,
    generatedAt: new Date().toISOString()
  };

  await setValue('SUMMARY', summary);
  log.info('Run summary written to SUMMARY record', summary);

  return summary;
});
