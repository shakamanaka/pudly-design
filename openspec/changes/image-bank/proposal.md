## Why
Generated pages draw their imagery as native SVG vectors. The user and the research group judge those illustrations amateurish and want real photography. Today `ImageNode` holds only a reference: no asset can render, and agents cannot create image nodes. The image strategy note (`docs/image-strategy-analysis.md`) recommends letting models select existing images by opaque id, with provenance, instead of authoring geometry.

Openverse (api.openverse.org) has no anonymous API key requirement and indexes StockSnap photographs under CC0 1.0. A probe on 2026-11-30 found good coverage across topics such as mountains, fog, festivals, architecture, food, music, ocean and workspaces, at 960 px wide. CC0 requires no attribution and allows redistribution, and Pudly records the provenance anyway.

## What Changes
- A curated local **image bank**. A committed manifest records each image's id, file, size, orientation, Spanish alt text, Spanish and English tags, dominant color, license, creator, source URL, Openverse id and sha256. Image bytes are fetched by a script into a gitignored folder and verified against those hashes.
- The local server serves bank files read-only and lists the catalog.
- Agents may create `image` nodes whose `assetId` is `bank:<id>`. The wire schema constrains ids to the catalog subset offered in that run. The application ranks the catalog by relevance to the request and offers at most 40 entries.
- The canvas, the live draft, the replay and the geometry review render bank images with `fit`. Vue export bundles the used files plus an attribution manifest. Native export keeps the references plus an attribution manifest. Figma export embeds the bytes if its format supports image fills; otherwise it reports the omission explicitly.
- The design brief prefers bank photographs for hero, media and atmosphere. Vectors are reserved for simple marks, dividers and icons.

## Capabilities
### New Capabilities
- `image-bank`: curated CC0 photography that agents select by id, rendered and exported with provenance.
### Modified Capabilities
None.

## Impact
Affects the image bank tooling and manifest, the server route, the domain validation of `bank:` asset ids, the schema and prompt (catalog subset and guidance), the agent creation kinds, the canvas image rendering, the exporters and the tests.

Out of scope: live stock search during generation, user uploads and generated raster images.
