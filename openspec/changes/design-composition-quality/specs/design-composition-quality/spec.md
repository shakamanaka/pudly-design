## ADDED Requirements
### Requirement: Scope-aware shared composition brief
All supported adapters SHALL honor the authorized design prompt and share composition guidance for complete page requests without expanding scoped edits or explicit minimal component requests.
#### Scenario: Simple store page
- **WHEN** a user requests a store page with a simple prompt
- **THEN** the brief calls for coherent full-width responsive brand/navigation/hero/catalog/trust/footer composition with authored visual content
#### Scenario: Spanish page creation
- **WHEN** an empty page receives an explicit Spanish request to create a complete page
- **THEN** it receives the same page brief, quality checks and deadline as an equivalent English request, while existing document and selection scope remain authoritative
#### Scenario: Editorial reference
- **WHEN** the user supplies an art direction for a page
- **THEN** the brief encourages a dominant composition, aligned centered content lanes, typography contrast and deliberate responsive regrouping through supported semantic operations
#### Scenario: Centered bounded content
- **WHEN** a centered parent contains a fill-sized child with a maximum size on the cross axis
- **THEN** canvas positioning honors the parent alignment so the bounded child is centered, matching Vue export layout
#### Scenario: Full-page examples agree with the brief
- **WHEN** the model receives a full-page creation request
- **THEN** the operation reference demonstrates a single fill-width root, with page insets on an interior content frame rather than on the root or omitted from the reading lane, and shows explicit vector sizes
#### Scenario: Editorial typography
- **WHEN** a new document is created
- **THEN** its built-in typography includes a system serif display token usable by the canvas and exporters; existing saved documents retain their token maps
#### Scenario: Small scoped edit
- **WHEN** a user requests a component, minimal design or selected-subtree edit
- **THEN** page-completeness requirements do not expand its scope
### Requirement: Verified native illustrations
Typed agent operations SHALL support native vector creation only through validated semantic pathData and viewBox fields, with canvas and export evidence.
#### Scenario: Native vector proposal
- **WHEN** a valid vector is proposed
- **THEN** the atomic batch preserves editable vector semantics and renders real SVG paths
#### Scenario: Unsafe visual proposal
- **WHEN** invalid path data or unsupported SVG markup is proposed
- **THEN** it is rejected without committing design changes
### Requirement: Bounded composition review
Page proposals SHALL be checked for objective completeness before commit, and incomplete proposals SHALL receive at most one repair attempt on the same selected provider/model. Discovery or structural validation SHALL NOT be represented as aesthetic certification.
#### Scenario: Skeleton repaired
- **WHEN** a full-page proposal lacks page width, composed structure or requested authored visual content
- **THEN** actionable feedback is supplied to one repair attempt before any persistence
#### Scenario: Multiple page root sections
- **WHEN** a full-page candidate contains multiple visible top-level sections at mobile, tablet or desktop width
- **THEN** the candidate receives repair guidance to group the sections in a single full-width page frame before saving
#### Scenario: Repair remains incomplete
- **WHEN** both proposals fail composition checks
- **THEN** the run fails with quality diagnostics and the original document/history remains unchanged
#### Scenario: Cancellation or stale revision
- **WHEN** a retry is cancelled or the document revision changes
- **THEN** no retry bypasses cancellation, scope or revision validation
#### Scenario: Reversed responsive layout
- **WHEN** an image-led page retains multiple fill columns or long unbounded navigation in a horizontal mobile row
- **THEN** it receives min-width/mobile-first repair guidance before persistence
#### Scenario: Bounded page illustrations
- **WHEN** a full-page candidate has native vector axes sized only by unconstrained hug at mobile or desktop
- **THEN** it receives explicit fixed/fill bounding and layered-frame guidance before persistence, without applying implicit geometry changes
#### Scenario: Unbounded fill layer displaced in a free frame
- **WHEN** a full-page candidate contains a visible vector in a free-layout frame that starts at a positive local offset and fills the entire parent axis without a maximum or an anchoring constraint, at 375, 768 or 1440 px
- **THEN** the candidate receives actionable feedback through the existing bounded same-model repair before saving
#### Scenario: Opaque authored text contrast
- **WHEN** supported opaque authored text/background colors in a full-page candidate make copy or an action unreadable under4.5:1normal or3:1large contrast
- **THEN** the proposal receives contrast feedback before persistence; unsupported transparency remains inconclusive
#### Scenario: Long tablet row
- **WHEN** an image-led page places long hug text beside other content in a768px horizontal row
- **THEN** it receives tablet stacking or fill-bounds guidance before persistence
#### Scenario: Full-page runtime budget
- **WHEN** a page is generated without an explicit caller deadline
- **THEN** each of at most two attempts is bounded to 600 seconds, while explicit deadlines and non-page 300-second defaults remain authoritative
#### Scenario: Claude streamed result validation
- **WHEN** Claude emits metadata and assistant events followed by a final SDK result
- **THEN** only exactly one successful typed result with validated structured_output authorizes operations, and malformed/duplicate/missing/error results fail without accepting partial tool input
### Requirement: Real visual acceptance
The feature SHALL be accepted using real provider generation and recorded headed browser review of a simple store prompt, including desktop/mobile composition, readable non-overlapping content, exports and reload.
#### Scenario: Puppy store acceptance
- **WHEN** the simple puppy-store prompt is tested
- **THEN** actual generated design and responsive browser evidence are reviewed independently of fixture results

### Requirement: Browser geometry review before generation success
The editor SHALL inspect full-page generation results using its actual canvas renderer at 375, 768 and 1440 CSS px before acknowledging successful render. It SHALL flag demonstrable horizontal artboard overflow, text outside its rendered box, and overlapping rendered text. Each finding SHALL identify the viewport and when available an affected layer. This check uses the committed revision and SHALL keep the document and history available if it fails.

#### Scenario: Geometry issue after commit
- **WHEN** the rendered committed full page has a geometry issue at any tested width
- **THEN** the editor reports the finding through the render acknowledgement, the run displays a failure reason, and the saved revision stays available for correction

#### Scenario: Clean full page or scoped edit
- **WHEN** the three browser projections pass or the request is a scoped edit or component
- **THEN** the existing render acknowledgement and semantic QA path remains available
