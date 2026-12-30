/**
 * Technology Stack Fingerprint Rules (44 Rules across 4 Categories)
 * -----------------------------------------------------------------
 * Categories:
 *   - hosting_cdn   (10)
 *   - framework_cms (14)
 *   - payments_mor  (8)
 *   - analytics_crm (12)
 *
 * Payment/MoR and analytics detectors inspect structured HTTP headers,
 * script/iframe/link/form URL attributes, and executable inline <script>
 * blocks — never plain editorial prose — to minimize false positives.
 */

function normalizeHeaders(headers = {}) {
  const out = {};
  if (!headers || typeof headers !== 'object') return out;
  for (const [k, v] of Object.entries(headers)) {
    if (v !== undefined && v !== null) {
      out[String(k).toLowerCase()] = String(v);
    }
  }
  return out;
}

function getAttr(attrStr, attrName) {
  const re = new RegExp(`(?:^|\\s)${attrName}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + '`' + `]+))`, 'i');
  const m = re.exec(attrStr);
  if (!m) return null;
  return (m[1] ?? m[2] ?? m[3] ?? '').trim();
}

function extractHtmlSignals(rawHtml = '') {
  const html = String(rawHtml || '');
  const withoutComments = html.replace(/<!--[\s\S]*?-->/g, ' ');

  const scriptSrcs = [];
  const inlineScripts = [];
  const scriptRe = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = scriptRe.exec(withoutComments)) !== null) {
    const attrs = m[1] || '';
    const body = m[2] || '';
    const src = getAttr(attrs, 'src');
    const type = (getAttr(attrs, 'type') || '').toLowerCase();
    if (src) {
      scriptSrcs.push(src);
    } else if (body.trim()) {
      const isJsonData = type.includes('json');
      if (!isJsonData) {
        inlineScripts.push(body);
      }
    }
  }

  const linkHrefs = [];
  const linkRe = /<link\b([^>]*)>/gi;
  while ((m = linkRe.exec(withoutComments)) !== null) {
    const href = getAttr(m[1] || '', 'href');
    if (href) linkHrefs.push(href);
  }

  const anchorHrefs = [];
  const anchorRe = /<a\b([^>]*)>/gi;
  while ((m = anchorRe.exec(withoutComments)) !== null) {
    const href = getAttr(m[1] || '', 'href');
    if (href) anchorHrefs.push(href);
  }

  const formActions = [];
  const formRe = /<form\b([^>]*)>/gi;
  while ((m = formRe.exec(withoutComments)) !== null) {
    const action = getAttr(m[1] || '', 'action');
    if (action) formActions.push(action);
  }

  const iframeSrcs = [];
  const iframeRe = /<iframe\b([^>]*)>/gi;
  while ((m = iframeRe.exec(withoutComments)) !== null) {
    const src = getAttr(m[1] || '', 'src');
    if (src) iframeSrcs.push(src);
  }

  const metaGenerators = [];
  const metaRe = /<meta\b([^>]*)>/gi;
  while ((m = metaRe.exec(withoutComments)) !== null) {
    const attrs = m[1] || '';
    const name = (getAttr(attrs, 'name') || '').toLowerCase();
    if (name === 'generator') {
      const content = getAttr(attrs, 'content');
      if (content) metaGenerators.push(content);
    }
  }

  // All opening/self-closing tag markup only (excludes visible body prose)
  const tagMarkup = [];
  const strippedScripts = withoutComments.replace(/<script\b([^>]*)>[\s\S]*?<\/script>/gi, '<script $1></script>');
  const strippedStyles = strippedScripts.replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, '');
  const tagRe = /<[a-z][a-z0-9:-]*\b[^>]*>/gi;
  while ((m = tagRe.exec(strippedStyles)) !== null) {
    tagMarkup.push(m[0]);
  }
  const tagsJoined = tagMarkup.join('\n');

  return {
    scriptSrcs,
    inlineScripts,
    linkHrefs,
    anchorHrefs,
    formActions,
    iframeSrcs,
    metaGenerators,
    tagsJoined,
    resourceUrls: [...scriptSrcs, ...linkHrefs, ...iframeSrcs],
    actionUrls: [...anchorHrefs, ...formActions],
    allStructuredUrls: [...scriptSrcs, ...linkHrefs, ...iframeSrcs, ...anchorHrefs, ...formActions]
  };
}

