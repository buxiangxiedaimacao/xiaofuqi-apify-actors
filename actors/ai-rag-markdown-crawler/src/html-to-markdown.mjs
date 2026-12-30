/**
 * Pure JavaScript HTML -> GFM Markdown Converter & Heading-Aware RAG Chunker
 * Zero external dependencies (Node 22+ ESM).
 */

const NAMED_ENTITIES = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  ndash: '–',
  mdash: '—',
  hellip: '…',
  copy: '©',
  reg: '®',
  trade: '™',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
  laquo: '«',
  raquo: '»',
  bull: '•',
  middot: '·',
  rarr: '→',
  larr: '←',
  times: '×',
  divide: '÷'
};

export function decodeHtmlEntities(input) {
  if (!input) return '';
  return String(input).replace(/&(#x[0-9a-fA-F]+|#\d+|[a-zA-Z]+);/g, (full, entity) => {
    if (entity[0] === '#') {
      const isHex = entity[1] === 'x' || entity[1] === 'X';
      const num = Number.parseInt(entity.slice(isHex ? 2 : 1), isHex ? 16 : 10);
      if (Number.isInteger(num) && num >= 0 && num <= 0x10ffff) {
        try {
          return String.fromCodePoint(num);
        } catch (err) {
          return full;
        }
      }
      return full;
    }
    const lower = entity.toLowerCase();
    return Object.prototype.hasOwnProperty.call(NAMED_ENTITIES, lower)
      ? NAMED_ENTITIES[lower]
      : full;
  });
}

function findTagEnd(html, startIdx) {
  let quote = '';
  for (let i = startIdx + 1; i < html.length; i++) {
    const ch = html[i];
    if (quote) {
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (ch === '>') {
      return i;
    }
  }
  return -1;
}

function parseAttributes(attrStr) {
  const attrs = Object.create(null);
  const re = /([a-zA-Z_:][a-zA-Z0-9_.:-]*)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = re.exec(attrStr)) !== null) {
    const key = m[1].toLowerCase();
    const rawVal = m[2] !== undefined ? m[2] : (m[3] !== undefined ? m[3] : (m[4] !== undefined ? m[4] : ''));
    attrs[key] = decodeHtmlEntities(rawVal);
  }
  return attrs;
}

function findMatchingCloseTag(html, openTagEnd, tagName) {
  const lowerTag = tagName.toLowerCase();
  const tokenRe = new RegExp(`<(\\/?)${lowerTag}(?=[\\s/>])`, 'gi');
  tokenRe.lastIndex = openTagEnd + 1;
  let depth = 1;
  let m;
  while ((m = tokenRe.exec(html)) !== null) {
    const end = findTagEnd(html, m.index);
    if (end === -1) return null;
    const isClose = m[1] === '/';
    const isSelfClosing = !isClose && /\/\s*$/.test(html.slice(m.index + 1, end));
    if (isClose) {
      depth -= 1;
      if (depth === 0) {
        return { closeStart: m.index, closeEnd: end + 1 };
      }
    } else if (!isSelfClosing) {
      depth += 1;
    }
    tokenRe.lastIndex = end + 1;
  }
  return null;
}

function extractBalancedElements(html, tagName) {
  const lowerTag = tagName.toLowerCase();
  const results = [];
  const openRe = new RegExp(`<${lowerTag}(?=[\\s/>])`, 'gi');
  let m;
  while ((m = openRe.exec(html)) !== null) {
    const end = findTagEnd(html, m.index);
    if (end === -1) break;
    const attrSlice = html.slice(m.index + 1 + lowerTag.length, end);
    const isSelfClosing = /\/\s*$/.test(attrSlice);
    if (isSelfClosing) {
      results.push({
        start: m.index,
        end: end + 1,
        attrs: parseAttributes(attrSlice.replace(/\/\s*$/, '')),
        inner: ''
      });
      openRe.lastIndex = end + 1;
      continue;
    }
    const closeInfo = findMatchingCloseTag(html, end, lowerTag);
    if (!closeInfo) {
      openRe.lastIndex = end + 1;
      continue;
    }
    results.push({
      start: m.index,
      end: closeInfo.closeEnd,
      attrs: parseAttributes(attrSlice),
      inner: html.slice(end + 1, closeInfo.closeStart)
    });
    openRe.lastIndex = closeInfo.closeEnd;
  }
  return results;
}

