# Release 3 checkpoint proposal

Status: checkpoint document. The owner approved Fraunces, all five tones, the
compact mobile header/sticky action, and ideas 1-8. The approved rollout was
completed after this proposal was recorded.

## Font

Fraunces is the selected display face for headlines. The source is the official
Google Fonts repository:
`google/fonts` at `ofl/fraunces`, under the SIL Open Font License. The shipped
file is `assets/fonts/fraunces-latin.woff2` and the license is in
`licenses/Fraunces-OFL.txt`.

The variable source was pinned to `opsz 24`, `SOFT 0`, `WONK 1`, and `wght
560`, then subset with FontTools. The resulting WOFF2 is **25,168 bytes**. The
fallback is local Georgia with a Fraunces metric-adjusted fallback face.
`tools/font-coverage.mjs` checks 142 source/uppercase/required characters across
Fraunces, Roboto, and Montserrat, including the requested European punctuation
and glyphs. All three pass.

Only **Fraunces and Montserrat** are preloaded because they are the two faces
needed above the fold. Roboto remains self-hosted for lower-page UI typography.
Instrument Serif was not needed.

## Proposed palette and type

`proposal-tokens.css` defines light/dark pairs without applying them site-wide.
Every normal-text pair passes at 4.5:1:

| Tone | Light | Contrast | Dark | Contrast |
|---|---:|---:|---:|---:|
| Almond | `#f1dfc5` with brand ink | 5.50:1 | `#3f2c21` with light ink | 12.26:1 |
| Coconut cream | `#fff9e8` with brand ink | 6.82:1 | `#24332f` with light ink | 12.29:1 |
| Beeswax gold | `#f0c96a` with brand ink | 4.53:1 | `#5a4519` with light ink | 8.49:1 |
| Cornstarch | `#ece8d4` with brand ink | 5.83:1 | `#3c3b2d` with light ink | 10.53:1 |
| Bicarbonate tint | `#dde9e5` with brand ink | 5.76:1 | `#233a3b` with light ink | 11.23:1 |

Proposed fluid scale:

- Hero display: `clamp(3rem, 9vw, 6.5rem)`.
- Section display: `clamp(2.25rem, 6vw, 4.5rem)`.
- Body: `clamp(1rem, .95rem + .25vw, 1.125rem)`.
- Small body: `clamp(.875rem, .85rem + .15vw, 1rem)`.

The 48 px hero floor and 36 px section floor keep the German headlines
controlled at 360 px. Long words retain `overflow-wrap: break-word`.

## Section treatment

| Section | Visual change | Motion | Estimated cost / risk |
|---|---|---|---|
| Hero | Fraunces headline; retain the existing exploded jar and mobile settle | One-time word masks; 0.06 s stagger | **25 KB font**, 0.3 KB Brotli JS/CSS/HTML; headline fallback must stay metric-safe |
| First band | Keep the current brand statement and rotation | Existing offscreen-paused marquee | No new cost |
| Ingredients | Almond/cream tint, stronger image framing, small ingredient sketch | Photo 1.12 to 1, one icon stroke draw, tint opacity | About 0.4 KB Brotli for first prototype; 4 more icons must each stay under 1.5 KB |
| Usage / benefits | Use the tint system and tighter display headings | One entry reveal only if approved | Low; do not animate the instruction list |
| Community | Keep the editorial photo layout; optional small organic divider | One reveal at most | Low; photo is the expensive asset and already exists |
| Buy / contact | Contact content and logic remain unchanged | None proposed | Zero behavior/copy risk |
| FAQ | Retain native disclosure and copy | Progressive height expansion only; snap open where unsupported | Small JS/CSS; interaction test required |
| Footer | Reuse body type and current contact links | None | No change unless palette/header choice requires it |

## Ten-idea verdicts

1. **Headline word masks — approve for rollout.** CSS transform plus
   IntersectionObserver; no-JS and reduced-motion versions remain visible.
