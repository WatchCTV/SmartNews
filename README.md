# Clearlink SmartNews feeds

SmartFormat 2.2 feeds for SmartNews, built from each site's WordPress REST API and served by GitHub Pages.

| Brand | Feed URL | Status |
|---|---|---|
| CableTV.com (live) | https://watchctv.github.io/SmartNews/feed.xml | **Ingested by SmartNews since Dec 2025.** Built by `fetch-feed.yml` (every 6h). |
| CableTV.com (refreshed) | https://watchctv.github.io/SmartNews/ctv.xml | Preview. News + entertainment editorial (actor rankings, weekly picks, renewals, kids, anime). Swap in after review (see below). |
| HighSpeedInternet.com | https://watchctv.github.io/SmartNews/hsi.xml | New — not yet submitted. Internet + tech news: data reports, news, AI/security/networking explainers. |
| SatelliteInternet.com | https://watchctv.github.io/SmartNews/si.xml | New — not yet submitted. |
| Internet IQ (HSI + SI) | https://watchctv.github.io/SmartNews/internet-iq.xml | New — combined HSI and SI under the Internet IQ brand (same as the YouTube channel). Items keep their own site links and bylines. |

Build status and every kept/skipped article with the reason: https://watchctv.github.io/SmartNews/ (and `report.json`).

## How it works

`builder/build.mjs` runs hourly (`.github/workflows/build-feeds.yml`):

1. Lists recent posts per site (lightweight REST call, no bodies).
2. Keeps only news and data journalism using the rules in `builder/config.json` — category include/exclude, title patterns, link patterns, plus `allowSlugs` / `blockSlugs` for one-off overrides.
3. Pulls full content for the kept posts and cleans it (`builder/src/core.mjs`):
   - strips WPBakery shortcodes, zip-finder forms, Elementor chrome (breadcrumbs, author boxes, buttons)
   - unwraps affiliate links (`go.*/aff_c`, `offer_id=`), removes `tel:`/CTA buttons and "See more"/"View Plans" table columns
   - makes every link and image absolute, keeps only SmartView-safe tags
4. Writes SmartFormat 2.2 XML with `snf:logo` / `snf:darkModeLogo`, `dc:creator` (real bylines from Yoast), `media:thumbnail`, full text in `content:encoded`.
5. Validates against the 2.2 spec. **A feed with errors is not published** — the last good file stays up and the run fails so someone notices.

The combined Internet IQ feed (`combined` in `builder/config.json`) merges the already-cleaned HSI and SI items, newest first, deduped by title. Its logo is the official channel logo from the Internet IQ logo pack, rendered to 700×100 (`logos/internet-iq.png`, `logos/internet-iq-dark.png`).

Every feed stops adding items at ~900 KB to stay under SmartFormat's ~1 MB limit (`maxBytes`).

Logos for HSI and SI are rendered from each site's header SVG to 700×100 transparent PNGs on every build (`logos/`).

## Editing what goes in

- Pull one article out: add its slug to that site's `blockSlugs`.
- Force one in: add its slug to `allowSlugs`.
- Tune the rules: `excludeTitlePatterns` (case-insensitive regex), `includeCategories` / `excludeCategories` (WP category IDs), `maxAgeDays`.
- Commercial gate: `maxAffiliateLinks` / `maxCtas` drop any post whose raw body is a sales page, even under a news or tech category (counted before cleaning).
- Recurring trackers: `allowSlugPatterns` lets a slug pattern in regardless of category; `seriesKeepLatest` keeps only the newest entry (HSI uses both for the weekly Starlink satellite count).

Push the change to `main`; the workflow rebuilds immediately.

## Swapping CTV to the refreshed feed

After review, either point SmartNews at `ctv.xml`, or keep the URL SmartNews already has by changing the CTV `out` in `builder/config.json` from `ctv.xml` to `feed.xml` and disabling `fetch-feed.yml`.

## Local run

```
cd builder && npm ci
node build.mjs            # all sites -> ./public
node build.mjs hsi        # one site
node test/mock-run.mjs    # offline self-test
```

Spec: https://publishers.smartnews.com/hc/en-us/articles/56500436151065-SmartFormat-Specification-Version-2-2
Note: the hosted validator (sf-validator.smartnews.com) was redirecting to smartnews.com as of Dec 2026, so validation is done in-repo.