function replaceBalancedTag(html, tagName, replacer) {
  const elements = extractBalancedElements(html, tagName);
  if (elements.length === 0) return html;
  let out = '';
  let cursor = 0;
  for (const el of elements) {
    out += html.slice(cursor, el.start);
    out += replacer(el);
    cursor = el.end;
  }
  out += html.slice(cursor);
  return out;
}

function stripBalancedTags(html, tagNames) {
  let out = html;
  for (const tag of tagNames) {
    out = replaceBalancedTag(out, tag, () => ' ');
  }
  return out;
}

function resolveHttpUrl(rawHref, baseUrl) {
  if (!rawHref) return '';
  const trimmed = rawHref.trim();
  if (!trimmed || trimmed.startsWith('#')) return '';
  if (/^(?:javascript|data|vbscript):/i.test(trimmed)) return '';
  if (/^(?:mailto|tel):/i.test(trimmed)) return '';
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return '';
    resolved.hash = '';
    return resolved.toString();
  } catch (err) {
    return '';
  }
}

function resolveLinkTarget(rawHref, baseUrl) {
  if (!rawHref) return '';
  const trimmed = rawHref.trim();
  if (!trimmed || /^(?:javascript|data|vbscript):/i.test(trimmed)) return '';
  if (trimmed.startsWith('#') || /^(?:mailto|tel):/i.test(trimmed)) return trimmed;
  try {
    const resolved = baseUrl ? new URL(trimmed, baseUrl) : new URL(trimmed);
    if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
      return resolved.toString();
    }
    return '';
  } catch (err) {
    return '';
  }
}

function stripAllTags(fragment) {
  return String(fragment || '').replace(/<[^>]+>/g, '');
}

