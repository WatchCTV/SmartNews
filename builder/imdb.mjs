// Builds imdb.xml for IMDb NewsDesk from the finished ctv.xml.
// IMDb reads the article text from <description> and asks for at least 150 words, so each item
// carries a plain-text excerpt of 150+ words. Entertainment and TV/film news only: no sports or telecom.
import { readFile, writeFile } from 'node:fs/promises';
import { parseHTML } from 'linkedom';
import { DOMParser as XMLParser } from '@xmldom/xmldom';
import { esc } from './src/core.mjs';

const OUT = process.env.OUT_DIR || 'public';
const MIN = 150;
const SECTIONS = /cabletv\.com\/(entertainment|anime|news)\//;
const OFF_TOPIC = /mlb|nfl|nba|nhl|world-cup|sportsnet|gotham-fc|fcc-|bankruptcy|cyberattack|bill-pay|starlink|verizon|xfinity|comcast|spectrum|optimum|merger-announced|-deal-|prepaid|internet|wish-tv|directv|upcoming-anime-simulcasts/;
const JUNK = /^✦|fact-checked by|by signing up|privacy policy|terms and conditions|years of experience|providers near you|find the best tv|zip code|newsletter|subscribe to our|follow us|affiliate|commission|enter your|^[,;.]|sign up (now|today|for)|shop now|stay tuned|slowest internet|AI tools|bookmark this page|new titles are marked|view plans|photo:|image:|image credit/i;
const PLACEHOLDER = /dddd|HIDDEN/;
const CONTENT = 'http://purl.org/rss/1.0/modules/content/';
const parse = x => new XMLParser({ onError: (l, m) => { if (l !== 'warning') throw new Error(m); } }).parseFromString(x, 'text/xml');
const text = (n, t) => n.getElementsByTagName(t)[0]?.textContent?.trim() || '';
const words = s => s.split(/\s+/).filter(Boolean).length;

const doc = parse(await readFile(`${OUT}/ctv.xml`, 'utf8'));
const items = [], skipped = [];
for (const it of Array.from(doc.getElementsByTagName('item'))) {
  const link = text(it, 'link'), title = text(it, 'title');
  const html = it.getElementsByTagNameNS(CONTENT, 'encoded')[0]?.textContent || '';
  if (!SECTIONS.test(link) || OFF_TOPIC.test(link)) { skipped.push([link, 'off topic']); continue; }
  if (PLACEHOLDER.test(html)) { skipped.push([link, 'placeholder text']); continue; }
  const { document } = parseHTML(`<html><body>${html}</body></html>`);
  const clean = s => s.replace(/\s+/g, ' ').trim();
  const paras = [];
  for (const p of document.querySelectorAll('p')) {
    // One <p> can hold several lines (e.g. an "Edited and fact-checked by" note above the story).
    for (const line of p.textContent.replace(/✦ Edited and fact-checked by[^.]*\.(\s*Status:\s*Verified [\d/]+)?/, '').split('\n')) {
      const s = clean(line);
      if (words(s) >= 8 && !JUNK.test(s) && /[.!?…][”"’)]*$/.test(s)) paras.push(s);
    }
    if (words(paras.join(' ')) >= MIN) break;
  }
  const desc = paras.join('\n\n');
  if (words(desc) < MIN) { skipped.push([link, `only ${words(desc)} words`]); continue; }
  const img = document.querySelector('img')?.getAttribute('src') || '';
  if (!img) { skipped.push([link, 'no image']); continue; }
  items.push(`<item>
<title>${esc(title)}</title>
<link>${esc(link)}</link>
<guid isPermaLink="true">${esc(link)}</guid>
<pubDate>${text(it, 'pubDate')}</pubDate>
<dc:creator>${esc(text(it, 'dc:creator'))}</dc:creator>
<description>${esc(desc)}</description>
<media:content url="${esc(img)}" medium="image"/>
</item>`);
}
const xml = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
<title>CableTV.com</title>
<link>https://www.cabletv.com</link>
<description>TV, streaming and movie news</description>
<language>en-us</language>
<copyright>© Clearlink. All rights reserved.</copyright>
<pubDate>${text(doc, 'pubDate')}</pubDate>
${items.join('\n')}
</channel>
</rss>
`;
parse(xml);
skipped.forEach(([l, w]) => console.log('skip', w, l));
console.log(`imdb items: ${items.length}`);
if (!items.length) throw new Error('imdb.xml would be empty; keeping the last good file');
await writeFile(`${OUT}/imdb.xml`, xml);
