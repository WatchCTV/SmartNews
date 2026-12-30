// SmartFormat 2.2 feed core — DOM-agnostic so it runs in Node (linkedom) and in a browser (DOMParser).
// Spec: https://publishers.smartnews.com/hc/en-us/articles/56500436151065-SmartFormat-Specification-Version-2-2

export const NS = {
  content: 'http://purl.org/rss/1.0/modules/content/',
  dc: 'http://purl.org/dc/elements/1.1/',
  media: 'http://search.yahoo.com/mrss/',
  snf: 'http://www.smartnews.be/snf',
};

// Tags SmartNews renders in SmartView. Everything else is unwrapped (children kept) or removed.
const ALLOWED = new Set(['p','h2','h3','h4','ul','ol','li','a','img','figure','figcaption','table','thead','tbody','tr','th','td','strong','em','b','i','blockquote','br']);
const DROP = 'script,style,noscript,form,input,select,textarea,button,iframe,svg,hr,' +
  // Elementor widgets on SatelliteInternet.com that are chrome, not story
  '[data-widget="breadcrumbs"],[data-widget="post-title"],[data-widget="author-credit"],[data-widget="author-bio"],' +
  '[data-widget="divider"],[data-widget="page-anchor"],[data-widget="simple-button"],.sandstone-disclaimers,' +
  // WPBakery / HSI zip-code lead-gen blocks
  '.zip-finder,.zip-finder__comp,.find-zip,.input-group';
const AFFILIATE = /(\/aff_c\b|[?&]offer_id=|^tel:|^mailto:|^sms:|go\.(highspeedinternet|satelliteinternet|cabletv)\.com|[?&]tag=[a-z0-9-]+-2\d\b|linksynergy|tkqlhce|jdoqocy|anrdoezrs|dpbolvw|sjv\.io|pxf\.io)/i;
const CTA_TEXT = /^(view (.{1,25} )?plans?|see (.{1,25} )?plans?|explore .{0,30}plans?|call \(?\d|call now|order now|shop now|get (this )?deal|check availability|sign up( for .{0,20})?|enter your zip.*|see more|(rent|buy|watch|stream)( it| now| free)?( free)? (from|on|with) .{2,30}|start (your )?free trial|try .{2,25} free)$/i;
const SHORTCODE = /\[\/?(vc_|et_pb_|su_|fusion_)[^\]]*\]/g;

export function stripShortcodes(html) {
  return html.replace(SHORTCODE, '');
}

export const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const cdata = s => '<![CDATA[' + String(s).replace(/]]>/g, ']]]]><![CDATA[>') + ']]>';
export const decode = (doc, s) => { const t = doc.createElement('div'); t.innerHTML = String(s ?? '').replace(/</g, '&lt;'); return t.textContent; };
export const rfc822 = d => new Date(d.endsWith('Z') ? d : d + 'Z').toUTCString().replace('GMT', '+0000');
export const stripUtm = u => { try { const x = new URL(u); [...x.searchParams.keys()].filter(k => /^utm_|^fbclid$|^gclid$/.test(k)).forEach(k => x.searchParams.delete(k)); return x.toString(); } catch { return u; } };

function unwrap(el) { const p = el.parentNode; if (!p) return; while (el.firstChild) p.insertBefore(el.firstChild, el); p.removeChild(el); }

