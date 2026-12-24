// Builds SmartFormat 2.2 feeds for CableTV.com, HighSpeedInternet.com and SatelliteInternet.com
// from each site's WordPress REST API. Output goes to ./public for GitHub Pages.
//   node build.mjs            build all sites
//   node build.mjs hsi si     build only these
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { parseHTML, DOMParser as LDOMParser } from 'linkedom';
import { DOMParser as XMLParser } from '@xmldom/xmldom';
import { Resvg } from '@resvg/resvg-js';
import { stripShortcodes, cleanBody, selectPost, buildItem, buildFeed, validateFeed, rfc822, decode, commercialScore, keepLatestOfSeries } from './src/core.mjs';

const cfg = JSON.parse(await readFile(new URL('./config.json', import.meta.url)));
const only = process.argv.slice(2);
const UA = 'Mozilla/5.0 (compatible; ClearlinkSmartFormatBuilder/1.0)';
const OUT = process.env.OUT_DIR || 'public';
await mkdir(`${OUT}/logos`, { recursive: true });

const getJSON = async u => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.json(); };
const getText = async u => { const r = await fetch(u, { headers: { 'User-Agent': UA } }); if (!r.ok) throw new Error(`${r.status} ${u}`); return r.text(); };

// 700x100 transparent PNG, logo left-aligned and vertically centered (SmartFormat <snf:logo> recommendation).
function renderLogo(svgText, { dark = false } = {}) {
  let svg = svgText;
  if (!/xmlns=/.test(svg)) svg = svg.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const probe = new Resvg(svg, { fitTo: { mode: 'height', value: 70 } }).render();
  const w = Math.min(probe.width, 680), h = Math.round(probe.height * (w / probe.width));
  const inner = Buffer.from(svg).toString('base64');
  const frame = `<svg xmlns="http://www.w3.org/2000/svg" width="700" height="100">
    ${dark ? '<defs><filter id="w"><feColorMatrix type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  0 0 0 1 0"/></filter></defs>' : ''}
    <image href="data:image/svg+xml;base64,${inner}" x="10" y="${Math.round((100 - h) / 2)}" width="${w}" height="${h}" ${dark ? 'filter="url(#w)"' : ''}/></svg>`;
  return new Resvg(frame, { fitTo: { mode: 'original' } }).render().asPng();
}

async function logoFor(site) {
  if (site.logoUrl) return site;
  let svg;
  if (site.logoSvgUrl) svg = await getText(site.logoSvgUrl);
  else if (site.logoFromHomepage) {
    const { document } = parseHTML(await getText(site.base + '/'));
    svg = [...document.querySelectorAll(site.logoFromHomepage.selector)].find(s => {
      const vb = (s.getAttribute('viewBox') || '').split(/\s+/).map(Number);
      return vb.length === 4 && vb[2] / vb[3] >= (site.logoFromHomepage.minAspect || 3);
    })?.outerHTML;
  }
  if (!svg) throw new Error(`${site.key}: could not find logo SVG`);
  await writeFile(`${OUT}/logos/${site.key}.png`, renderLogo(svg));
  await writeFile(`${OUT}/logos/${site.key}-dark.png`, renderLogo(svg, { dark: true }));
  return { ...site, logoUrl: `${cfg.pagesBase}/logos/${site.key}.png`, darkLogoUrl: `${cfg.pagesBase}/logos/${site.key}-dark.png` };
}

const report = { built: new Date().toISOString(), sites: {} };
let failed = false;

