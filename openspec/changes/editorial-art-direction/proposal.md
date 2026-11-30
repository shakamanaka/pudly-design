## Why
The live NIEBLA ALTA runs produced legible but timid pages: a 32 px "poster" headline, a photo used as a thumbnail, a narrow centered lane and an agenda that reads like an admin table. A human reviewer judged the result childish. Three product ceilings cause part of this, independent of the model:
- the largest typography token is 48 px, and no token carries tracking for labels;
- responsive rules override layout and visibility only, so a poster-scale headline that fits 1440 px overflows at 375 px;
- the brief rewards concision ("keep the composition concise") and gives no art-direction guidance on scale contrast, full-bleed photography or grid use.

## What Changes
- **Fluid typography tokens.** A typography token value may carry `fluid: { minPx, maxPx }`. Renderers size the text with `clamp(minPx, maxPx / 1440 × 100 % of the page width, maxPx)`. The canvas, the live draft, the replay and the geometry review use container query units on the artboard; the Vue export uses the same against its page root. `fontSizePx` stays the 1440 px reference size, and objective checks use `minPx` for the large-text rule.
- **Editorial token set** in the default design system:
  - `typography.poster`: condensed heavy sans, fluid 56–152 px, negative tracking;
  - `typography.display-serif`: high-contrast serif, fluid 40–96 px;
  - `typography.numeral`: condensed heavy sans, fluid 40–88 px, for dates and figures;
  - `typography.eyebrow`: 12 px label with wide tracking, for uppercase kickers;
  - `typography.lead`: serif, 20 px.
  Font stacks use system fonts with fallbacks; no font files are bundled.
- **Art-direction brief section** for page intent: a scale contrast of at least 4:1 between display and body text; a full-bleed hero photograph with copy on a solid or translucent veil panel layered in a free-layout frame; lanes of up to 1280 px using the width; at least one element that breaks the lane; editorial devices (eyebrows, captions, numerals, rules with intent); media of varied sizes instead of identical thumbnails.

## Impact
Affects the domain typography token shape and validation, the default system, the UI rendering, the Vue and Figma exporters (Figma uses `fontSizePx` at desktop), the design-quality large-text rule, the design brief and the tests. Existing documents remain valid; only new documents get the new tokens.