// Clean one article body. Returns { html, leadCaption, issues[] }.
export function cleanBody(doc, opts = {}) {
  const root = doc.body || doc.documentElement;
  const issues = [];
  // 1) Image caption: on SI the first disclaimer after the lead image is its caption.
  let leadCaption = null;
  const firstDisc = root.querySelector('[data-widget="disclaimer"]');
  const firstImg = root.querySelector('[data-widget="simple-image"]');
  if (firstDisc && firstImg && (firstImg.compareDocumentPosition(firstDisc) & 4) && /\| *Image by|Image:|Photo/i.test(firstDisc.textContent)) {
    leadCaption = firstDisc.textContent.trim();
    const fc = doc.createElement('figcaption'); fc.textContent = leadCaption;
    const fig = doc.createElement('figure'); firstImg.parentNode.insertBefore(fig, firstImg); fig.appendChild(firstImg); fig.appendChild(fc);
    firstDisc.remove();
  }
  // Remaining disclaimers are fine print (plan footnotes) — keep as small paragraphs only if under a table.
  root.querySelectorAll('[data-widget="disclaimer"]').forEach(d => { const p = doc.createElement('p'); const em = doc.createElement('em'); em.textContent = d.textContent.trim(); p.appendChild(em); if (em.textContent) d.replaceWith(p); else d.remove(); });

  // 2) Drop chrome, scripts, forms, lead-gen widgets.
  root.querySelectorAll(DROP).forEach(e => e.remove());
  root.querySelectorAll('h1').forEach(e => e.remove()); // title is already <title>
  // In-page jump menus ("On this page:") are dead text once anchor links are stripped.
  root.querySelectorAll('p,div,strong,b,h2,h3,h4').forEach(e => {
    if (!e.isConnected || !/^on this page:?$/i.test(e.textContent.trim())) return;
    let host = e; while (host.parentNode && host.parentNode !== root && host.parentNode.textContent.trim() === e.textContent.trim()) host = host.parentNode;
    const next = host.nextElementSibling;
    if (next && /^(ul|ol|p)$/i.test(next.tagName) && next.textContent.length < 400) next.remove();
    host.remove();
  });

  // 3) Affiliate / CTA links: button-styled links are CTAs by definition; unwrap affiliate text links; remove pure-CTA links.
  root.querySelectorAll('a[class*="button"],a[class*="btn"]').forEach(a => a.remove());
  root.querySelectorAll('a').forEach(a => {
    const href = (a.getAttribute('href') || '').trim();
    const txt = a.textContent.replace(/\s+/g, ' ').trim();
    if (CTA_TEXT.test(txt) || (!txt && !a.querySelector('img'))) { a.remove(); return; }
    if (AFFILIATE.test(href) || a.classList?.contains('provider-link')) { unwrap(a); return; }
    if (href.startsWith('#') || !href) { unwrap(a); return; }
    let abs = href; if (opts.base) { try { abs = new URL(href, opts.base).toString(); } catch {} }
    a.setAttribute('href', stripUtm(abs));
  });
  // Leftover CTA text in cells/paragraphs
  // (table cells are emptied, not removed, so columns stay aligned for step 4)
  root.querySelectorAll('td,th,p,div,span').forEach(e => { if (CTA_TEXT.test(e.textContent.replace(/\s+/g, ' ').trim()) && !e.querySelector('img')) { if (/^t[dh]$/i.test(e.tagName)) e.textContent = ''; else e.remove(); } });

  // 4) Tables: drop "See more"/CTA columns and brand-logo images in cells; keep the data.
  root.querySelectorAll('table').forEach(t => {
    const rows = [...t.querySelectorAll('tr')];
    if (!rows.length) return;
    const head = [...rows[0].children].map(c => c.textContent.replace(/\s+/g, ' ').trim());
    const kill = head.map((h, i) => /^(see more|more|details|link)$/i.test(h) || rows.slice(1).every(r => !r.children[i] || !r.children[i].textContent.trim()) ? i : -1).filter(i => i >= 0).reverse();
    rows.forEach(r => kill.forEach(i => r.children[i]?.remove()));
    t.querySelectorAll('img').forEach(i => i.remove());
    // Make the first row a header row
    if (!t.querySelector('thead')) rows[0].querySelectorAll('td').forEach(td => { const th = doc.createElement('th'); th.innerHTML = td.innerHTML; td.replaceWith(th); });
  });

  // 4b) House promos inside the story (newsletter sign-ups, "follow us"): SmartNews flagged these on CTV in 2025.
  const PROMO = /(subscribe to .{0,60}?newsletter|sign up for (our|the) .{0,40}?newsletter|join (our|the) .{0,30}?newsletter|get (our|the) newsletter|follow (us|cabletv\.com|highspeedinternet\.com) on)/i;
  root.querySelectorAll('p,li,div,aside,blockquote').forEach(e => { if (e.isConnected && PROMO.test(e.textContent) && e.textContent.trim().length < 400 && !e.querySelector('p,h2,h3,table')) e.remove(); });

  // 5) Images: absolute src, best size, no lazy placeholders; drop tracking pixels/icons/avatars.
  root.querySelectorAll('img').forEach(img => {
    let src = img.getAttribute('src') || img.getAttribute('data-src') || '';
    const ss = img.getAttribute('srcset') || img.getAttribute('data-srcset');
    if (ss) { const best = ss.split(',').map(s => s.trim().split(/\s+/)).filter(x => x[0]).sort((a, b) => parseInt(b[1] || 0) - parseInt(a[1] || 0))[0]; if (best) src = best[0]; }
    const w = parseInt(img.getAttribute('width') || '0');
    if (!src || src.startsWith('data:') || /\.svg(\?|$)/i.test(src) || /avatar|icon|pixel/i.test(img.className || '') || (w && w < 120)) { img.remove(); return; }
    if (opts.base) { try { src = new URL(src, opts.base).toString(); } catch {} }
    for (const at of [...img.attributes]) if (!['width', 'height', 'alt'].includes(at.name)) img.removeAttribute(at.name);
    img.setAttribute('src', src);
    if (/\.webp(\?|$)/i.test(src)) issues.push('webp-inline-image');
  });

  // 6) Whitelist tags; strip all presentational attributes.
  const walk = el => {
    for (const c of [...el.children]) {
      walk(c);
      const tag = c.tagName.toLowerCase();
      if (!ALLOWED.has(tag)) { unwrap(c); continue; }
      for (const at of [...c.attributes]) {
        const keep = (tag === 'a' && at.name === 'href') || (tag === 'img' && ['src', 'width', 'height', 'alt'].includes(at.name)) || ((tag === 'td' || tag === 'th') && ['colspan', 'rowspan'].includes(at.name));
        if (!keep) c.removeAttribute(at.name);
      }
    }
  };
  walk(root);

  // 7) Wrap stray top-level text into <p>; remove empties. A run of text and inline tags is one sentence flow, so it
  // shares a <p>; blank lines in the text are paragraph breaks (WordPress stores them that way inside shortcodes).
  const INLINE = /^(a|em|strong|b|i|u|s|sup|sub|small|code|span|br)$/i;
  let run = null;
  const flow = before => { if (!run) { run = doc.createElement('p'); root.insertBefore(run, before); } return run; };
  for (const n of [...root.childNodes]) {
    if (n.nodeType === 8) { n.remove(); continue; }
    if (n.nodeType === 3) {
      n.textContent.split(/\r?\n[ \t\u00a0]*\r?\n/).forEach((part, i) => {
        if (i) run = null;
        if (part.trim() || (run && part)) flow(n).appendChild(doc.createTextNode(part));
      });
      n.remove();
    } else if (n.nodeType === 1 && INLINE.test(n.tagName)) flow(n).appendChild(n);
    else run = null;
  }
  const empty = () => root.querySelectorAll('p,h2,h3,h4,li,figure,blockquote,strong,em,b,i').forEach(e => { if (!e.textContent.trim() && !e.querySelector('img')) e.remove(); });
  empty(); empty();

  let html = root.innerHTML.replace(/\s*\n\s*/g, '\n').replace(/[ \t]{2,}/g, ' ').replace(/ +([,.;:!?])/g, '$1').trim();
  if (/\[\/?vc_|\[\w+ [^\]]*[”"]\]/.test(html)) issues.push('shortcode-leak');
  return { html, leadCaption, issues };
}

// How commercial is a raw body? Counted before cleaning so the cleaner can't hide a sales page.
export function commercialScore(rawHtml) {
  const aff = (rawHtml.match(/href="[^"]*(\/aff_c\b|[?&](amp;)?offer_id=|go\.(highspeedinternet|satelliteinternet|cabletv)\.com|[?&](amp;)?tag=[a-z0-9-]+-2\d\b)/gi) || []).length;
  const cta = (rawHtml.replace(/<[^>]+>/g, ' ').match(/\b(view plans|check availability|order (now|online)|call now|shop now|get (this )?deal)\b/gi) || []).length;
  return { aff, cta };
}

// Among posts matching a series pattern (e.g. a weekly tracker), keep only the newest.
export function keepLatestOfSeries(posts, patterns = []) {
  const seen = new Set();
  return posts.filter(p => {
    const pat = patterns.find(x => new RegExp(x, 'i').test(p.slug || ''));
    if (!pat) return true;
    if (seen.has(pat)) { p._seriesDropped = true; return false; }
    seen.add(pat); return true;
  });
}

// Decide whether a post belongs in the SmartNews feed.
export function selectPost(post, site, now = Date.now()) {
  const title = post._title || '';
  const link = post.link || '';
  const why = [];
  const cats = post.categories || [];
  const ageDays = (now - Date.parse(post.date_gmt + 'Z')) / 864e5;
  if (site.requireTagId && !(post.tags || []).includes(site.requireTagId)) why.push('missing curation tag');
  if (site.allowSlugs?.includes(post.slug)) return { ok: true, why: ['allowlisted'] };
  const allowedByPattern = (site.allowSlugPatterns || []).some(p => new RegExp(p, 'i').test(post.slug || ''));
  if (site.blockSlugs?.includes(post.slug)) why.push('blocklisted');
  if (ageDays > (site.maxAgeDays ?? 120)) why.push('too old');
  if (!allowedByPattern && site.includeCategories?.length && !cats.some(c => site.includeCategories.includes(c))) why.push('not in news/data categories');
  if (!allowedByPattern && cats.some(c => (site.excludeCategories || []).includes(c))) why.push('excluded category');
  for (const p of site.excludeTitlePatterns || []) if (new RegExp(p, 'i').test(title)) { why.push('title: ' + p); break; }
  for (const p of site.excludeLinkPatterns || []) if (new RegExp(p, 'i').test(link)) { why.push('link: ' + p); break; }
  return { ok: why.length === 0, why };
}

export function buildItem(post, body, site) {
  const fm = post._embedded?.['wp:featuredmedia']?.[0];
  const thumb = fm?.source_url || post.yoast_head_json?.og_image?.[0]?.url;
  const author = post.yoast_head_json?.author || post._embedded?.author?.[0]?.name || site.defaultAuthor;
  const desc = (post.yoast_head_json?.og_description || post._excerpt || '').trim();
  const link = stripUtm(post.link);
  const lead = thumb && !body.html.includes(thumb.replace(/\.(\w+)$/, '')) ? `<figure><img src="${esc(thumb)}" alt=""/></figure>\n` : '';
  return [
    '<item>',
    `<title>${esc(post._title)}</title>`,
    `<link>${esc(link)}</link>`,
    `<guid isPermaLink="false">${esc(site.key)}-${post.id}</guid>`,
    `<pubDate>${rfc822(post.date_gmt)}</pubDate>`,
    `<dc:creator>${esc(author)}</dc:creator>`,
    desc ? `<description>${esc(desc)}</description>` : '',
    ...(post._catNames || []).slice(0, 3).map(c => `<category>${esc(c)}</category>`),
    thumb ? `<media:thumbnail url="${esc(thumb)}"/>` : '',
    `<content:encoded>${cdata(lead + body.html)}</content:encoded>`,
    site.analytics ? `<snf:analytics>${cdata(site.analytics.replace('{{URL}}', link).replace('{{TITLE}}', post._title))}</snf:analytics>` : '',
    '</item>',
  ].filter(Boolean).join('\n');
}

export function buildFeed(site, items, lastBuild) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="${NS.content}" xmlns:dc="${NS.dc}" xmlns:media="${NS.media}" xmlns:snf="${NS.snf}">
<channel>
<title>${esc(site.title)}</title>
<link>${esc(site.link)}</link>
<description>${esc(site.description)}</description>
<pubDate>${lastBuild}</pubDate>
<language>en-us</language>
<copyright>${esc(site.copyright)}</copyright>
<ttl>${site.ttl ?? 30}</ttl>
<snf:logo><url>${esc(site.logoUrl)}</url></snf:logo>
${site.darkLogoUrl ? `<snf:darkModeLogo><url>${esc(site.darkLogoUrl)}</url></snf:darkModeLogo>` : ''}
${items.join('\n')}
</channel>
</rss>
`;
}

// Spec checks we can do offline (the hosted validator at sf-validator.smartnews.com was redirecting to smartnews.com as of Dec 2026).
export function validateFeed(xml, doc) {
  const errs = [], warns = [];
  const bytes = new TextEncoder().encode(xml).length;
  if (bytes > 1_000_000) errs.push(`feed is ${bytes} bytes (limit ~1MB)`);
  const ch = doc.querySelector('channel');
  if (!ch) return { errs: ['no <channel> / XML did not parse'], warns, bytes };
  const kid = (el, name) => [...el.children].find(c => c.tagName === name || c.tagName.toLowerCase() === name.toLowerCase());
  for (const t of ['title', 'link', 'description', 'pubDate', 'language', 'snf:logo']) if (!kid(ch, t)) errs.push(`channel missing <${t}>`);
  const d = kid(ch, 'description')?.textContent || '';
  if (d.length > 30) warns.push(`channel description is ${d.length} chars (spec: 30 or less)`);
  const items = [...ch.children].filter(c => c.tagName === 'item');
  if (!items.length) errs.push('no <item> elements');
  if (items.length > 100) warns.push(`${items.length} items (recommended ≤100)`);
  const guids = new Set();
  items.forEach((it, i) => {
    const lab = `item ${i + 1}`;
    for (const t of ['title', 'link', 'guid', 'pubDate', 'content:encoded', 'dc:creator', 'media:thumbnail']) if (!kid(it, t)) errs.push(`${lab} missing <${t}>`);
    const g = kid(it, 'guid')?.textContent; if (guids.has(g)) errs.push(`${lab} duplicate guid ${g}`); guids.add(g);
    const pd = kid(it, 'pubDate')?.textContent || '';
    if (!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}$/.test(pd)) errs.push(`${lab} pubDate not RFC822: ${pd}`);
    else if (Date.parse(pd) > Date.now() + 36e5) errs.push(`${lab} pubDate is in the future`);
    const link = kid(it, 'link')?.textContent || '';
    if (/[?&]utm_/.test(link)) errs.push(`${lab} link has UTM params`);
    const body = kid(it, 'content:encoded')?.textContent || '';
    const text = body.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length < 600) warns.push(`${lab} body only ${text.length} chars of text — may read as partial`);
    if (/\[\/?vc_|\[[a-z_]+ [^\]]*[”"]\]/.test(body)) errs.push(`${lab} body has raw shortcodes`);
    if (/<script|<iframe|<form|<input/i.test(body)) errs.push(`${lab} body has script/iframe/form`);
    if (/aff_c|offer_id=|href="tel:/i.test(body)) errs.push(`${lab} body has affiliate/tel links`);
    if (/<(p|div|td)>\s*(view plans|call now|check availability|enter your zip[^<]{0,40})\s*<\//i.test(body)) errs.push(`${lab} body has a standalone CTA block`);
    else if (/\b(view plans|call now|check availability|enter your zip)\b/i.test(text)) warns.push(`${lab} body mentions a CTA phrase in prose (review)`);
    if (/href="\//.test(body)) errs.push(`${lab} body has relative links`);
    if (/subscribe to [^<]{0,60}?newsletter|sign up for (our|the) [^<]{0,40}?newsletter/i.test(text)) errs.push(`${lab} body has a newsletter promo`);
    if (/(\.\.\.|…)\s*$/.test(text)) warns.push(`${lab} body ends with an ellipsis — truncated?`);
    const th = kid(it, 'media:thumbnail')?.getAttribute('url') || '';
    if (/\.webp(\?|$)/i.test(th)) warns.push(`${lab} thumbnail is WebP`);
  });
  return { errs, warns, bytes, items: items.length };
}