function matchHeader(headers, name, regex) {
  const val = headers[name];
  if (!val) return null;
  if (!regex || regex.test(val)) {
    const preview = val.length > 80 ? `${val.slice(0, 77)}...` : val;
    return regex ? `header: ${name}: ${preview}` : `header: ${name}`;
  }
  return null;
}

function matchUrlList(urls, regex, label) {
  for (const url of urls) {
    if (regex.test(url)) {
      const preview = url.length > 100 ? `${url.slice(0, 97)}...` : url;
      return `${label}: ${preview}`;
    }
  }
  return null;
}

function matchMetaGenerator(metaGenerators, regex) {
  for (const gen of metaGenerators) {
    if (regex.test(gen)) {
      return `meta generator: ${gen}`;
    }
  }
  return null;
}

function matchTags(tagsJoined, regex, label) {
  const m = regex.exec(tagsJoined);
  if (m) {
    const snippet = m[0].length > 80 ? `${m[0].slice(0, 77)}...` : m[0];
    return `${label}: ${snippet}`;
  }
  return null;
}

function matchInlineScripts(inlineScripts, regex, label) {
  for (const script of inlineScripts) {
    const m = regex.exec(script);
    if (m) {
      const snippet = m[0].replace(/\s+/g, ' ').trim();
      return `${label}: ${snippet.length > 80 ? `${snippet.slice(0, 77)}...` : snippet}`;
    }
  }
  return null;
}

/**
 * Rule list exported so tests and documentation can verify exact coverage count.
 */