2. **Ingredient cards/icons — approve the pattern, choose how many.** The
   almond photo and 227-byte inline icon are prototyped. Five icons are
   estimated at roughly 1.5 KB total; they draw one at a time.
3. **Second marquee — approve.** Reuses the band, reverses direction, uses locale
   ingredient keys and Fraunces, and pauses offscreen.
4. **Section tint shifts — approve selectively.** The ingredients-to-almond
   opacity tint is prototyped; avoid tinting every section.
5. **Organic dividers/blobs — divider only; defer grain.** Small inline SVG
   shapes are suitable. The grain texture is optional and should be added only
   if a measured ≤6 KB tile has a zero-or-better LCP/scroll result.
6. **Compact header + sticky action — NEEDS APPROVAL.** See the 390 px static
   mock. The one-row header and post-hero bottom bar change layout. The bar
   requires 44 px targets, a locale-configured Amazon/WhatsApp primary action,
   safe-area support, no buy/footer overlap, and reserved bottom padding.
7. **Smooth FAQ — approve after functional testing.** Progressive enhancement
   only, with immediate native opening as the fallback.
8. **Cross-document view transitions — defer to rollout test.** Use the CSS
   opt-in behind `@supports`; keep reduced-motion off and confirm navigation is
   never delayed.
9. **Scroll-driven `animation-timeline: view()` — defer.** It remains an
   optional enhancement over the observer path, never a layout requirement.
10. **Idle jar float — do not prototype.** Last candidate only after all gates
    pass and an A/B result demonstrates no measurable scroll/LCP cost.

## Measured checkpoint

Baseline noise is from five Release 2 runs: LCP σ 177.604 ms; total transfer σ
60 B; JS transfer σ 60 B; rAF p95 σ 3.413 ms; `>33 ms` share σ 0.224 pp.

| Moment | Total transfer vs baseline | LCP | CLS | rAF p95 | >33 ms | Above baseline noise? |
|---|---:|---:|---:|---:|---:|---|
| (a) headline/font/words | +25,949 B | 720 ms (−932) | 0 | 13.9 ms (0) | 0.127% (−0.012 pp) | Transfer and LCP yes; rAF no |
| (b) almond art/tint incremental | +408 B | 724 ms (+4 vs a) | 0 | 13.9 ms (0) | 0.127% (0 pp) | Transfer yes; motion/paint metrics no |
| (c) reverse ingredient band incremental | +56 B | 796 ms (+72 vs b) | 0 | 13.9 ms (0) | 0.134% (+0.007 pp) | No material delta above noise |

Cumulative prototype result: **+26,413 B Brotli**, **−856 ms LCP**, **0 CLS**,
**13.9 ms rAF p95**, and **0.134% frames over 33 ms**. The non-font transfer
increase is 974 B, HTML is +187 B/page, and raw JS is +905 B from Release 2.
All remain inside the stated budgets.

Commits: baseline `e70cf80`; display prototype `4ca2d6f`; ingredient prototype
`cc84ef1`; marquee prototype `8c037a3`.

## Compatibility proof

The 5-locale × 4-width × 2-theme no-JS overflow matrix passes **40/40**.
Reduced-motion reports zero active animations; all primary content remains
visible. A German 390 px capture with the new mask/photo/icon/marquee treatments
disabled is in the screenshots directory and remains readable and laid out.

Existing newer CSS uses noticed but unchanged in this release include flex
`gap`, `aspect-ratio`, `inset`, and the individual `translate` property, plus
`svh`. None were newly introduced. Fraunces metric overrides are ignored safely
by older browsers, which continue to the local/Georgia fallback. View
transitions and scroll timelines must remain guarded if approved.

Real iPhone/Instagram WebView and Chrome 79 rendering remain unverified.

## Approval requested

Before Step C, select:

1. Fraunces and the measured pinned instance, or Instrument Serif.
2. The proposed palette as displayed, with any tone exclusions.
3. Approval/rejection of the compact header and sticky bottom action.
4. Which of ideas 1-10 should roll out, in what order.

