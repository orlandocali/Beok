# BEOK

BEOK is a multilingual product site for a natural cream deodorant. It is a
static site: the build generates locale pages and deployable ZIPs for manual
upload to Cloudflare static asset hosting.

## Tech stack and project map

- HTML template, CSS, and vanilla JavaScript; no frontend framework or backend.
- Self-hosted GSAP 3.13.0 and ScrollTrigger for animation; Cloudflare Web
  Analytics for site analytics.
- Node.js built-in modules for building, local live reload, tests, and ZIP
  packaging; Python and Pillow are optional image-processing tools.
- `src/index.template.html` is the page template; `locales/` contains
  translations and `site.config.json` controls locale status and site URLs.
- `assets/` contains styles, scripts, fonts, and images; `build.mjs` generates
  `dist/`; `tools/` contains development, release, and validation scripts.
- Cloudflare `_headers`, generated robots metadata, and the sitemap control
  caching and indexing. See `DEPLOY.md` for the manual staging-first rollout.

## Build and local development

Create release ZIPs locally with:

```text
node tools/release.mjs --env=staging
node tools/release.mjs --env=production
node tools/release.mjs --env=both
```

The last command builds staging first, then production. ZIPs are written to
`release/` for manual upload; nothing is deployed automatically. The existing
`node tools/package.mjs --env=staging|production` command also builds,
validates, and packages one environment. Packaging rejects
deployable files containing `TODO`, `example.com`, `localhost`, or `127.0.0.1`
and refuses an environment mismatch in the ZIP name.

For local development run `node tools/dev.mjs` and open
`http://127.0.0.1:4173/`. Changes to the template, locales, assets, build script,
site configuration, or headers rebuild the staging site and reload open pages.
Use `--env=production` to preview production or `--port=4200` to change the
port. Stop with Ctrl+C. This is a local development server, not a Cloudflare
headers emulator. It rebuilds `dist/`, so do not run it alongside packaging or
another build. A standalone build is `node build.mjs --env=staging` or
`--env=production`. Generated ZIPs and `dist/` are ignored by Git.

The former repository-root `index.html` is retained only as
`legacy/index.html`; it does not feed the build and `legacy/` is excluded from
packaging.

Run the focused development and locale checks with
`node --test tools/dev.test.mjs tools/locale-status.test.mjs`.
The locale-status test builds production and changes statuses in a temporary
fixture. Run it separately from staging-only release work, then confirm
`git status --short` shows no changes to `site.config.json` or `locales/`
from the test.

## Locales and review

Locale configuration is in `site.config.json`, in display order:

- `draft`: included only in staging.
- `preview`: publicly reachable in production, including the language menus, but
  sends `noindex, follow` and is excluded from the sitemap and hreflang cluster.
  Preview pages are public and request no indexing until reviewed; `noindex` is
  not access control.
- `reviewed`: included in production and the reviewed-locale indexing metadata.

Staging contains every locale with `noindex, nofollow`. To prepare a review, run
`node tools/export-review.mjs fr de pt` and save its tab-separated output. The
reviewer reads Spanish and the target language side by side, paying particular
attention to allergen, safety, and children's text. After the locale JSON is
committed, the reviewer supplies `review/<locale>.signoff.json` with non-empty
`reviewer`, `role`, `date` (ISO `YYYY-MM-DD`), `scope` (`"full page"`), and
`notes` fields. The date must be on or after the locale JSON's latest commit date.
Run `node tools/set-status.mjs <locale> reviewed`; it validates the sign-off and
requires a clean locale file. Commit the status and sign-off, rebuild both ZIPs,
then follow the staging-first upload order in `DEPLOY.md`. Use `draft` or
`preview` with the same command to change to either status without sign-off.

Each locale's `buy` config has an HTTPS `amazon` URL or `null`, `whatsapp`
and `email` booleans, and an owner-facing `note`. Email must remain enabled.
When Amazon is null, its link is omitted and the no-Amazon purchase line is used.
When WhatsApp is disabled, its links and message are omitted; the purchase line
is also omitted if it would otherwise advertise WhatsApp.

## Product content and safety copy

Product content uses `about.*`, `precautions.*`, and `faq.*` keys, including
`faq.aluminum.*`, `faq.irritation.*`, and `faq.sensitive.*`. `buy.price` and
`buy.priceNote` are shown only when Amazon is enabled (and the WhatsApp purchase
line is shown).

Do not publish a price number: Amazon's price changes and is not editable here.
Make no shipping claims for any country and do not mention a spoon, which is not
included. Usage is about 2 cm per underarm, applied with two fingers. Do not
make microbiology, stability, shelf-life, or regulatory claims; the PDF datasheet
marks these as pending. The flyer and PDF datasheet are the sources of truth.
Text beyond them (extra precautions, children's wording, and the three additional
FAQs) requires client approval before production. A native reviewer must review
allergen, safety, and children's text in every locale.

## Layout notes

