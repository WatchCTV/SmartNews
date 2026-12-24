// Offline smoke test: mocks fetch with one Elementor (SI-style) and one WPBakery (HSI-style) post.
const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 50"><rect width="300" height="50" rx="8" fill="#0a5"/><text x="20" y="34" font-size="26" fill="#fff">Logo</text></svg>';
const long = 'Lorem ipsum dolor sit amet consectetur. '.repeat(30);
const si = `<div data-widget="breadcrumbs" class="breadcrumbs"><p><a href="/">Home</a></p></div><div data-widget="post-title"><h1>T</h1></div>
<div data-widget="author-credit"><img class="avatar" src="/a.jpg" width="44"> By Andreas</div>
<div data-widget="simple-image"><img src="https://x.com/i-1024.webp" srcset="https://x.com/i-300.webp 300w, https://x.com/i-1024.webp 1024w" width="1024"></div>
<div data-widget="disclaimer" class="disclaimer"><p>A dish in snow | Image by Starlink</p></div>
<div data-widget="text-content"><p><a href="https://www.satelliteinternet.com/providers/starlink/"><span>Starlink</span></a> is great. ${long}</p></div>
<div data-widget="simple-button"><a href="tel:8552881017">Call (855) 288-1017</a></div>
<table><tr><td>Provider</td><td>Price</td><td>See more</td></tr><tr><th><a href="https://go.satelliteinternet.com/aff_c?offer_id=738&aff_id=1006"><img src="https://cloud.clearlink.services/logos/viasat.svg">Viasat</a></th><td>$39.99</td><td><a href="https://go.satelliteinternet.com/aff_c?offer_id=738">View Plans</a></td></tr></table>
<div data-widget="author-bio">Written by Andreas</div>`;
const hsi = `<div class="row large-padding">[vc_column_text css=”” el_class=”rounded large-padding-full”]<p>After a year of anticipation, the $34.5B deal closed. <a class="provider-link" href="https://go.highspeedinternet.com/aff_c?offer_id=1830&amp;aff_id=1002 ">Spectrum</a> wins. ${long}</p>[/vc_column_text]</div>
<div class="row large-padding"><div class="zip-finder__comp"><p>Looking for the best internet service in your area? Enter your zip code</p><form><input></form><button>Find</button></div></div>
<div class="row">[vc_column_text css=””] What did the FCC say? [/vc_column_text]<p>The FCC said yes. <a href="https://example.gov/x?utm_source=hsi">Order</a></p></div>`;
const post = (id, slug, title, html, cats) => ({ id, slug, date_gmt: new Date(Date.now() - 864e5).toISOString().slice(0, 19), link: `https://site/${slug}?utm_source=x`, title: { rendered: title }, excerpt: { rendered: '<p>Summary text here [&hellip;]</p>' }, content: { rendered: html }, categories: cats, yoast_head_json: { author: 'Andreas Rivera', og_image: [{ url: 'https://x.com/lead.jpg' }] }, _embedded: { 'wp:featuredmedia': [{ source_url: 'https://x.com/lead.jpg' }] } });
globalThis.fetch = async u => {
  const ok = b => ({ ok: true, status: 200, json: async () => b, text: async () => (typeof b === 'string' ? b : JSON.stringify(b)) });
  if (/wp\/v2\/categories/.test(u)) return ok([{ id: 3557, name: 'News' }, { id: 20647, name: 'News' }, { id: 6474, name: 'Internet' }]);
  if (/logo-dark\.svg/.test(u)) return ok(svg);
  if (/wp\/v2\/posts/.test(u)) {
    if (/[?&]page=[23]/.test(u)) return ok([]);
    if (/satellite/.test(u)) return ok([post(1, 'alaska', 'How Long Will Alaska Wait?', si, [6474]), post(2, 'best-rv', 'Best RV Internet Options', si, [6474])]);
    if (/highspeed/.test(u)) return ok([post(3, 'cox', 'Cox Is Now Spectrum &#8212; What to Know', hsi, [20647]), post(4, 'deal', 'Get Xfinity Gigabit for $50 per Month', hsi, [20647])]);
    return ok([post(5, 'zelda', 'Zelda Movie Looks Good', si, [3557]), post(6, 'gc', 'Here Are 14 Streaming Gift Cards', si, [3557])]);
  }
  if (/highspeedinternet\.com\/$/.test(u)) return ok(`<html><header>${svg}</header></html>`);
  return { ok: false, status: 404 };
};
await import('../build.mjs');
