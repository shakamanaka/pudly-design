## ADDED Requirements

### Requirement: Fluid typography tokens
A typography token MAY declare `fluid: { minPx, maxPx }`, with `0 < minPx <= fontSizePx <= maxPx`. Renderers SHALL clamp the size between `minPx` and `maxPx`, scaling linearly with the page width so that the size reaches `maxPx` at 1440 px. An explicit `textStyle.fontSize` on a node SHALL override the fluid size. Validation SHALL reject a malformed `fluid` value.

#### Scenario: Poster headline at three widths
- **WHEN** a text node uses `typography.poster` (fluid 56–152 px)
- **THEN** its rendered font size is 56 px at 375 px, about 81 px at 768 px and 152 px at 1440 px, in the canvas and in the Vue export

#### Scenario: Invalid fluid range
- **WHEN** a document declares a typography token with `minPx` greater than `maxPx`
- **THEN** document validation fails with a diagnostic on that token

### Requirement: Editorial token set
New documents SHALL include the `typography.poster`, `typography.display-serif`, `typography.numeral`, `typography.eyebrow` and `typography.lead` tokens.

#### Scenario: Tokens offered to agents
- **WHEN** a page run starts on a new document
- **THEN** the design-system context lists the editorial tokens with their roles

### Requirement: Art-direction guidance
For page intent, the brief SHALL include art-direction guidance on scale contrast, full-bleed photography with veiled copy, use of the width, a lane-breaking element, editorial devices and varied media sizes. It SHALL NOT ask for concision on long, art-directed prompts.

#### Scenario: Long art-directed prompt
- **WHEN** a page prompt longer than 100 characters is sent
- **THEN** the brief contains the art-direction section and no node-count concision line