function detectCodeLanguage(preAttrs, codeAttrs) {
  const sources = [
    codeAttrs?.class || '',
    codeAttrs?.['data-lang'] || '',
    codeAttrs?.['data-language'] || '',
    preAttrs?.class || '',
    preAttrs?.['data-lang'] || '',
    preAttrs?.['data-language'] || ''
  ].join(' ');
  const m = sources.match(/(?:^|\s)(?:language|lang)-([a-zA-Z0-9_+#.-]+)/i);
  if (m) return m[1].toLowerCase();
  const dataLang = (codeAttrs?.['data-lang'] || codeAttrs?.['data-language'] || preAttrs?.['data-lang'] || preAttrs?.['data-language'] || '').trim();
  if (dataLang && /^[a-zA-Z0-9_+#.-]+$/.test(dataLang)) return dataLang.toLowerCase();
  return '';
}

function makeCodeFence(content) {
  const matches = String(content).match(/`{3,}/g);
  let fenceLen = 3;
  if (matches) {
    for (const run of matches) {
      if (run.length >= fenceLen) fenceLen = run.length + 1;
    }
  }
  return '`'.repeat(fenceLen);
}

function formatInlineCode(raw) {
  const text = String(raw || '').replace(/\r?\n/g, ' ');
  if (!text) return '';
  const runs = text.match(/`+/g);
  let ticks = '`';
  if (runs) {
    let maxLen = 0;
    for (const r of runs) {
      if (r.length > maxLen) maxLen = r.length;
    }
    ticks = '`'.repeat(maxLen + 1);
  }
  const pad = (text.startsWith('`') || text.endsWith('`') || (ticks.length > 1 && (text.startsWith(' ') || text.endsWith(' ')))) ? ' ' : '';
  return `${ticks}${pad}${text}${pad}${ticks}`;
}

function extractMetadata(fullHtml, baseUrl) {
  const noComments = String(fullHtml || '').replace(/<!--[\s\S]*?-->/g, '');
  const noNoise = stripBalancedTags(noComments, ['script', 'style', 'noscript', 'svg', 'template']);

  let title = '';
  const titleMatch = extractBalancedElements(noNoise, 'title')[0];
  if (titleMatch) {
    title = decodeHtmlEntities(stripAllTags(titleMatch.inner)).replace(/\s+/g, ' ').trim();
  }

  let lang = '';
  const htmlTagMatch = noNoise.match(/<html\b([^>]*)>/i);
  if (htmlTagMatch) {
    const htmlAttrs = parseAttributes(htmlTagMatch[1]);
    lang = (htmlAttrs.lang || htmlAttrs['xml:lang'] || '').trim();
  }

  let description = '';
  let ogDescription = '';
  const metaRe = /<meta\b([^>]*)>/gi;
  let mm;
  while ((mm = metaRe.exec(noNoise)) !== null) {
    const attrs = parseAttributes(mm[1]);
    const name = (attrs.name || '').toLowerCase();
    const prop = (attrs.property || '').toLowerCase();
    if (name === 'description' && attrs.content && !description) {
      description = attrs.content.replace(/\s+/g, ' ').trim();
    } else if (prop === 'og:description' && attrs.content && !ogDescription) {
      ogDescription = attrs.content.replace(/\s+/g, ' ').trim();
    }
  }
  if (!description) description = ogDescription;

  let canonical = '';
  const linkRe = /<link\b([^>]*)>/gi;
  let lm;
  while ((lm = linkRe.exec(noNoise)) !== null) {
    const attrs = parseAttributes(lm[1]);
    const rel = (attrs.rel || '').toLowerCase().split(/\s+/);
    if (rel.includes('canonical') && attrs.href) {
      canonical = resolveHttpUrl(attrs.href, baseUrl) || attrs.href.trim();
      break;
    }
  }

  const links = [];
  const seenLinks = new Set();
  const anchorElements = extractBalancedElements(noNoise, 'a');
  for (const el of anchorElements) {
    const abs = resolveHttpUrl(el.attrs.href, baseUrl);
    if (abs && !seenLinks.has(abs)) {
      seenLinks.add(abs);
      links.push(abs);
    }
  }

  return { title, description, canonical, lang, links, cleanedHtml: noNoise };
}

function selectContentRoot(cleanedHtml) {
  const mains = extractBalancedElements(cleanedHtml, 'main');
  if (mains.length > 0 && stripAllTags(mains[0].inner).trim().length > 0) {
    return mains[0].inner;
  }
  const articles = extractBalancedElements(cleanedHtml, 'article');
  if (articles.length === 1 && stripAllTags(articles[0].inner).trim().length > 0) {
    return articles[0].inner;
  }
  const bodies = extractBalancedElements(cleanedHtml, 'body');
  if (bodies.length > 0) {
    return bodies[0].inner;
  }
  return cleanedHtml;
}

function convertInlineFragment(html, baseUrl, ctx) {
  let s = String(html || '');
  s = replaceBalancedTag(s, 'code', (el) => {
    const codeText = decodeHtmlEntities(stripAllTags(el.inner));
    return ctx.stash(formatInlineCode(codeText));
  });
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img\b([^>]*)>/gi, (_all, attrStr) => {
    const attrs = parseAttributes(attrStr);
    const alt = (attrs.alt || '').replace(/\s+/g, ' ').trim();
    const src = resolveHttpUrl(attrs.src, baseUrl);
    if (!alt || !src) return '';
    return `![${alt.replace(/([[\]])/g, '\\$1')}](${src})`;
  });
  s = replaceBalancedTag(s, 'a', (el) => {
    const target = resolveLinkTarget(el.attrs.href, baseUrl);
    const label = convertInlineFragment(el.inner, baseUrl, ctx).replace(/\s+/g, ' ').trim();
    if (!target) return label;
    if (!label) return target.startsWith('http') ? `<${target}>` : '';
    return `[${label}](${target})`;
  });
  const wrapMarker = (tag, marker) => {
    s = replaceBalancedTag(s, tag, (el) => {
      const inner = convertInlineFragment(el.inner, baseUrl, ctx);
      if (!inner.trim()) return inner;
      const lead = inner.match(/^\s*/)[0];
      const trail = inner.match(/\s*$/)[0];
      const core = inner.trim();
      return `${lead}${marker}${core}${marker}${trail}`;
    });
  };
  wrapMarker('strong', '**');
  wrapMarker('b', '**');
  wrapMarker('em', '*');
  wrapMarker('i', '*');
  s = stripAllTags(s);
  s = decodeHtmlEntities(s).replace(/\u00a0/g, ' ');
  return s;
}

function convertTableElement(tableEl, baseUrl, ctx) {
  const rowElements = extractBalancedElements(tableEl.inner, 'tr');
  if (rowElements.length === 0) return '';

  const rows = [];
  for (const tr of rowElements) {
    const cells = [];
    const cellRe = /<(th|td)(?=[\s/>])/gi;
    let cm;
    while ((cm = cellRe.exec(tr.inner)) !== null) {
      const tag = cm[1].toLowerCase();
      const end = findTagEnd(tr.inner, cm.index);
      if (end === -1) break;
      const attrSlice = tr.inner.slice(cm.index + 1 + tag.length, end);
      const isSelfClosing = /\/\s*$/.test(attrSlice);
      let cellInner = '';
      if (isSelfClosing) {
        cellRe.lastIndex = end + 1;
      } else {
        const closeInfo = findMatchingCloseTag(tr.inner, end, tag);
        if (!closeInfo) {
          cellRe.lastIndex = end + 1;
        } else {
          cellInner = tr.inner.slice(end + 1, closeInfo.closeStart);
          cellRe.lastIndex = closeInfo.closeEnd;
        }
      }
      const mdCell = convertInlineFragment(cellInner, baseUrl, ctx)
        .replace(/\r?\n+/g, '<br>')
        .replace(/\s{2,}/g, ' ')
        .replace(/\|/g, '\\|')
        .trim();
      cells.push(mdCell);
    }
    if (cells.length > 0) rows.push(cells);
  }
  if (rows.length === 0) return '';

  const colCount = Math.max(...rows.map((r) => r.length));
  const padded = rows.map((r) => {
    const next = r.slice();
    while (next.length < colCount) next.push('');
    return next;
  });

  const lines = [
    `| ${padded[0].join(' | ')} |`,
    `| ${new Array(colCount).fill('---').join(' | ')} |`
  ];
  for (let i = 1; i < padded.length; i++) {
    lines.push(`| ${padded[i].join(' | ')} |`);
  }
  return `\n\n${ctx.stash(lines.join('\n'))}\n\n`;
}

function convertListElement(listEl, ordered, depth, baseUrl, ctx) {
  const indent = '  '.repeat(depth);
  const startNum = ordered ? (Number.parseInt(listEl.attrs.start, 10) || 1) : 1;
  const items = [];
  const liRe = /<li(?=[\s/>])/gi;
  let m;
  while ((m = liRe.exec(listEl.inner)) !== null) {
    const end = findTagEnd(listEl.inner, m.index);
    if (end === -1) break;
    const attrSlice = listEl.inner.slice(m.index + 3, end);
    const isSelfClosing = /\/\s*$/.test(attrSlice);
    let liInner = '';
    if (isSelfClosing) {
      liRe.lastIndex = end + 1;
    } else {
      const closeInfo = findMatchingCloseTag(listEl.inner, end, 'li');
      if (!closeInfo) {
        liRe.lastIndex = end + 1;
      } else {
        liInner = listEl.inner.slice(end + 1, closeInfo.closeStart);
        liRe.lastIndex = closeInfo.closeEnd;
      }
    }

    const nestedLists = [];
    let bodyHtml = replaceBalancedTag(liInner, 'ul', (sub) => {
      nestedLists.push(convertListElement(sub, false, depth + 1, baseUrl, ctx));
      return '';
    });
    bodyHtml = replaceBalancedTag(bodyHtml, 'ol', (sub) => {
      nestedLists.push(convertListElement(sub, true, depth + 1, baseUrl, ctx));
      return '';
    });

    const text = convertBlockFragment(bodyHtml, baseUrl, ctx)
      .replace(/\n{2,}/g, '\n')
      .trim();
    const bullet = ordered ? `${startNum + items.length}.` : '-';
    const lines = text ? text.split('\n') : [''];
    let entry = `${indent}${bullet} ${lines[0]}`.trimEnd();
    for (let i = 1; i < lines.length; i++) {
      entry += `\n${indent}  ${lines[i]}`.trimEnd();
    }
    if (nestedLists.length > 0) {
      entry += `\n${nestedLists.join('\n')}`;
    }
    items.push(entry);
  }
  const rendered = items.join('\n');
  return depth === 0 ? `\n\n${ctx.stash(rendered)}\n\n` : rendered;
}

function convertBlockFragment(htmlFragment, baseUrl, ctx) {
  let s = String(htmlFragment || '');

  // 1. Protect <pre> blocks first so code formatting and indentation remain verbatim
  s = replaceBalancedTag(s, 'pre', (el) => {
    const codeEl = extractBalancedElements(el.inner, 'code')[0];
    const lang = detectCodeLanguage(el.attrs, codeEl?.attrs);
    const rawCode = codeEl ? codeEl.inner : el.inner;
    const normalized = decodeHtmlEntities(
      rawCode.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
    ).replace(/\r\n?/g, '\n').replace(/^\n+|\n+$/g, '');
    const fence = makeCodeFence(normalized);
    const block = `${fence}${lang}\n${normalized}\n${fence}`;
    return `\n\n${ctx.stash(block)}\n\n`;
  });

  // 2. Convert tables
  s = replaceBalancedTag(s, 'table', (el) => convertTableElement(el, baseUrl, ctx));

  // 3. Convert blockquotes recursively
  s = replaceBalancedTag(s, 'blockquote', (el) => {
    const inner = convertBlockFragment(el.inner, baseUrl, ctx).trim();
    if (!inner) return '\n\n';
    const quoted = inner
      .split('\n')
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `\n\n${ctx.stash(quoted)}\n\n`;
  });

  // 4. Convert lists recursively (nested lists handled inside convertListElement)
  s = replaceBalancedTag(s, 'ul', (el) => convertListElement(el, false, 0, baseUrl, ctx));
  s = replaceBalancedTag(s, 'ol', (el) => convertListElement(el, true, 0, baseUrl, ctx));

  // 5. Convert headings h1-h6
  for (let level = 1; level <= 6; level++) {
    s = replaceBalancedTag(s, `h${level}`, (el) => {
      const text = convertInlineFragment(el.inner, baseUrl, ctx).replace(/\s+/g, ' ').trim();
      if (!text) return '\n\n';
      return `\n\n${'#'.repeat(level)} ${text}\n\n`;
    });
  }

  // 6. Convert inline code, images, links, emphasis before stripping remaining tags
  s = replaceBalancedTag(s, 'code', (el) => {
    const codeText = decodeHtmlEntities(stripAllTags(el.inner));
    return ctx.stash(formatInlineCode(codeText));
  });
  s = s.replace(/<hr\s*\/?>/gi, '\n\n---\n\n');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<img\b([^>]*)>/gi, (_all, attrStr) => {
    const attrs = parseAttributes(attrStr);
    const alt = (attrs.alt || '').replace(/\s+/g, ' ').trim();
    const src = resolveHttpUrl(attrs.src, baseUrl);
    if (!alt || !src) return '';
    return `![${alt.replace(/([[\]])/g, '\\$1')}](${src})`;
  });
  s = replaceBalancedTag(s, 'a', (el) => {
    const target = resolveLinkTarget(el.attrs.href, baseUrl);
    const label = convertInlineFragment(el.inner, baseUrl, ctx).replace(/\s+/g, ' ').trim();
    if (!target) return label;
    if (!label) return target.startsWith('http') ? `<${target}>` : '';
    return `[${label}](${target})`;
  });

  const wrapInline = (tag, marker) => {
    s = replaceBalancedTag(s, tag, (el) => {
      const inner = convertInlineFragment(el.inner, baseUrl, ctx);
      if (!inner.trim()) return inner;
      const lead = inner.match(/^\s*/)[0];
      const trail = inner.match(/\s*$/)[0];
      const core = inner.trim();
      return `${lead}${marker}${core}${marker}${trail}`;
    });
  };
  wrapInline('strong', '**');
  wrapInline('b', '**');
  wrapInline('em', '*');
  wrapInline('i', '*');

  // 7. Block breaks for paragraph & structural containers
  s = s.replace(/<\/?(?:p|div|section|article|main|header|aside|figure|figcaption|dl|dt|dd|tr|li)\b[^>]*>/gi, '\n\n');

  // 8. Strip remaining tags and decode entities
  s = stripAllTags(s);
  s = decodeHtmlEntities(s).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');

  // Collapse excess spaces/blank lines on non-stashed text; stashed code/lists restore their indentation afterward
  const lines = s.split('\n').map((line) => line.replace(/[ \t]{2,}/g, ' ').trim());
  return lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
}

export function htmlToMarkdown(html, baseUrl = '') {
  const { title, description, canonical, lang, links, cleanedHtml } = extractMetadata(html, baseUrl);
  const rootHtml = selectContentRoot(cleanedHtml);
  const contentHtml = stripBalancedTags(rootHtml, ['nav', 'footer']);

  const placeholders = [];
  const ctx = {
    stash(value) {
      const token = `\uE000BLOCK_${placeholders.length}\uE001`;
      placeholders.push(value);
      return token;
    }
  };

  let markdown = convertBlockFragment(contentHtml, baseUrl, ctx);

  // Restore placeholders iteratively in case nested blocks (e.g. inline code inside blockquote/table) hold inner tokens
  for (let pass = 0; pass < 8; pass++) {
    if (!markdown.includes('\uE000BLOCK_')) break;
    markdown = markdown.replace(/\uE000BLOCK_(\d+)\uE001/g, (_m, idx) => {
      const n = Number.parseInt(idx, 10);
      return placeholders[n] !== undefined ? placeholders[n] : '';
    });
  }

  markdown = markdown.replace(/\r\n?/g, '\n').replace(/\n{3,}/g, '\n\n').trim();

  return {
    title,
    description,
    canonical,
    lang,
    markdown,
    links
  };
}

function splitMarkdownBlocks(markdown) {
  const lines = String(markdown || '').replace(/\r\n?/g, '\n').split('\n');
  const blocks = [];
  let current = [];
  let inFence = false;
  let fenceMarker = '';

  const flush = () => {
    const joined = current.join('\n').trim();
    if (joined) blocks.push(joined);
    current = [];
  };

  for (const line of lines) {
    const fenceMatch = line.match(/^(`{3,}|~{3,})/);
    if (fenceMatch) {
      if (!inFence) {
        inFence = true;
        fenceMarker = fenceMatch[1][0];
      } else if (fenceMatch[1][0] === fenceMarker) {
        inFence = false;
        fenceMarker = '';
      }
      current.push(line);
      continue;
    }

    if (!inFence && line.trim() === '') {
      flush();
    } else {
      current.push(line);
    }
  }
  flush();
  return blocks;
}

function splitOversizedBlock(block, maxLen) {
  if (block.length <= maxLen) return [block];
  const lines = block.split('\n');
  const pieces = [];
  let buf = '';

  const pushHard = (text) => {
    let start = 0;
    while (start < text.length) {
      let end = Math.min(text.length, start + maxLen);
      if (end < text.length) {
        const slice = text.slice(start, end);
        const breakAt = Math.max(slice.lastIndexOf(' '), slice.lastIndexOf('。'), slice.lastIndexOf('. '));
        if (breakAt > maxLen * 0.4) {
          end = start + breakAt + 1;
        }
      }
      const part = text.slice(start, end).trim();
      if (part) pieces.push(part);
      start = end;
    }
  };

  for (const line of lines) {
    const candidate = buf ? `${buf}\n${line}` : line;
    if (candidate.length <= maxLen) {
      buf = candidate;
    } else {
      if (buf.trim()) pieces.push(buf.trim());
      if (line.length > maxLen) {
        pushHard(line);
        buf = '';
      } else {
        buf = line;
      }
    }
  }
  if (buf.trim()) pieces.push(buf.trim());
  return pieces;
}

function extractOverlapTail(text, overlapChars) {
  if (!overlapChars || overlapChars <= 0 || !text) return '';
  if (text.length <= overlapChars) return text.trim();
  const tail = text.slice(-overlapChars);
  const firstBreak = Math.min(
    ...[tail.indexOf('\n'), tail.indexOf(' ')].filter((idx) => idx > 0)
  );
  if (Number.isFinite(firstBreak) && firstBreak < tail.length * 0.5) {
    return tail.slice(firstBreak + 1).trim();
  }
  return tail.trim();
}

export function chunkMarkdown(markdown, options = {}) {
  const clean = String(markdown || '').trim();
  if (!clean) return [];

  const chunkSizeChars = Math.max(200, Math.min(8000, Number(options.chunkSizeChars) || 1600));
  const rawOverlap = Number.isFinite(Number(options.chunkOverlapChars)) ? Number(options.chunkOverlapChars) : 200;
  const chunkOverlapChars = Math.max(0, Math.min(Math.floor(rawOverlap), Math.floor(chunkSizeChars * 0.5)));
  const estimateTokensFn = typeof options.estimateTokensFn === 'function'
    ? options.estimateTokensFn
    : (txt) => Math.ceil(String(txt || '').length / 4);

  const blocks = splitMarkdownBlocks(clean);
  const sections = [];
  let activeSection = { heading: '', blocks: [] };

  for (const block of blocks) {
    const headingMatch = block.match(/^(#{1,3})\s+(.+?)(?:\n|$)/);
    if (headingMatch && !block.startsWith('```') && !block.startsWith('~~~')) {
      if (activeSection.blocks.length > 0 || activeSection.heading) {
        sections.push(activeSection);
      }
      const firstLineEnd = block.indexOf('\n');
      const headingLine = firstLineEnd === -1 ? block.trim() : block.slice(0, firstLineEnd).trim();
      const rest = firstLineEnd === -1 ? '' : block.slice(firstLineEnd + 1).trim();
      activeSection = {
        heading: headingMatch[2].trim(),
        blocks: rest ? [headingLine, rest] : [headingLine]
      };
    } else {
      activeSection.blocks.push(block);
    }
  }
  if (activeSection.blocks.length > 0 || activeSection.heading) {
    sections.push(activeSection);
  }

  const chunks = [];
  for (const section of sections) {
    const normalizedBlocks = [];
    const firstIsHeading = section.blocks.length > 0 && /^#{1,3}\s+/.test(section.blocks[0]);
    if (firstIsHeading && section.blocks.length >= 2) {
      const headingLine = section.blocks[0];
      const firstBody = section.blocks[1];
      const combinedFirst = `${headingLine}\n\n${firstBody}`;
      if (combinedFirst.length <= chunkSizeChars) {
        normalizedBlocks.push(combinedFirst);
      } else {
        const prefixBudget = Math.max(80, chunkSizeChars - headingLine.length - 2);
        const firstPieces = splitOversizedBlock(firstBody, prefixBudget);
        if (firstPieces.length > 0) {
          normalizedBlocks.push(`${headingLine}\n\n${firstPieces[0]}`);
          for (let i = 1; i < firstPieces.length; i++) {
            normalizedBlocks.push(...splitOversizedBlock(firstPieces[i], chunkSizeChars));
          }
        } else {
          normalizedBlocks.push(headingLine);
        }
      }
      for (let i = 2; i < section.blocks.length; i++) {
        normalizedBlocks.push(...splitOversizedBlock(section.blocks[i], chunkSizeChars));
      }
    } else {
      for (const blk of section.blocks) {
        normalizedBlocks.push(...splitOversizedBlock(blk, chunkSizeChars));
      }
    }

    let currentText = '';
    const emitChunk = (txt) => {
      const trimmed = txt.trim();
      if (!trimmed) return;
      chunks.push({
        index: chunks.length,
        heading: section.heading,
        text: trimmed,
        charLength: trimmed.length,
        estimatedTokens: estimateTokensFn(trimmed)
      });
    };

    for (const piece of normalizedBlocks) {
      if (!currentText) {
        currentText = piece;
        continue;
      }
      const candidate = `${currentText}\n\n${piece}`;
      if (candidate.length <= chunkSizeChars) {
        currentText = candidate;
        continue;
      }

      const flushed = currentText;
      emitChunk(flushed);

      const overlap = extractOverlapTail(flushed, chunkOverlapChars);
      if (overlap && overlap.length + 2 + piece.length <= chunkSizeChars) {
        currentText = `${overlap}\n\n${piece}`;
      } else {
        currentText = piece;
      }
    }

    if (currentText.trim()) {
      emitChunk(currentText);
    }
  }

  return chunks;
}
