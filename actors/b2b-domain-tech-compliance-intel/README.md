# B2B Website Tech Stack, MoR Compliance & Contact Intel

Batch-enriches company domains with **44 technology fingerprints**, **Merchant-of-Record (MoR) onboarding readiness scores (0–100)**, **reachable legal/compliance URLs**, **verified public business emails**, and **official social profiles** — with zero third-party dependencies, built-in SSRF protection, and `robots.txt` compliance enabled by default.

Part of the [XiaoFuQi Automation Suite](https://xiaofuqi.me/actors/).

## Key Use Cases

- **Merchant-of-Record (MoR) Pre-Flight Compliance Audits**: Before submitting a SaaS site to Stripe, Paddle, Creem.io, or Lemon Squeezy review, score your domain (0–100) across HTTPS, reachable Terms/Privacy/Refund policies, public contact channels, and core HTTP security headers — with an explicit `missingItems` checklist.
- **B2B Lead Enrichment & Agency Prospecting**: Turn a domain list into structured CRM-ready records containing hosting/CDN providers, frontend frameworks, payment processors, analytics/CRM tags, emails, and social handles.
- **Partner / Vendor Due Diligence**: Verify whether a prospect exposes `/.well-known/security.txt`, `/llms.txt`, CSP / X-Frame-Options / X-Content-Type-Options headers, and active legal pages without headless browser overhead.

## What It Detects (44 Rules)

| Category | Rules | Examples |
| :--- | :---: | :--- |
| `hosting_cdn` | 10 | Netlify, Vercel, Cloudflare, AWS CloudFront, GitHub Pages, Fastly, Fly.io, Nginx, Render, Railway |
| `framework_cms` | 14 | Next.js, Nuxt, Astro, Remix, SvelteKit, Gatsby, Angular, Vue.js, React, WordPress, Shopify, Webflow, Ghost, Hugo |
| `payments_mor` | 8 | Stripe, Paddle, Creem.io, Lemon Squeezy, Gumroad, PayPal, Chargebee, Braintree |
| `analytics_crm` | 12 | Google Analytics (GA4), Google Tag Manager, Plausible, PostHog, Segment, Mixpanel, HubSpot, Intercom, Crisp, Zendesk, Sentry, Cloudflare Web Analytics |

Payment and analytics detectors inspect structured HTTP headers, script/iframe/link/form URL attributes, and executable inline `<script>` tags (never plain editorial prose) to avoid false positives when an article merely mentions a vendor name.

## MoR Readiness Scoring Rubric (0–100)

| Check | Points | Criteria |
| :--- | :---: | :--- |
| `httpsEnabled` | 15 | Final URL after redirects uses `https://` |
| `termsOfService` | 20 | Terms of Service page returns HTTP 200 (distinct from SPA fallback) |
| `privacyPolicy` | 20 | Privacy Policy page returns HTTP 200 |
| `refundPolicy` | 20 | Refund / Cancellation Policy page returns HTTP 200 |
| `publicContact` | 15 | Public business email, reachable `/contact` or `/support` page, or detected support widget |
| `securityHeaders` | 10 | At least 2 of `Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options` present |

## Input Example

```json
{
  "domains": [
    "https://xiaofuqi.me",
    "acme-saas.example"
  ],
  "probeStandardPaths": true,
  "respectRobotsTxt": true,
  "concurrency": 3,
  "timeoutMs": 15000
}
```

### Input Parameters

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `domains` | `string[]` | `["https://xiaofuqi.me"]` | Company domains or URLs. Bare domains default to `https://`; explicit `http://` is preserved. |
| `probeStandardPaths` | `boolean` | `true` | Probes `/legal/terms.html`, `/terms`, `/legal/privacy.html`, `/privacy`, `/legal/refund.html`, `/refund`, `/contact`, `/.well-known/security.txt`, and `/llms.txt` when not already linked on the homepage. |
| `respectRobotsTxt` | `boolean` | `true` | Fetches and honors each origin's `robots.txt` before visiting the homepage or probing paths. |
| `concurrency` | `integer` | `3` | Parallel workers (`1` to `10`). |
| `timeoutMs` | `integer` | `15000` | Per-request timeout in milliseconds (`1000` to `60000`). |

## Output Example (Dataset Item)

```json
{
  "domain": "acme-corp.io",
  "url": "https://acme-corp.io/",
  "finalUrl": "https://acme-corp.io/",
  "title": "Acme Corp — B2B Workflow API",
  "metaDescription": "Workflow automation for engineering teams.",
  "statusCode": 200,
  "robotsAllowed": true,
  "robotsFound": true,
  "techCount": 3,
  "technologiesFlat": "Netlify, Next.js, Stripe",
  "technologies": [
    { "name": "Netlify", "category": "hosting_cdn", "evidence": "header: x-nf-request-id" },
    { "name": "Next.js", "category": "framework_cms", "evidence": "script: /_next/static/chunks/main.js" },
    { "name": "Stripe", "category": "payments_mor", "evidence": "script: https://js.stripe.com/v3/" }
  ],
  "morReadinessScore": 100,
  "morCompliance": {
    "readinessScore": 100,
    "checks": {
      "httpsEnabled": { "passed": true, "points": 15, "maxPoints": 15 },
      "termsOfService": { "passed": true, "points": 20, "maxPoints": 20 },
      "privacyPolicy": { "passed": true, "points": 20, "maxPoints": 20 },
      "refundPolicy": { "passed": true, "points": 20, "maxPoints": 20 },
      "publicContact": { "passed": true, "points": 15, "maxPoints": 15 },
      "securityHeaders": {
        "passed": true,
        "points": 10,
        "maxPoints": 10,
        "presentCoreCount": 2,
        "presentCoreHeaders": ["content-security-policy", "x-content-type-options"]
      }
    },
    "discoveredLegalUrls": {
      "terms": "https://acme-corp.io/terms",
      "privacy": "https://acme-corp.io/privacy",
      "refund": "https://acme-corp.io/refund",
      "contact": "https://acme-corp.io/contact",
      "support": null,
      "about": null,
      "pricing": "https://acme-corp.io/pricing",
      "securityTxt": null,
      "llmsTxt": null
    },
    "missingItems": []
  },
  "publicEmails": ["sales@acme-corp.io"],
  "socialProfiles": {
    "linkedin": [],
    "x": [],
    "github": [],
    "youtube": [],
    "discord": []
  }
}
```

A run-level summary (totals, averages, `topTechnologies`, `fingerprintRulesCount`) is also written to the default Key-Value Store under the key **`SUMMARY`**.

## Compliance & Limitations

- Uses plain HTTP requests only — no headless browser rendering, no CAPTCHA/Turnstile bypass, and no private-network/metadata IP access (hop-by-hop SSRF validation blocks RFC 1918, link-local, and loopback hosts).
- Client-side SPAs that inject scripts or legal links solely via JavaScript after initial load may show fewer detected technologies or missing links compared to server-rendered HTML.
- Explore related Apify Actors and automation utilities at [https://xiaofuqi.me/actors/](https://xiaofuqi.me/actors/).
