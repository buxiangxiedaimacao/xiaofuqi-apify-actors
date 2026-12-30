# VaultPrompt RAG Markdown & PII-Safe Docs Crawler

Crawl documentation sites and web pages into clean GitHub Flavored Markdown (GFM) and overlapping RAG chunks while optionally redacting API keys, emails, phone numbers, and ID numbers **before** ingestion into Pinecone, Qdrant, pgvector, or Dify.

Need offline desktop redaction for `.docx`, `.xlsx`, and local files with reversible AES-256-GCM vaults? See [VaultPrompt / SafeMask Offline](https://xiaofuqi.me/safemask/).

## Why Teams Use This Actor

- **Less HTML token bloat**: Extracts `<main>` or `<article>` (falling back to `<body>`) and strips `<script>`, `<style>`, `<noscript>`, `<svg>`, `<nav>`, `<footer>`, and `<template>` elements before converting headings, lists, blockquotes, fenced code blocks, and GFM tables.
- **Safer RAG ingestion**: Runs the zero-dependency SafeMask rule engine locally inside the Actor run to replace detected secrets and PII (`sk-...`, `AKIA...`, JWTs, DB DSNs, emails, phone numbers, SSNs/CN IDs, bank cards, and custom terms) with deterministic placeholders such as `[SECRET_01]` and `[EMAIL_01]`. Original plaintext sensitive values are **never** written to the Dataset, `SUMMARY`, or `RAG_CORPUS.md`.
- **Vector-ready chunking**: Splits sanitized Markdown along `#`–`###` heading boundaries and paragraphs into overlapping chunks with character counts and mixed CJK/ASCII token estimates.
- **Lightweight & dependency-free**: Runs on Node.js 22+ with zero external npm dependencies and enforces RFC 9309 `robots.txt` rules plus hop-by-hop SSRF IP checks by default.

## Input Parameters

| Field | Type | Default | Description |
| :--- | :--- | :--- | :--- |
| `startUrls` | `string[]` | `["https://xiaofuqi.me/"]` | Seed HTTP/HTTPS URLs (accepts strings or `{ url }` objects). |
| `useSitemap` | `boolean` | `false` | Reads `robots.txt` `Sitemap:` directives and `/sitemap.xml` before BFS crawling. |
| `maxPages` | `integer` | `10` | Maximum pages to crawl (`1`–`500`). |
| `maxDepth` | `integer` | `2` | Maximum BFS depth (`0`–`6`). |
| `sameHostnameOnly` | `boolean` | `true` | Restrict crawl queue to hostnames from `startUrls`. |
| `respectRobotsTxt` | `boolean` | `true` | Enforce target `robots.txt` rules before each page fetch. |
| `chunkSizeChars` | `integer` | `1600` | Target chunk size in characters (`200`–`8000`). |
| `chunkOverlapChars` | `integer` | `200` | Overlap carried between chunks in the same section (`0`–`1000`, capped at 50% of `chunkSizeChars`). |
| `redactPii` | `boolean` | `true` | Redact detected PII/secrets in `title`, `description`, `markdown`, `frontmatterMarkdown`, and `chunks`. |
| `piiLang` | `"en" \| "zh"` | `"en"` | Placeholder language (`[EMAIL_01]` vs `[邮箱_01]`). |
| `customRedactTerms` | `string[]` | `[]` | Extra literal terms (internal codenames, client names) to mask as `[CUSTOM_xx]`. |
| `includePathPrefixes` | `string[]` | `[]` | Optional allowlist of pathname prefixes (for example, `["/docs"]`). |
| `excludePathPrefixes` | `string[]` | `[]` | Optional denylist of pathname prefixes (for example, `["/changelog"]`). |
| `timeoutMs` | `integer` | `15000` | Per-request timeout in milliseconds (`1000`–`60000`). |

## Output Artifacts

### 1. Dataset Items (one record per crawled page)

```json
{
  "url": "https://docs.example.com/setup",
  "finalUrl": "https://docs.example.com/setup",
  "title": "Quickstart — Contact [EMAIL_01]",
  "description": "Configure SDK credentials locally.",
  "canonical": "https://docs.example.com/setup",
  "statusCode": 200,
  "depth": 0,
  "estimatedTokens": 124,
  "chunkCount": 1,
  "piiRedactedCount": 3,
  "piiStats": {
    "EMAIL": 2,
    "SECRET_KEY": 1
  },
  "frontmatterMarkdown": "---\nurl: \"https://docs.example.com/setup\"\n...\n---\n\n# Quickstart\n",
  "markdown": "# Quickstart\n\n```bash\nexport API_KEY=[SECRET_01]\n```\n\n| Env | Owner |\n| --- | --- |\n| Staging | [EMAIL_01] |",
  "chunks": [
    {
      "index": 0,
      "heading": "Quickstart",
      "text": "# Quickstart\n...",
      "charLength": 118,
      "estimatedTokens": 30
    }
  ],
  "crawledAt": "2026-12-29T04:15:00.000Z"
}
```

### 2. Key-Value Store Records

- `SUMMARY` (`SUMMARY.json` locally): Run totals (`pagesCrawled`, `pagesFailed`, `skippedByRobots`, `skippedNonHtml`, `totalChunks`, `totalEstimatedTokens`, `totalPiiRedacted`, `piiStatsTotal`, `failedUrls`, `durationMs`).
- `RAG_CORPUS.md`: Combined Markdown corpus of all crawled pages with YAML frontmatter separated by `---`.

## Integration Examples

### LangChain (JavaScript)

```js
const runRes = await fetch(
  'https://api.apify.com/v2/acts/<USER>~ai-rag-markdown-crawler/run-sync-get-dataset-items?token=' + process.env.APIFY_TOKEN,
  {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      startUrls: ['https://xiaofuqi.me/'],
      maxPages: 10,
      redactPii: true,
      piiLang: 'en'
    })
  }
);
const pages = await runRes.json();
const docs = pages.flatMap((page) =>
  page.chunks.map((chunk) => ({
    pageContent: chunk.text,
    metadata: { source: page.finalUrl, title: page.title, heading: chunk.heading, index: chunk.index }
  }))
);
```

### Dify Knowledge Base

1. Trigger the Actor via Apify API or schedule and fetch the `RAG_CORPUS.md` key-value record.
2. Upload `RAG_CORPUS.md` into a Dify Knowledge Base using `---` or heading delimiters.

### n8n Workflow

1. Add an **HTTP Request** node (`POST https://api.apify.com/v2/acts/<USER>~ai-rag-markdown-crawler/run-sync-get-dataset-items?token={{$env.APIFY_TOKEN}}`).
2. Add a **Split Out** node on `chunks`.
3. Send `chunk.text` and metadata (`url`, `heading`, `piiRedactedCount`) to your embedding and vector store nodes.

## Scope & Limitations

- Uses static HTTP `fetch` rather than headless Chromium; JavaScript-only SPAs that render content solely on the client may return empty or shell HTML.
- SafeMask PII redaction relies on regex patterns, checksum checks (CN ID, Luhn), and user-supplied `customRedactTerms`. Review sensitive output before public redistribution when formal DLP guarantees are required.
- Does not attempt to bypass CAPTCHAs, Turnstile, paywalls, or `robots.txt` restrictions.