export const FINGERPRINT_RULES = [
  // -------------------- hosting_cdn (10) --------------------
  {
    name: 'Netlify',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-nf-request-id') ||
      matchHeader(headers, 'x-netlify-cache') ||
      matchHeader(headers, 'server', /^netlify$/i)
  },
  {
    name: 'Vercel',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-vercel-id') ||
      matchHeader(headers, 'x-vercel-cache') ||
      matchHeader(headers, 'server', /^vercel$/i)
  },
  {
    name: 'Cloudflare',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'cf-ray') ||
      matchHeader(headers, 'cf-cache-status') ||
      matchHeader(headers, 'server', /^cloudflare$/i)
  },
  {
    name: 'AWS CloudFront',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-amz-cf-id') ||
      matchHeader(headers, 'x-amz-cf-pop') ||
      matchHeader(headers, 'via', /cloudfront/i)
  },
  {
    name: 'GitHub Pages',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'server', /^github\.com$/i) ||
      (headers['x-github-request-id'] && /github|fastly/i.test(headers['via'] || headers['x-served-by'] || headers['server'] || '')
        ? matchHeader(headers, 'x-github-request-id')
        : null)
  },
  {
    name: 'Fastly',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-fastly-request-id') ||
      matchHeader(headers, 'fastly-io-info') ||
      (headers['x-served-by'] && /^cache-[a-z0-9-]+/i.test(headers['x-served-by']) && /varnish/i.test(headers['via'] || '')
        ? matchHeader(headers, 'x-served-by')
        : null)
  },
  {
    name: 'Fly.io',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'fly-request-id') ||
      matchHeader(headers, 'server', /\bfly\//i)
  },
  {
    name: 'Nginx',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'server', /\bnginx\b/i)
  },
  {
    name: 'Render',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-render-origin-server') ||
      matchHeader(headers, 'rndr-id')
  },
  {
    name: 'Railway',
    category: 'hosting_cdn',
    detect: ({ headers }) =>
      matchHeader(headers, 'x-railway-edge') ||
      matchHeader(headers, 'x-railway-request-id') ||
      matchHeader(headers, 'server', /\brailway\b/i)
  },

  // -------------------- framework_cms (14) --------------------
  {
    name: 'Next.js',
    category: 'framework_cms',
    detect: ({ headers, signals }) =>
      matchHeader(headers, 'x-nextjs-cache') ||
      matchHeader(headers, 'x-nextjs-matched-path') ||
      matchHeader(headers, 'x-powered-by', /next\.js/i) ||
      matchTags(signals.tagsJoined, /\bid=["']__NEXT_DATA__["']/i, 'html') ||
      matchUrlList(signals.scriptSrcs, /\/_next\/static\//i, 'script') ||
      matchUrlList(signals.linkHrefs, /\/_next\/static\//i, 'link') ||
      matchInlineScripts(signals.inlineScripts, /self\.__next_f\.push\s*\(/, 'inline-script')
  },
  {
    name: 'Nuxt',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bnuxt\b/i) ||
      matchTags(signals.tagsJoined, /\bid=["'](?:__nuxt|__NUXT_DATA__)["']/i, 'html') ||
      matchUrlList(signals.scriptSrcs, /\/_nuxt\//i, 'script') ||
      matchUrlList(signals.linkHrefs, /\/_nuxt\//i, 'link') ||
      matchInlineScripts(signals.inlineScripts, /window\.__NUXT__\s*=/, 'inline-script')
  },
  {
    name: 'Astro',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bastro\b/i) ||
      matchTags(signals.tagsJoined, /<astro-island\b/i, 'html') ||
      matchUrlList(signals.resourceUrls, /\/_astro\//i, 'asset')
  },
  {
    name: 'Remix',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchTags(signals.tagsJoined, /\bdata-remix-[a-z-]+/i, 'html') ||
      matchInlineScripts(signals.inlineScripts, /window\.__(?:remixContext|remixManifest)\s*=/, 'inline-script')
  },
  {
    name: 'SvelteKit',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchTags(signals.tagsJoined, /\bdata-sveltekit-[a-z-]+/i, 'html') ||
      matchUrlList(signals.resourceUrls, /\/_app\/immutable\//i, 'asset') ||
      matchInlineScripts(signals.inlineScripts, /__sveltekit_[a-z0-9]+/i, 'inline-script')
  },
  {
    name: 'Gatsby',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bgatsby\b/i) ||
      matchTags(signals.tagsJoined, /\bid=["']___gatsby["']/i, 'html') ||
      matchUrlList(signals.linkHrefs, /\/page-data\/app-data\.json/i, 'link')
  },
  {
    name: 'Angular',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchTags(signals.tagsJoined, /\bng-version=["'][^"']+["']/i, 'html') ||
      matchTags(signals.tagsJoined, /\bng-server-context=["'][^"']+["']/i, 'html') ||
      matchTags(signals.tagsJoined, /<app-root\b/i, 'html')
  },
  {
    name: 'Vue.js',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchTags(signals.tagsJoined, /\bdata-v-[a-f0-9]{6,}\b/i, 'html') ||
      matchTags(signals.tagsJoined, /\bdata-server-rendered=["']true["']/i, 'html') ||
      matchUrlList(signals.scriptSrcs, /(?:^|\/)(?:vue)(?:\.(?:runtime|global|esm-browser|prod|min))*\.js(?:$|\?)|(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/vue(?:@|\/)/i, 'script')
  },
  {
    name: 'React',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchTags(signals.tagsJoined, /\bdata-react(?:root|id)(?:=|[\s>])/i, 'html') ||
      matchUrlList(signals.scriptSrcs, /(?:^|\/)(?:react(?:-dom)?)(?:\.(?:production|development|min))*\.js(?:$|\?)|(?:unpkg\.com|cdn\.jsdelivr\.net\/npm)\/react(?:-dom)?(?:@|\/)/i, 'script')
  },
  {
    name: 'WordPress',
    category: 'framework_cms',
    detect: ({ headers, signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bwordpress\b/i) ||
      matchHeader(headers, 'x-pingback', /xmlrpc\.php/i) ||
      matchUrlList(signals.resourceUrls, /\/wp-(?:content|includes)\//i, 'asset')
  },
  {
    name: 'Shopify',
    category: 'framework_cms',
    detect: ({ headers, signals }) =>
      matchHeader(headers, 'x-shopify-stage') ||
      matchHeader(headers, 'x-shopid') ||
      matchUrlList(signals.resourceUrls, /^(?:https?:)?\/\/cdn\.shopify\.com\//i, 'asset') ||
      matchInlineScripts(signals.inlineScripts, /window\.Shopify\s*=/, 'inline-script')
  },
  {
    name: 'Webflow',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bwebflow\b/i) ||
      matchTags(signals.tagsJoined, /\bdata-wf-(?:site|page)=["'][^"']+["']/i, 'html') ||
      matchUrlList(signals.resourceUrls, /^(?:https?:)?\/\/(?:assets|cdn\.prod)\.website-files\.com\//i, 'asset')
  },
  {
    name: 'Ghost',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bghost\b/i) ||
      matchUrlList(signals.resourceUrls, /\/ghost\/api\/|portal\.min\.js.*ghost/i, 'asset') ||
      matchTags(signals.tagsJoined, /\bdata-ghost(?:-[a-z]+)?=/i, 'html')
  },
  {
    name: 'Hugo',
    category: 'framework_cms',
    detect: ({ signals }) =>
      matchMetaGenerator(signals.metaGenerators, /\bhugo\b/i)
  },

  // -------------------- payments_mor (8) --------------------
  {
    name: 'Stripe',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/js\.stripe\.com\//i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:checkout|buy|billing)\.stripe\.com\//i, 'href') ||
      matchTags(signals.tagsJoined, /<stripe-(?:buy-button|pricing-table)\b/i, 'html')
  },
  {
    name: 'Paddle',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:sandbox-)?cdn\.paddle\.com\//i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:sandbox-)?(?:checkout|buy)\.paddle\.com\//i, 'href') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:www\.)?paddle\.com\/checkout/i, 'href') ||
      matchInlineScripts(signals.inlineScripts, /\bPaddle\.(?:Initialize|Setup|Checkout\.open)\s*\(/, 'inline-script')
  },
  {
    name: 'Creem.io',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:cdn|js)\.creem\.io\//i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:(?:www|checkout)\.)?creem\.io\/(?:payment|checkout|product)/i, 'href') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/checkout\.creem\.io\//i, 'href') ||
      matchInlineScripts(signals.inlineScripts, /https?:\/\/(?:(?:www|checkout)\.)?creem\.io\/(?:payment|checkout)/i, 'inline-script')
  },
  {
    name: 'Lemon Squeezy',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/assets\.lemonsqueezy\.com\/|\/lemon\.js(?:$|\?)/i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:[a-z0-9-]+\.)?lemonsqueezy\.com\/(?:checkout|buy)\b/i, 'href') ||
      matchInlineScripts(signals.inlineScripts, /\bcreateLemonSqueezy\s*\(/, 'inline-script')
  },
  {
    name: 'Gumroad',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:assets\.)?gumroad\.com\/js\/gumroad/i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:[a-z0-9-]+\.)?gumroad\.com\/l\//i, 'href')
  },
  {
    name: 'PayPal',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:www\.)?paypal\.com\/sdk\/js|^(?:https?:)?\/\/(?:www\.)?paypalobjects\.com\//i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/(?:www\.)?paypal\.com\/cgi-bin\/webscr|^(?:https?:)?\/\/(?:www\.)?paypal\.me\//i, 'href') ||
      matchInlineScripts(signals.inlineScripts, /\bpaypal\.Buttons\s*\(/, 'inline-script')
  },
  {
    name: 'Chargebee',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/js\.chargebee\.com\/|^(?:https?:)?\/\/[a-z0-9-]+\.chargebee\.com\/assets\/js/i, 'script') ||
      matchUrlList(signals.actionUrls, /^(?:https?:)?\/\/[a-z0-9-]+\.chargebee\.com\/hosted_pages/i, 'href') ||
      matchTags(signals.tagsJoined, /\bdata-cb-(?:type|item-[0-9]+)=/i, 'html') ||
      matchInlineScripts(signals.inlineScripts, /\bChargebee\.init\s*\(/, 'inline-script')
  },
  {
    name: 'Braintree',
    category: 'payments_mor',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:js|assets|client)\.braintreegateway\.com\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bbraintree\.dropin\.create\s*\(/, 'inline-script')
  },

  // -------------------- analytics_crm (12) --------------------
  {
    name: 'Google Analytics (GA4)',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:www\.)?googletagmanager\.com\/gtag\/js|^(?:https?:)?\/\/(?:www\.)?google-analytics\.com\/(?:analytics|ga)\.js/i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bgtag\s*\(\s*['"]config['"]\s*,\s*['"]G-[A-Z0-9]+['"]/i, 'inline-script')
  },
  {
    name: 'Google Tag Manager',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:www\.)?googletagmanager\.com\/gtm\.js/i, 'script') ||
      matchUrlList(signals.iframeSrcs, /^(?:https?:)?\/\/(?:www\.)?googletagmanager\.com\/ns\.html\?id=GTM-/i, 'iframe') ||
      matchInlineScripts(signals.inlineScripts, /googletagmanager\.com\/gtm\.js/i, 'inline-script')
  },
  {
    name: 'Plausible',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:[a-z0-9-]+\.)*plausible\.io\/js\//i, 'script') ||
      matchTags(signals.tagsJoined, /<script\b[^>]*plausible[^>]*data-domain=/i, 'html')
  },
  {
    name: 'PostHog',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:[a-z0-9-]+\.)*posthog\.com\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bposthog\.init\s*\(/, 'inline-script')
  },
  {
    name: 'Segment',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/cdn\.segment\.(?:com|io)\/analytics\.js/i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /cdn\.segment\.(?:com|io)\/analytics\.js/i, 'inline-script')
  },
  {
    name: 'Mixpanel',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/cdn\.mxpnl\.com\/|^(?:https?:)?\/\/api-js\.mixpanel\.com\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bmixpanel\.init\s*\(/, 'inline-script')
  },
  {
    name: 'HubSpot',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/js(?:-[a-z0-9]+)?\.(?:hs-scripts\.com|hsforms\.net|hs-analytics\.net)\//i, 'script') ||
      matchTags(signals.tagsJoined, /\bid=["']hs-script-loader["']/i, 'html')
  },
  {
    name: 'Intercom',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:widget\.intercom\.io|js\.intercomcdn\.com)\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bwindow\.intercomSettings\s*=/, 'inline-script')
  },
  {
    name: 'Crisp',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/client\.crisp\.chat\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bCRISP_WEBSITE_ID\s*=/, 'inline-script')
  },
  {
    name: 'Zendesk',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:static|ekr)\.zdassets\.com\/|^(?:https?:)?\/\/[a-z0-9-]+\.zendesk\.com\/embeddable/i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bzE\s*\(\s*['"]webWidget/, 'inline-script')
  },
  {
    name: 'Sentry',
    category: 'analytics_crm',
    detect: ({ headers, signals }) =>
      matchHeader(headers, 'sentry-trace') ||
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/(?:browser|js)\.sentry-cdn\.com\//i, 'script') ||
      matchInlineScripts(signals.inlineScripts, /\bSentry\.init\s*\(|ingest(?:\.[a-z]+)?\.sentry\.io/i, 'inline-script')
  },
  {
    name: 'Cloudflare Web Analytics',
    category: 'analytics_crm',
    detect: ({ signals }) =>
      matchUrlList(signals.scriptSrcs, /^(?:https?:)?\/\/static\.cloudflareinsights\.com\/beacon\.min\.js/i, 'script') ||
      matchTags(signals.tagsJoined, /\bdata-cf-beacon=/i, 'html')
  }
];

export function detectTechnologies(rawHeaders = {}, rawHtml = '') {
  const headers = normalizeHeaders(rawHeaders);
  const signals = extractHtmlSignals(rawHtml);

  const technologies = [];
  const byCategory = {
    hosting_cdn: [],
    framework_cms: [],
    payments_mor: [],
    analytics_crm: []
  };

  for (const rule of FINGERPRINT_RULES) {
    const evidence = rule.detect({ headers, signals });
    if (evidence) {
      technologies.push({
        name: rule.name,
        category: rule.category,
        evidence
      });
      if (byCategory[rule.category]) {
        byCategory[rule.category].push(rule.name);
      }
    }
  }

  return {
    technologies,
    techCount: technologies.length,
    technologiesFlat: technologies.map((t) => t.name).join(', '),
    byCategory,
    rulesEvaluated: FINGERPRINT_RULES.length
  };
}

export default {
  FINGERPRINT_RULES,
  detectTechnologies
};