`#sobre` contains a facts strip, a Beneficios card, and Ideal para chips from
`about.ideal1` through `about.ideal5`. At 1000px and wider, `.how-to-use-group`
places usage and precautions side by side; below that they stack. Precautions
use two list columns from 700px upward. The buy line has a main line and an
Amazon-only note.

For element screenshots, hide the header, `.mobile-action`, and `.skip-link`,
and force reveals visible before capture.

## Token-based contrast checks

Run `node tools/contrast-check.mjs` from the repository root. The script reports
the contrast ratio for documented text and UI token pairs and exits with status 1
when a required pair fails WCAG 2.2 AA.

To add a token pair, append a row to the `pairs` array in
`tools/contrast-check.mjs` with the selector label, theme, foreground hex,
background hex, and required ratio (4.5 for normal text or 3 for large text and UI components).

To regenerate responsive WebP variants during development, run
`python tools/generate-image-variants.py` (requires Pillow; no browser/runtime dependency).
The script uses Lanczos resizing and WebP quality 82 (75 for legacy layer variants).
The owner-supplied
`assets/img/presentacion.jpg` is converted to the existing
`assets/img/beok-jar-box.webp` path and its responsive variants.

Structured data must match visible page content. Do not invent prices or ratings.

### Hero images

The hero is a static responsive photo. Replace `assets/img/main.png` with a
3200×1800 desktop image (minimum 2400×1350) and `assets/img/main_mobile.png`
with a 1200×1800 mobile image (minimum 1080×1620), then run
`python tools/generate-hero-variants.py`. The script never upscales and produces
WebP variants at quality 78 desktop and 72 mobile. Source PNGs are excluded from
the build; rerun the script after every replacement.

### Color roles

| Role | Light | Dark |
| --- | --- | --- |
| Page | cream `#fefef5` | deep teal `#071f26` |
| Headings | purple `#76428c` | lilac `#b299d8` on page |
| Body | purple | lime `#e7ffc8` |
| Secondary and links | purple | mint `#b1ffd3` |
| Buttons | lime / purple text | mint / deep teal text |
| Cards | lime / purple text | teal `#0c5466` / lime body, mint title |
| Marquee | purple / lime | teal / lime |
| Buy and FAQ | teal / lime, mint links | teal / lime, mint links |
| Header and footer | cream / purple | teal / lime, mint links |

Deep teal `#071f26` is the only color outside the six approved palette colors.
Lilac on teal or on light backgrounds is decoration only, not text.

## Visual motion and performance

The hero has no animation. The remaining motion system is intentionally small:

- Reveal once on entry with `IntersectionObserver`, then unobserve or stop listening.
- Animate only `transform` and `opacity`. Ingredient SVG strokes may animate
  `stroke-dashoffset`.
- Keep individual delays at 80 ms or less and durations between 400 and 700 ms.
- Keep content visible with JavaScript disabled and with reduced motion enabled.
- Do not add a scroll library, parallax, WebGL, video, particle effect, backdrop
  blur, large element filter, or blanket `will-change`.
- The two marquees are the only looping animations; the observer pauses either
  one while its band is offscreen.
The photo hero changes first-view transfer and LCP, so performance must be
re-baselined before comparing future changes.

Run:

```text
node tools/release.mjs --env=staging
node tools/perf-probe.mjs --build=dist --url=/pt/?qa=final --out=perf/candidate.json
node tools/perf-probe.mjs --compare perf/baseline-release2.json perf/candidate.json
node tools/font-coverage.mjs
```

The probe uses the local Edge/Chrome installation through CDP. Set `BROWSER_PATH`
if neither default browser path is available. The probe reports a median and
standard deviation from five runs.

## Adding visual content

### Ingredient icon

Add a decorative inline SVG beside the ingredient image in
`src/index.template.html`. Reuse the `ingredient-sketch` class, keep it
`aria-hidden="true"`, set `pathLength="1"` on the path, and keep the complete
icon under 1.5 KB. Add `data-reveal` to the card so the shared observer starts
its photo and stroke animations. Delays between card icons must stay at 80 ms
or less. Do not add external SVG files for each small icon.

### Band phrase

All primary-band text comes from the locale keys `marquee.well` and
`marquee.scent`. The ingredient band uses the existing `ingredient.*` name
keys. Add or change the key in all five locale JSON files, preserve an exact
duplicate half in the track so the loop remains seamless, and run
`locale-check.mjs` plus `font-coverage.mjs`.

## Approval and verification limits

The owner approved Fraunces, all five ingredient tones, the compact mobile
header/sticky action, and rollout ideas 1-8. A future logo/wordmark change,
brand-color replacement, contact-content change, or different header/action
layout still needs owner approval.

Real phones, iPhone/Instagram WebView, and Chrome 79 rendering could not be
tested. Existing flex `gap`, `aspect-ratio`, `inset`, individual `translate`,
`svh`, and the pre-existing scroll-driven progress treatment were found but
not changed as part of Release 3.
