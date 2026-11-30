## Source
The bank is built through the Openverse API (`https://api.openverse.org/v1/images/`), anonymous, with a generic `User-Agent: Pudly-image-bank/0.1` and no personal data. Queries use `license=cc0` and `source=stocksnap`.

The file URL is `https://cdn.stocksnap.io/img-thumbs/960w/<CODE>.jpg`, the only size available. Larger sizes return 404. A landscape image is 960×640 at about 75 KB.

Wikimedia CC0 and public-domain entries may fill gaps, provided they come from the same API with the same filters.

## Manifest (`image-bank/manifest.json`, committed)
```json
{ "version": 1, "generatedAt": "…", "source": "Openverse · StockSnap (CC0 1.0)",
  "images": [ { "id": "montana-niebla-01", "file": "montana-niebla-01.jpg", "width": 960, "height": 640,
    "orientation": "landscape", "alt": "Cordillera entre niebla al amanecer", "tags": ["montaña","niebla","paisaje","mountain","fog"],
    "dominant": "#3b4652", "license": "CC0 1.0", "creator": "…", "sourceUrl": "https://stocksnap.io/photo/…",
    "openverseId": "…", "downloadUrl": "https://cdn.stocksnap.io/img-thumbs/960w/….jpg", "sha256": "…" } ] }
```
- The id is a kebab-case Spanish slug, unique, of at most 40 characters.
- Image files live in `image-bank/files/`, which is gitignored. `npm run image-bank:fetch` downloads and verifies them. `tooling/image-bank/build.mjs` builds the manifest from curated queries. It is run once, and its output is reviewed by a person before it is committed.
- **Target size:** about 120 images across about 24 themes, with mixed orientations. Themes: mountains and landscape, fog, forest, ocean and coast, city at night, architecture, interiors, cafés and food, markets, music and concerts, festivals and lights, cinema, art and museum, workshop and craft, technology and workspace, education, science, sport, travel, people from behind or at a distance (avoid identifiable close-up portraits), textures and abstracts, plants, Colombian-coffee-like rural scenes, light and neon.

## Server
- `GET /api/image-bank` returns the manifest without download URLs, and marks each entry `available` when its file is present and verified.
- `GET /image-bank/files/<file>` serves the verified files read-only, with an immutable cache header, no directory listing, and a strict name pattern.
- The startup verification result is cached.

## Domain and protocol
- `ImageNode.assetId` accepts `bank:<id>`, where the id must match `[a-z0-9-]{1,40}`. The domain validator checks the shape only. The catalog check happens in the application against the offered subset.
- The wire schema adds an `image` node kind: `{ kind: 'image', assetId: { enum: [...offered "bank:<id>"] }, fit: 'cover'|'contain'|'fill', name, size… }`. It is added to `renderedCreationKinds`. A creation is advertised only when the bank is available.
- **Ranking.** Normalize the prompt (lowercase, strip accents, tokenize). Score each entry by its tag overlap, with a small bonus for orientation diversity. Return the top 40, and always include 6 neutral fallbacks (textures and abstracts). The subset goes into the prompt as a compact line per entry: `bank:<id> · landscape · alt · tags…`.

## Rendering
- Canvas (`CanvasNode.vue` image branch): an `<img>` with `src` set to `/image-bank/files/<file>`, the `object-fit` from `fit`, the node's alt text, `loading="eager"` (the geometry review needs layout), and `decoding="async"`.
- A missing file renders a labeled placeholder, never a broken image icon.
- The resolver is a small UI module that maps `bank:<id>` to its URL and metadata. It loads the catalog once.

## Export
- **Vue:** copy the used files into `src/assets/image-bank/`, import them in the components, and add `ATTRIBUTION.md`.
- **Native:** keep the references and add an `imageBank` provenance block for the used ids.
- **Figma:** check the format. If it supports image fills, embed base64 for the used images, at most 10 MB in total. Otherwise keep the explicit omission report.

## Prompt guidance
Add a short section to the brief: prefer one strong hero photograph plus at most three supporting photographs, use `fit: cover` inside bounded frames, keep text contrast with an overlay frame or a solid panel, and give each image Spanish alt text. Vectors are for marks, rules and icons only.
