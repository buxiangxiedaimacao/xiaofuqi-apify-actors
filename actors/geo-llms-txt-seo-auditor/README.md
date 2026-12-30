# GEO AI-Search Readiness Auditor & Auto `llms.txt` Builder

Audit any public website for **Generative Engine Optimization (GEO)** across ChatGPT Search, Claude, Perplexity, and Google AI Overviews — and automatically synthesize a deployable `llms.txt` file following [`llmstxt.org`](https://llmstxt.org/) conventions.

Zero third-party npm dependencies. Built on Node.js 22+ with SSRF-guarded redirects and `robots.txt` compliance enabled by default.

## Why GEO Matters for Citation Visibility

Classic SEO optimizes for ten blue links. Answer engines retrieve, parse, and cite passages directly:

1. **AI Bot Access (`robots.txt`)**: Blocking `OAI-SearchBot`, `ChatGPT-User`, `PerplexityBot`, or `ClaudeBot` prevents search-augmented AI products from crawling and attributing your pages.
2. **Machine-Readable Site Index (`/llms.txt`)**: A valid Markdown `/llms.txt` (not an SPA HTTP 200 HTML fallback) gives LLM agents a concise, prioritized directory of your core pages, tools, and policies.
3. **Entity Clarity (JSON-LD & Metadata)**: Structured `application/ld+json` schemas (`WebSite`, `SoftwareApplication`, `FAQPage`, `Organization`, `Article`), clean `<title>` / `<meta name="description">`, canonical URLs, and OpenGraph tags reduce ambiguity when models summarize your product.
4. **Signal-to-Noise & Token Efficiency**: Bloated HTML markup or thin client-rendered shells inflate token cost and leave non-JS crawlers with little quotable text.

## What This Actor Audits

- **8-Bot AI `robots.txt` Matrix**: Checks `/` access for `GPTBot`, `OAI-SearchBot`, `ChatGPT-User`, `ClaudeBot`, `Claude-Web`, `PerplexityBot`, `Google-Extended`, and `Applebot-Extended`.
- **`/llms.txt` & `/llms-full.txt` Validator**: Verifies HTTP 200 Markdown responses, detects SPA HTML fallbacks (`text/html` or `<!DOCTYPE html`), and checks `# H1`, `> blockquote`, `## Section`, and `[title](url)` links.
- **Sitemap Discovery & Stratified Sampling**: Parses `<urlset>` and `<sitemapindex>` XML files declared in `robots.txt` or at `/sitemap.xml`, deduplicates `<loc>` URLs, and samples evenly across path tiers.
- **Per-Page GEO Audit (0–100)**: Scores `<title>` (15–75 chars), `<meta name="description">` (40–200 chars), canonical URL, single `<h1>`, OpenGraph tags, JSON-LD parsing and `@type` richness, text-to-HTML `signalToNoisePct`, `estimatedTokens`, and `noindex` warnings.
- **Automatic `GENERATED_LLMS.txt`**: Organizes discovered URLs into `## Core Pages`, `## Tools & Resources`, and `## Legal & Policies` using verified page metadata (never fabricating descriptions for unaudited pages).

## Input Parameters

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `siteUrl` | `string` | `"https://xiaofuqi.me/"` | Target website URL (`http` or `https`). |
| `maxSamplePages` | `integer` | `8` | Max sitemap URLs sampled uniformly across path tiers alongside the homepage (`1`–`50`). |
| `generateLlmsTxt` | `boolean` | `true` | Write synthesized `GENERATED_LLMS.txt` (`text/markdown`) to the Key-Value Store. |
| `respectRobotsTxt` | `boolean` | `true` | Skip fetching pages disallowed for general crawlers in `robots.txt`. |
| `timeoutMs` | `integer` | `15000` | Per-request timeout in milliseconds (`1000`–`60000`). |

## Scoring Breakdown (`siteGeoScore`, 0–100)

| Component | Max Points | Basis |
| :--- | :---: | :--- |
| AI Bot `robots.txt` Access | 25 | Share of the 8 AI crawlers allowed on `/` |
| `/llms.txt` Compliance | 20 | Valid non-HTML Markdown with H1, blockquote, sections, and links |
| Sitemap Coverage | 10 | Valid XML sitemap with `<loc>` entries |
| Average Audited Page GEO Score | 45 | Mean `pageGeoScore` across fetched HTML pages |

## Outputs

### Key-Value Store
- **`SUMMARY`** (`SUMMARY.json` locally): Full site report, AI bot matrix, `llms.txt` / `llms-full.txt` validation, sitemap stats, score breakdown, and prioritized `recommendations`.
- **`GENERATED_LLMS.txt`** (`text/markdown; charset=utf-8`): Ready to deploy at `https://your-domain.com/llms.txt`. Review and trim entries before publishing.

### Dataset (`overview` view)
1. One `SITE_SUMMARY` row with aggregate site metrics.
2. One `PAGE_AUDIT` row per audited URL with `url`, `recordType`, `title`, `pageGeoScore`, `jsonLdTypes`, `signalToNoisePct`, `estimatedTokens`, and `issuesFlat`.

### Sample `SUMMARY` Output (Illustrative Baseline — re-run against your target domain, e.g. `https://xiaofuqi.me/`)

```json
{
  "url": "https://xiaofuqi.me/",
  "recordType": "SITE_SUMMARY",
  "title": "XiaoFuQi AI Lab",
  "siteGeoScore": 69,
  "grade": "C",
  "scoreBreakdown": {
    "aiBotAccess": 25,
    "aiBotAccessMax": 25,
    "llmsTxtCompliance": 0,
    "llmsTxtComplianceMax": 20,
    "sitemapCoverage": 10,
    "sitemapCoverageMax": 10,
    "pageGeoQuality": 34,
    "pageGeoQualityMax": 45
  },
  "jsonLdTypes": ["WebSite", "SoftwareApplication", "Offer", "CollectionPage", "FAQPage", "Question", "Answer"],
  "robotsTxt": { "found": true, "status": 200, "aiBots": { "allowedCount": 8, "totalBots": 8, "blockedBots": [] } },
  "llmsTxt": { "exists": false, "isHtmlFallback": false, "status": 404 },
  "sitemap": { "found": true, "totalUrls": 112, "sampledUrlCount": 8, "canonicalOrigin": "https://xiaofuqi.me" },
  "pages": { "auditedCount": 9, "fetchedHtmlCount": 9, "avgPageGeoScore": 75.6, "totalEstimatedTokens": 24359, "avgSignalToNoisePct": 36.47 },
  "generatedLlmsTxt": { "generated": true, "key": "GENERATED_LLMS.txt", "bytes": 12142, "estimatedTokens": 3404 }
}
```

## Exporting `GENERATED_LLMS.txt`

1. Run the Actor against your domain.
2. Open **Storage → Key-value store** and download **`GENERATED_LLMS.txt`**.
3. Rename to `llms.txt` and place it at your site root (for SPAs on Netlify/Vercel, make sure `/llms.txt` is served as a static file rather than rewritten to `index.html`).
4. Re-run this Actor to verify `llmsTxt.exists === true`, `llmsTxt.isHtmlFallback === false`, and `llmsTxt.valid === true`.

## Local Execution

```bash
node src/main.mjs --clean-storage --input-json '{"siteUrl":"https://xiaofuqi.me/","maxSamplePages":8,"generateLlmsTxt":true}'
```

## Limitations

- Fetches raw HTTP responses without executing client-side JavaScript (reflecting non-JS crawler visibility).
- Only parses same-origin `<sitemapindex>` child sitemaps (up to 10 child files, 5,000 URLs max).
- Does not bypass CAPTCHAs, Cloudflare Turnstile, or access-controlled pages.

## More Automation Actors

Explore the full XiaoFuQi Apify Actor catalog at [https://xiaofuqi.me/actors/](https://xiaofuqi.me/actors/).
