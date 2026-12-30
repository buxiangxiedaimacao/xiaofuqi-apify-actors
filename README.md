# XiaoFuQi Apify Data Actors (Node.js 22)

Zero-dependency Node.js 22 Apify Actors built for RAG knowledge ingestion, B2B tech/MoR compliance intelligence, and GEO (llms.txt) search readiness auditing. All Actors respect target obots.txt directives by default and include SSRF network guards.

- **Interactive INPUT.json Builder & Live Showcase**: https://xiaofuqi.me/actors/
- **Companion Browser-Local Privacy Suite**: https://xiaofuqi.me/

## Included Actors

1. **ctors/ai-rag-markdown-crawler** (Branch ctor-ai-rag-markdown-crawler): Crawls docs/sites into heading-chunked GFM Markdown while optionally redacting API keys, emails, phones, and IDs via the SafeMask engine.
2. **ctors/b2b-domain-tech-compliance-intel** (Branch ctor-b2b-domain-tech-compliance-intel): Detects 40+ framework, hosting, and MoR payment fingerprints, scores legal-page readiness (Terms / Privacy / Refund), and extracts public business contacts.
3. **ctors/geo-llms-txt-seo-auditor** (Branch ctor-geo-llms-txt-seo-auditor): Audits obots.txt AI bot rules, JSON-LD, and sitemap coverage, and synthesizes a deployable GENERATED_LLMS.txt.

## License

MIT License — see [LICENSE](./LICENSE).
