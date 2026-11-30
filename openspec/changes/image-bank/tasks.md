## 1. Bank
- [x] 1.1 `tooling/image-bank/build.mjs`, the manifest with about 120 curated CC0 entries (104 after human review: 110 fetched, 6 excluded for visible text or logos, alt text rewritten from the photographs in `curation.json`), `npm run image-bank:fetch` with sha256 verification, the gitignored files folder, and a contact sheet for human review.

## 2. Product
- [x] 2.1 Server catalog and file routes with verification.
- [x] 2.2 Domain `bank:` asset ids; wire schema `image` kind with the offered-id enum; ranking subset in the prompt; rejection of non-offered ids.
- [x] 2.3 Image rendering in canvas, live draft, replay and geometry review, with a missing-file placeholder.
- [ ] 2.4 Vue, native and Figma export handling with attribution. Vue (bundled files, `ATTRIBUTION.md`) and native (`imageBank` provenance) are done. Figma still reports an explicit omission: the plugin script skips image nodes, and embedding through `figma.createImage` needs a runtime change that has not been verified in Figma.
- [x] 2.5 Photography-first brief guidance.

## 3. Acceptance
- [ ] 3.1 Real Claude Haiku and Codex page runs that use bank photographs, with render review, export check and an independent QA review.