for (let site of cfg.sites) {
  if (only.length && !only.includes(site.key)) continue;
  console.log(`\n=== ${site.key} (${site.base})`);
  try {
    site = await logoFor(site);
    const cats = {};
    (await getJSON(`${site.base}/wp-json/wp/v2/categories?per_page=100&_fields=id,name`)).forEach(c => cats[c.id] = c.name);
    const { document: d0 } = parseHTML('<html><body></body></html>');

    // 1) Lightweight list of recent posts (no bodies) — full responses with bodies run ~4.5 MB per 100 posts.
    const qs = site.includeCategories?.length ? `&categories=${site.includeCategories.join(',')}` : '';
    const list = [];
    for (let page = 1; page <= 3; page++) {
      const batch = await getJSON(`${site.base}/wp-json/wp/v2/posts?per_page=100&page=${page}${qs}&_fields=id,slug,title,link,date_gmt,categories,tags`).catch(() => []);
      list.push(...batch); if (batch.length < 100) break;
    }

    // 2) Select. Over-select (x2) because the commercial gate below can still drop posts.
    list.sort((a, b) => b.date_gmt.localeCompare(a.date_gmt));
    const series = keepLatestOfSeries(list, site.seriesKeepLatest);
    const picked = [], skipped = list.filter(p => p._seriesDropped).map(p => ({ title: decode(d0, p.title.rendered).trim(), why: 'older entry in a weekly series' }));
    for (const p of series) {
      p._title = decode(d0, p.title.rendered).trim();
      const s = selectPost(p, site);
      if (s.ok && picked.length < (site.maxItems || 50) * 2) picked.push(p.id);
      else if (!s.ok) skipped.push({ title: p._title, why: s.why.join('; ') });
    }

    // 3) Full content only for the picked posts.
    const full = [];
    for (let i = 0; i < picked.length; i += 20) {
      const ids = picked.slice(i, i + 20).join(',');
      full.push(...await getJSON(`${site.base}/wp-json/wp/v2/posts?include=${ids}&per_page=20&_embed=wp:featuredmedia`));
    }
    const want = new Set(picked);
    full.splice(0, full.length, ...full.filter(p => want.has(p.id)));
    full.sort((a, b) => b.date_gmt.localeCompare(a.date_gmt));

    const kept = [];
    for (const p of full) {
      p._title = decode(d0, p.title.rendered).trim();
      const cs = commercialScore(p.content.rendered);
      if (cs.aff > (site.maxAffiliateLinks ?? Infinity) || cs.cta > (site.maxCtas ?? Infinity)) { skipped.push({ title: p._title, why: `too commercial (${cs.aff} affiliate links, ${cs.cta} CTAs)` }); continue; }
      if (kept.length >= (site.maxItems || 50)) break;
      p._excerpt = decode(d0, p.excerpt?.rendered?.replace(/<[^>]+>/g, '') || '').replace(/\s*\[…\]|\s*\[&hellip;\]/g, '…').trim();
      p._catNames = (p.categories || []).map(c => cats[c]).filter(Boolean);
      const { document } = parseHTML(`<html><body>${stripShortcodes(p.content.rendered)}</body></html>`);
      const body = cleanBody(document, { base: site.base });
      kept.push({ p, body, item: buildItem(p, body, site) });
    }

    const lastBuild = kept.length ? rfc822(kept[0].p.date_gmt) : new Date().toUTCString().replace('GMT', '+0000');
    const xml = buildFeed(site, kept.map(k => k.item), lastBuild);
    // Strict well-formedness check (xmldom), then structural checks (linkedom XML DOM).
    new XMLParser({ onError: (lvl, msg) => { if (lvl !== 'warning') throw new Error('XML not well-formed: ' + msg); } }).parseFromString(xml, 'text/xml');
    const v = validateFeed(xml, new LDOMParser().parseFromString(xml, 'text/xml'));

    // Only replace the published file when the new build is clean; otherwise the last good feed stays up.
    if (!v.errs.length && kept.length) await writeFile(`${OUT}/${site.out}`, xml);
    else console.log(`  kept previous ${site.out} (new build had errors)`);
    report.sites[site.key] = { feed: `${cfg.pagesBase}/${site.out}`, items: kept.map(k => ({ title: k.p._title, link: k.p.link, date: k.p.date_gmt, issues: k.body.issues })), skipped, validation: v };
    console.log(`items: ${kept.length}, skipped: ${skipped.length}, bytes: ${v.bytes}`);
    v.errs.forEach(e => console.log('  ERROR', e)); v.warns.forEach(w => console.log('  warn ', w));
    if (v.errs.length || !kept.length) failed = true;
  } catch (e) {
    console.error(`${site.key} failed:`, e.message); failed = true;
    report.sites[site.key] = { error: e.message };
  }
}

await writeFile(`${OUT}/report.json`, JSON.stringify(report, null, 2));
await writeFile(`${OUT}/index.html`, `<!doctype html><meta charset="utf-8"><title>Clearlink SmartFormat feeds</title>
<style>body{font:15px/1.5 system-ui;max-width:760px;margin:40px auto;padding:0 16px}li{margin:4px 0}</style>
<h1>Clearlink SmartFormat feeds</h1><p>Built ${report.built}</p><ul>
${Object.entries(report.sites).map(([k, s]) => `<li><b>${k.toUpperCase()}</b> — ${s.error ? 'ERROR: ' + s.error : `<a href="${s.feed}">${s.feed}</a> · ${s.items.length} items · ${s.validation.errs.length} errors · ${s.validation.warns.length} warnings`}</li>`).join('\n')}
</ul><p><a href="report.json">Full report (kept/skipped items and reasons)</a></p>`);
if (failed) { console.error('\nOne or more feeds failed validation.'); process.exitCode = 1; }
