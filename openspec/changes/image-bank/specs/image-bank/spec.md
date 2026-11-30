## ADDED Requirements

### Requirement: Curated CC0 image bank
Pudly SHALL ship a committed manifest of curated images. Every entry SHALL carry a CC0 or public-domain license, the creator, the source URL and a sha256. A fetch script SHALL download exactly the files in the manifest and verify their hashes. A missing or mismatched file SHALL be reported and SHALL NOT be served.

#### Scenario: Verified fetch
- **WHEN** the fetch script runs
- **THEN** every manifest file is downloaded and verified against its sha256. A failure names the entry and leaves no partial file.

#### Scenario: Provenance retained
- **WHEN** an image is used in a design
- **THEN** its license, creator and source URL remain available to the editor and to exports

### Requirement: Agents select bank images by id
For page and visual requests, the application SHALL offer the agent a ranked subset of at most 40 catalog entries, each with id, orientation, Spanish alt text and tags. The wire schema SHALL constrain `image` nodes to those ids. A proposal that references any other asset id SHALL be rejected before commit.

#### Scenario: Photo-led hero
- **WHEN** a user asks for a festival page with mountain imagery
- **THEN** the offered subset ranks mountain and fog photographs first, and the agent may create an `image` node with `assetId` `bank:<id>` and a fit

#### Scenario: Unknown id
- **WHEN** a proposal references a bank id that was not offered, or a non-bank asset
- **THEN** the batch is rejected with a diagnostic, and nothing is committed

### Requirement: Rendering and export of bank images
The canvas, the live draft, the build replay and the geometry review SHALL render bank images with their fit and sizing. Vue export SHALL bundle every used image file together with an attribution manifest. Native export SHALL keep the references and include an attribution manifest. Figma export SHALL embed the image bytes when the format supports image fills; otherwise it SHALL report an explicit omission.

#### Scenario: Canvas render
- **WHEN** a committed page contains a bank image with fit `cover`
- **THEN** the canvas shows the photograph cropped to its frame at 375, 768 and 1440 px, without horizontal overflow

#### Scenario: Vue export
- **WHEN** a page with bank images is exported to Vue
- **THEN** the zip contains the used image files, the components reference them with relative paths, and an attribution file lists each image's license and source

### Requirement: Photography-first guidance
The design brief SHALL tell agents to prefer bank photographs for hero, media and atmosphere, and to reserve native vectors for simple marks, dividers and icons. It SHALL ask for meaningful Spanish alt text on each image.

#### Scenario: Illustration request
- **WHEN** a page brief asks for a visual centerpiece and relevant bank photographs exist
- **THEN** the guidance directs the agent to a photograph rather than a multi-layer vector illustration, unless the user explicitly asks for vector art
