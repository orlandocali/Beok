# BEOK Release 2 deployment runbook

This document is documentation only. Do not deploy or push from this repository.

## Pre-upload checklist

- Build both environment ZIPs from a clean committed tree:
  `node tools/release.mjs --env=both`. Use `--env=staging` or
  `--env=production` to build only one.
- Verify staging contains all five locales and `noindex`; production includes
  reviewed Spanish and English plus public, noindex French, German and Portuguese previews.
- Keep a copy of the previous production ZIP outside the repository.
- Verify `index.html` is at the root of each ZIP and entries use forward slashes.
- Run the package checks, SEO checks, and contrast script.
- No price is published; "update the price" is not needed.

## Manual ZIP upload order

Owner/dashboard steps are to be confirmed by the owner:

1. Upload the staging ZIP to the staging environment without a wrapper folder.
2. Verify all five locale pages, `noindex`, links, and the single manual Cloudflare
   Web Analytics beacon before proceeding.
3. Upload the production ZIP to the production environment only after staging passes.
   It contains the reviewed Spanish and English pages and the three preview pages.
4. Confirm each upload is asset-only: no Worker script, Functions, or SSR configuration
   is added, and do not enable automatic beacon injection.

The staging ZIP includes `X-Robots-Tag: noindex` rules for the project's
`pages.dev` host and its version or branch subdomains; the production ZIP does
not. Check the actual staging URL with `curl.exe -I` after upload: Cloudflare
applies `_headers` to static assets, not responses from Functions. The staging
`robots.txt` also blocks crawling, so crawlers may not see the header or remove
previously indexed URLs until crawling is allowed. Neither mechanism is access
control.

## Post-deploy verification

Run:

```powershell
curl.exe -I https://www.beoknatura.com/
curl.exe -I https://www.beoknatura.com/assets/js/main.js
curl.exe -I https://www.beoknatura.com/assets/img/beok-jar-box.webp
curl.exe -I https://www.beoknatura.com/assets/fonts/montserrat-latin.woff2
curl.exe -I https://www.beoknatura.com/robots.txt
curl.exe https://www.beoknatura.com/sitemap.xml
curl.exe https://www.beoknatura.com/
curl.exe https://www.beoknatura.com/en/
curl.exe https://www.beoknatura.com/fr/
curl.exe https://www.beoknatura.com/de/
curl.exe https://www.beoknatura.com/pt/
```

Confirm `200` or `304`, appropriate `Content-Encoding`, and `Cache-Control` values.
Using the curl responses and each page's browser view-source, verify `/` and
`/en/` have no `noindex` in HTML or headers and appear in the sitemap and
reviewed hreflang cluster. Verify `/fr/`, `/de/`, and `/pt/` have `noindex, follow`,
do not appear in the sitemap or any hreflang cluster, and have no hreflang links
of their own. Confirm robots.txt does not disallow the preview pages.

Open the real site in Chrome, Safari, and Instagram's in-app browser. Test the English
toggle, theme toggle, FAQ, anchors, sticky header, email link, WhatsApp link, and contact block.

## Rollback

Re-upload the previous production ZIP in the Cloudflare dashboard.

## Owner dashboard tasks

- Create an apex redirect: `https://beoknatura.com/*` to
  `https://www.beoknatura.com/${1}` with a `301`, preserving the query string.
  Test with a `302` first if permitted.
- Enable Always Use HTTPS.
- Redirect `pagina.beoknatura.com` to `https://www.beoknatura.com/` for a few weeks,
  then remove the staging site.
- Add the domain property to Search Console and submit
  `https://www.beoknatura.com/sitemap.xml`.
- Use UTM-tagged links for the Instagram and Facebook bios.
