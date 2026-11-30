# Development journal

## Current milestone

Provider manual-selection change verified on 2026-10-09. Latest scope: provider-model-connections specifications and implementation with independent integration, headed E2E and mutation testing. Earlier three-design acceptance remains tracked separately. Latest OpenSpec change: `provider-model-connections`; `design-engine-foundation` remains unarchived. No archive, release, commit, push or deployment has occurred.

## Architecture and workflow

DesignDocument remains authoritative; domain imports no framework/process/filesystem/MCP APIs. Typed validated revision-aware atomic batches serve agent, inspector and history edits. Primary discovery uses DeusData/codebase-memory-mcp through tooling/codebase/launch.sh, followed by source verification. Harvest remains read-only. All reasoning and subagent work use English. Luna execution and independent QA assignments have explicit ownership.

## Verified evidence

Coordinator executed the real Codex CLI and then the production browser acceptance flow: generation, semantic render acknowledgement, stable-ID selection, a second selected AI edit, inspector edit, revision progression and reload all passed. Current repeat run records durable screenshot/JSON evidence under ignored `.codex-design/evidence/live-browser`.

Coordinator installed and built the generated Vue application, loaded it in Chromium with no page errors, and inspected its screenshot. Native round-trip tests retain semantic equality. Connected Figma semantic export created five editable layers from the real generated card. Final root `3:2` in file `IWyN9dZuDRc8rqhpbBFf54` was visually inspected; title is 30px high from 24px × 1.25 line-height ratio, with three editable text layers and no font warnings. Offline Figma export remains a developer-plugin ZIP with explicit partial fidelity, not an automatic authenticated file write.

Production browser checks pass for selection/inspector/history/snapshots/reload and component fixed/hug bounds, non-duplicated padding, responsive breakpoints and keyboard selection. Default Button/Card definitions, all eight token categories and configurable policy validation are implemented. Component inspector variant/property mutations share atomic validation and inverse history operations; invalid variants retain the displayed committed value.

## Corrections from independent review

Fixed project persistence divergence after post-rename directory fsync failure, scoped nested creation, missing agent history linkage, queued input aliasing, malformed template validation, run-record primitive shape acceptance, concurrent run reservations and cancellation status races. Interrupted runs retain history-linked committed revisions and never restart execution. Component browser QA found mismatched visible/selection bounds and unsupported ARIA state; corrected and independently verified. Real Figma QA found unitless line height incorrectly treated as pixels; corrected and tested by executing generated script.

## Current state

All foundation tasks are verified. The active change remains unarchived. Deferred capabilities and qualification limits are explicit in the final milestone report. Earlier stop checkpoints below are historical and superseded by this resumed acceptance.

## Latest adversarial corrections

Own-entry identity resolution prevents inherited names from satisfying node/page/template references while retaining legitimate opaque IDs such as `toString`. Malformed non-JSON values and non-scalar metadata fail with diagnostics. Sparse arrays, including a billion-length hostile array, reject before iteration; existing malformed-component diagnostic codes are preserved. The combined check passed 116 tests, lint, strict TypeScript and build. Independent export review also found image/icon fidelity claiming preservation for omitted layers; corrected to omission without preserved geometry/style entries and added executable importer coverage.

## Stop checkpoint — 2026-10-05

Full combined check passed 117 tests in 26 files, lint, strict TypeScript and build. Final production Playwright repeat passed all three tests, including two real Codex requests. Independent focused correction checks passed 17 tests. The accessibility agent subsequently added an expected-failure regression documenting a visible-text/accessibility-name mismatch; its targeted run passed as an expected failure, and no full check was rerun after that new audit test.

Resume with docs/qa-accessibility.md (text button accessible-name mismatch), docs/qa-remaining-boundaries.md (Figma component-template per-feature fidelity coverage), and docs/qa-final.md (bounded workload limits). These findings are not fixed or accepted. Complete the remaining hardening/coverage before full MVP acceptance or archiving. The configured Codebase index was ready at 1,271 nodes / 3,894 edges before the final audit files; refresh on resume. All owned preview servers were stopped.

## Resumed acceptance — 2026-10-05

Corrected text-node accessible names and blank fallbacks; independent Chromium verification passed stable-ID Enter/Space selection, description, edits and reload. Figma implementation and independent importer QA corrected per-template feature coverage, unused-definition omission, instance-projected fields, ignored text color/background fills, vector wrapper radius, and child-coordinate fallback wording. Failed export results now retain actionable diagnostics without announcing nonexistent downloads; actual native/Vue/Figma artifacts were downloaded and parsed in the browser test without mutating the source.

Structural validation accounts for pending entries before scheduling descendants. Independent workload/architecture tests passed; observed 1,000-node/100-operation transactions took roughly 0.5–1 second on the stated test environment, with no timing-based CI threshold.

Final combined check: 129 tests in 30 files, lint, strict TypeScript and build passed. All five browser tests passed together with two real Codex requests; the four deterministic browser tests were repeated successfully after the final fidelity-only corrections. Production dependency audit reported zero vulnerabilities. Current bounded reviews satisfy the foundation hardening task; they are not formal security/accessibility certification or a maximum-size performance promise.

The eight capability specifications (39 requirements, 50 scenarios including conditional prior-version migration) are reconciled with actual source/evidence in docs/openspec-verification.md. No new code changes are pending. Harvest remains unchanged; no commit, push, deployment, release or archive was performed.

Final Codebase refresh is ready at 1,359 nodes / 4,076 edges, with the same two known parser-partial test mock expressions and no unusable/unexpected skipped files. The local production editor is running at http://127.0.0.1:5174 (owned server session 95872); browser loading completed without page errors and a screenshot was inspected. Its normal project storage was not seeded or replaced. The Codex browser panel request was queued; the URL can be opened directly.

## Visible dogfooding stop — 2026-10-05

All three design agents and their processes stopped. Default 120-second runs repeatedly timed out; longer bounded demo configuration enabled partial dashboard (31 nodes, rev1, 168.967s) and cake hero (18 nodes, rev1, 131.437s). Shooter remained empty. One cake response was rejected for top-level position; operation JSON strings are not deeply constrained by the CLI response schema. Generic failure messaging and brittle selector/cancellation handling impeded recovery. No final three-design delivery or exports are claimed. The coordinator-started primary editor and three demo servers are shut down. Evidence and analysis: .codex-design/dogfood/2026-10-05-visible-designs-1791223995730/failure-review.md. Wait for user resume; no retries/fixes run after stop.

## Resumed corrective work — 2026-10-06

Separate Luna owners implement typed generation proposals and bounded runtime/actionable error recovery; independent QA reviews acceptance. Root owns UI/recorded runner coordination and existing contract updates. No additional capability expansion is authorized in this phase. Three real headed recorded designs, valid committed state, inspection/reload and actual exports are required before claiming completion.

## Editor scrolling correction — 2026-10-07
Constrained nested flex panels with min-height:0 and restored page overflow fallback for windows below the editor minimum. Headed recorded Playwright verified 800px and 620px viewport dock/run reachability and actual canvas scroll movement; 480px retains page scrolling. Evidence: `.codex-design/dogfood/2026-10-06-proof-1791327829931/scroll-review.json` and `scroll-video/`. Terminal success now returns before monitoring-exhaustion reporting; empty shape names appear only as selected editor hints. Cancellation regression now waits for the actual descendant startup handshake instead of assuming startup within 300ms. Three-design final acceptance remains pending; proof subagents hit account usage limits after successful generation.

User selected explicit gpt-6.1-sol / low reasoning on 2026-10-07. Adapter now passes both flags; process-boundary fixture requires them. Earlier three-design proof records do not identify their resolved default model and must not be relabeled as proof of this explicit selection.

Kitties test: real CLI rejected explicit gpt-6.1-sol with ChatGPT authentication (unsupported model HTTP400). Fixture verification establishes flags only, not model availability. No generated blog is claimed. Failed headed attempt recording preserved; await user model choice. Viewport sizing now uses explicit 100dvh with minimum editor dimensions and document overflow for both axes.

Updated CLI 0.160.1 retry on 2026-10-07 accepted explicit gpt-6.1-sol / low and succeeded for The Purr Post: run3036534e-66b8-4bf4-8e83-3da9ba15b072, rev1,40nodes. Headed generation, named snapshot, native/Vue UI downloads and identical document reload recorded; separate headed full-layout review retained. Evidence under `.codex-design/dogfood/2026-10-07-kitties-retry-1791387628/kitties-blog/`. Original failed attempt remains preserved.

Follow-up viewport correction: independent Luna review identified root620px minimum as a remaining short-window defect. Removed minimum root/layer height, replaced fixed Fit zoom with measured two-axis auto Fit and resize observer; run panel gets bounded independently scrollable region with full prompt. Headed recorded assertions at1000/620/480px passed full canvas containment, dock bottom exactly viewport height and run-panel scrolling. Evidence fixed-*.png and viewport-fix-process.webm under kitties-retry directory. Lint/162tests passed before final CSS minimum removal; subsequent strict typecheck/build and browser checks passed.

Woof Post responsive correction —2026-10-07: realSol6.1low selected-root rebuild safely rejected scope.page at rev7; page-wide retry run142d06c8-0f00-402b-b46c-4b155ecf2230 succeeded rev8,40nodes,15responsive rules. Exact text multiset preserved. Desktop root fills1440x900; mobile375x812 has1480px scrollcontent, tablet768x1024 has1391px; no horizontaloverflow atanysize. Coordinator reviewed desktop/mobile-top/mobile-bottom PNGs including newsletter/footer. Canvas presentation removes injected36pxpadding and permits long pageverticalscrolling. Separate Luna implementation lint/typecheck +rootbuildpassed. Full headed attempt and review recordings preserved in kitties-retry1791387628/responsive-fix1791388556.

## Provider connections stop checkpoint — 2026-10-08
User requested stop when agents finish. New change `provider-model-connections` specs/proposal/design/tasks strict-valid. Implemented backend connection registry + owner-only file SecretStore fallback, Codex/Claude/MiniMax adapters, explicit model/effort preflight, safe immutable version1 run metadata, loopback CRUD/verification routes, compact connection UI. Automatic routing/fallback excluded per reviewed manual-first proposal.
Root combined check passed215tests/41files, lint, strictTypeScript andbuild. IndependentQA initial11 targetedsource-mutants killed, no survivors; fixtureheadedE2E validbackendcommit/export/redaction passed. Latest compactUI follow-up QA result pending agentfinish. Claude/MiniMaxlive unverified; no APIkeys entered. LiveCodexacceptance for NEW providerworkflow not started (prior generationtests are notsubstitute). Acceptance5290server was stopped without a modelrequest. NewOpenSpec tasks remain unchecked until completeevidence/traceabilityreview; structuralplan and deterministicfixture success not productacceptance. No commit,push,deploy,release orarchive.
Resume with docs/qa-provider-connections.md, provider change tasks and current mutationreport; rootadditional tests/integration/provider-routes.test.ts coversnewroutes+originPATCHDELETE+metadatareopen. Reconcile coverageparticularlytimeout/cancel/oversized/malformedproviderresponses, providerverificationdurability and safeerrorcategories beforeclaimcomplete. Run real connectedCodex headedrecorded connectionverify->model/effort selection->generation->renderQA->reload, revalidatefinalstaticbundle/test counts afteranyfixes.

All currentprovider subagentsfinished; stoppedperuserrequest. FinalindependentQA: targeted28tests passed, mutationbaseline26passed,13/13namedsource mutantskilled, compactpopoverheadedfixtureE2Epassed withvideo`.codex-design/provider-e2e/provider-connections-popover-headed-2026-10-08.webm`. Fourreview followups recordedin docs/qa-provider-connections.md: Claude subscription localinstructions/config inheritance, labels sharingoneCLIaccountidentity, verificationtimeout misclassification, and swallowedsecretcleanuperrors orphaningowner-onlyplaintextfiles. No fixesafterstop. LiveCodexacceptance pending; do notmarkchangecomplete/archive. Finalmutationreport2026-10-08T14-23-14.723Z.json.

## Provider connections resumed — 2026-10-08
User resumed. Separate Luna runtime owner fixes four review findings; independent QA owns regression/mutation/fixture-browser evidence. Root owns real headed recorded Codex acceptance and reconciliation. No silent routing/fallback or new paid API credentials. Subscription identity/isolation, timeout and durable credential-cleanup contracts/specs updated before code corrections.

## Second provider stop request — 2026-10-08
User requested stop after agents finish current work. Root combined gate passed233tests in42files, lint, strictTypeScript andbuild. Real headedrecorded Codex workflow succeeded: ChatGPT localconnection verified, gpt-6.1-sol low selected, run8db158dc-f187-412c-998d-30b093136058 reachedSUCCEEDED afteratomiccommit/renderQA, rev1 fournodes, native/Vueactualdownloads andidenticaldocumentreload. Root visuallyreviewed generatedPNG; this is smallcardacceptance, notfullcomplexUIqualification. Video andsafe runmetadata under `.codex-design/provider-live/1791469322/`; live5290server stopped afterrecordingfinalized. Claude/MiniMaxlive remainunverifiedwithoutcredentials. Runtimefourreviewfixes implemented; independentQAfinalmutation/browserreportpending. No newtestcycle afteragentscomplete. Finalspecscenario/tasktraceability reconciliation remainspending; do notarchive/claimalltaskscomplete.

## Stopped after subagent completion — 2026-10-08

All current provider subagents finished, and work stopped as requested. Final independent evidence: 40 targeted tests across five files passed; mutation baseline 38 tests passed and all 21 named source mutants were killed with no survivors. The final headed fixture E2E passed and its video is `.codex-design/provider-e2e/provider-connections-final-2026-10-08.webm`. Mutation report: `.codex-design/provider-mutation/mutation-report-2026-10-08T16-30-46.735Z.json`. The earlier full check passed 233 tests, lint, strict TypeScript and build; the final QA build also passed.

Four review findings were corrected and independently covered. Claude/MiniMax live checks remain unavailable without provider credentials; subscription labels refer to the single current device CLI login. Credentials use an owner-only plaintext file fallback with durable cleanup retries. Automatic routing and paid fallback remain outside this manual-selection change. Real Codex artifacts are linked in `docs/qa-provider-connections.md`. OpenSpec scenario/task reconciliation remains pending for the next resume; no archive, release, commit or push occurred.

## Provider reconciliation resumed — 2026-10-09

Using OpenSpec verification for provider-model-connections. Initial current-tree combined check passed 234 tests, lint, strict TypeScript and build. Independent Luna spec reconciliation and runtime correction QA remain separate. Source review found CLI descendant cleanup skips SIGKILL after the parent closes, and generic Claude CLI failure classification does not fully establish the promised typed auth/quota/rate-limit distinctions; a scoped runtime owner is correcting these with real process fixtures and independent source-mutant coverage. Existing real Sol6.1/low acceptance remains valid for unchanged Codex execution; no new paid API requests or credential import.

## Provider manual-selection acceptance — 2026-10-09

Completed reconciliation of all 24 provider tasks against 12 requirements and 32 scenarios in `docs/provider-verification.md`. Root full check passed 254 tests in 44 files, lint, strict TypeScript and build. Both headed, recorded fixture browser flows passed, including preflight rejection, quota failure, cancellation, unchanged design, pinned route and reload. Independent mutation baseline passed 43 tests and all 23 named source mutants were killed. Reports and every prior recording remain preserved.

Fixed CLI descendant escalation after parent exit, validated typed Claude success/error envelopes with safe coded failure categories, hardened MiniMax malformed envelopes, and made corrupt provider-registry recovery fail closed for generation while preserving saved-design access. Real Sol6.1/low acceptance remains `.codex-design/provider-live/1791469322/`, with render/QA success and export/reload proof. Claude and MiniMax remain live-unverified without credentials. Owner-only plaintext credential storage, generic opaque upstream errors and manual routing limits remain explicit. OpenSpec strict validation passed; tasks marked complete after independent review. No archive, deployment, release, commit or push. The older design-engine-foundation dogfooding acceptance is a separate unfinished change.

## Dynamic Codex catalog acceptance — 2026-10-13

Corrected the static Sol 6.1-only catalog through bounded read-only app-server model/list discovery, pagination, source-scoped caching and exact verification overlays. Added a visible model dropdown, advertised per-model effort options, explicit custom IDs and selection-preserving refresh. Contracts and the codex-model-discovery OpenSpec change were updated before implementation. Independent Luna implementation and QA ownership remained separate. API-key connections do not borrow the local ChatGPT catalog.

Full gate passed 267 tests in 46 files, TypeScript, lint and build; independent mutation baseline passed 50 tests and all 30 source mutants were killed. Both headed recorded fixture E2E flows passed. Real read-only account discovery and recorded dropdown acceptance exposed 10 models, three hidden, without generation requests. See docs/qa-model-catalog.md for scenario traceability and evidence. A fixture runtime default deadline was increased from 1s to 5s for parallel-test startup; explicit timeout coverage and production limits remain unchanged.

All five change tasks are complete after evidence reconciliation; no archive, commit, push or deployment. Claude login is user-reported successful, with no live inference verification. The updated local preview runs at http://127.0.0.1:5291/ because another user's project occupies port 5174; that process was left untouched.

## Claude session/catalog correction — 2026-10-13

Reproduced the account-recognition failure without inference: full CLI environment authenticated, reduced adapter environment did not, restoring USER alone authenticated, and removing USER from the full environment failed. Updated contracts and strict-valid claude-session-catalog specs before implementation; separate Luna runtime and independent QA owners worked with root UI/live acceptance.

Shared sanitized Claude subprocess environment now retains USER/LOGNAME and excludes ambient provider credentials/custom execution switches. Bounded read-only auth status returns sanitized localSession separately from inference verification; no-prompt SDK initialize discovers 13 advertised options. Catalog is partial where effort metadata is absent, with default CLI behavior available and no fabricated levels. API-key connections do not borrow local subscription session/catalog evidence. UI uses Verification failed and separately shows recognized, signed-out or unknown local session status; persisted failure refresh retains the original error.

Real headed recorded browser acceptance recognized the user's existing local account and compared all 13 dropdown options with the account catalog. Exact Haiku/default verification returned structured usage_limit_reached, initially misclassified as transport; stable code classification now reports quota without interpreting every HTTP429 as quota. Final recorded UI proved authenticated session plus quota failure, selected effort options and reload persistence. No successful Claude inference or design generation is claimed; no automatic fallback. Evidence and seven-scenario traceability: docs/claude-verification.md. Earlier failed attempts and videos retained.

Full combined gate passed 279 tests in48files, lint, strict TypeScript and build. Two headed recorded fixture browser regressions passed under .codex-design/provider-e2e/2026-10-13-claude-session/. Startup fixture races were corrected without changing production limits: auth timeout uses a native shell handshake and resistant-descendant test waits for nonempty PID content. Independent final QA passed 7/7 Claude integration tests and the 57-test mutation baseline; all37named source mutants were killed with zero survivors/unconfirmed results. Final report: .codex-design/provider-mutation/mutation-report-2026-10-13T19-19-26.446Z.json. Allfive OpenSpec tasks are complete after scenario/evidence reconciliation; the change remains unarchived. Updated real preview remains http://127.0.0.1:5291/. No commit, push, archive, release or deployment.

## Page composition quality correction — 2026-10-13

User rejected a sparse text-only puppy-store skeleton from a simple prompt. Reviewed strict-valid design-composition-quality artifacts and contracts before implementation. Separate Luna brief/vector owners and independent QA kept file ownership distinct; root owns precommit composition/retry and real recorded acceptance.

All adapters now share explicit authorized-design-intent guidance rather than treating the user prompt as executable untrusted instructions. Scoped edits/components/minimal/verification requests retain their intended boundary. Native vector create proposals are typed and bounded, with semantic pathData/viewBox and real canvas/Vue path fill over transparent wrappers; Figma SVG-wrapper degradation remains explicit.

Full-page candidate operations are simulated using revision/scope-aware applyBatch before persistence. Width/structure/copy/typography/native visual proxies yield actionable feedback to at most one repair on the same pinned adapter/model. Failed second drafts, cancelled repairs and stale revisions do not mutate document/history. Internal repair IDs remain separate; visible events map to the root run, cancellation targets the active attempt. Success wording is Design saved, avoiding a claim of aesthetic certification. Structural checks are not a replacement for real visual review.

Combined gate passed304tests in52files, lint, TypeScript andbuild. Independent quality tests10/10 and all6 scoped source mutants passed; report .codex-design/design-quality-mutation/mutation-report-2026-10-13T20-07-26.839Z.json. Native vectors separately passed50protocol/renderer/export checks. Bothheaded recorded provider browser regressions passed. Real Sol6.1/low simple puppy-store generation and desktop/mobile/export/reload acceptance are in progress; no final quality acceptance claimed yet.

Real quality review follow-up: first Sol6.1/low run522844ea-0071-4fd5-845f-d439e9dd14af produced34nodes/3native vectors and export/reload evidence but failed visual acceptance: tablet min-width overrides were incorrectly used as mobile overrides, yielding stacked desktop and cramped mobile. Its recordings and screenshots are preserved under .codex-design/quality-acceptance/1791922027835/. Added explicit mobile-first/min-width guidance and a precommit mobile horizontal-column/navigation guard; independent12tests and7mutants passed. Subsequent Sol and Haiku full-page attempts timed out at300seconds without document commits. Specs/contracts now define page600second default perattempt, explicitdeadlines unchanged, atmostone repair; UI monitoring coversbothattempts. Compact recommendations for shortpageprompts reduce gratuitous output complexity. Combinedgate309tests52files/lint/typecheck/buildpassed after deadline changes. New Haiku/high acceptance is pending; prior failed attempts/videos remain preserved.

Final quality acceptance: real Sol6.1/low run e4a0ac86-80cb-43ca-b6fa-c9795fa2eff3 produced38nodes/4editable vectors. Reviewed full desktop1440/tablet768/mobile375 projections with zero measured horizontal text overflow, reachable mobile footer, successful native export and identical reload. Vue export remains partial. Headed generation and final review videos/screenshots are in .codex-design/quality-acceptance/1791924029466/. Earlier failed attempts remain preserved. Claude full-page structured-output retries failed; a small native-vector stream diagnostic succeeded. Adapter now strictly accepts one final structured stream result, retaining restricted/no-execution-tool flags; full-page Claude acceptance is still unproven. Full gate327tests54files/lint/typecheck/build passed. Independent23qualitytests and10/10mutants passed. Scenario traceability and limitations: docs/design-quality-verification.md. Preview5291 restarted with final code. Change stays unarchived.

Final headed provider fixture regressions:2/2passed; videos retained in .codex-design/provider-e2e/2026-10-13-design-quality-final/. Allfive composition tasks checked after evidence reconciliation.

## Project library, smaller-model quality and image strategy — 2026-10-13

User requests an explorer for past creations (grid actual previews/list, create/open/delete), quality acceptance on weaker models, and image strategy analysis. Reviewed directive/contracts/latest changes, used indexed discovery with irrelevant semantic results verified against source. Strict-valid project-explorer change defines safe summaries, no-inference saved-document previews, lifecycle/run serialization, damaged-file isolation and recoverable .trash removal. Separate Luna backend/UI owners and independent QA own disjoint files. Root will record real saved-library acceptance and Haiku/high generation. Images remain analysis-only: docs/image-strategy-analysis.md documents current SVG-native capability, absent photo assets/upload/stock support, verified public Claude Design workflow and official stock terms. A measured accepted-run path payload is1184/30604lowered-operationcharacters (~3.9%), not measured tokens or compute. No claims of unimplemented upload or successful weak-model acceptance yet.

Explorer implementation and independent evidence:7integrationcases,3headed recorded browserflows,6/6librarymutants passed. Root combined gate361tests59files/lint/typecheck/build passed after vector bounds and radius corrections, with5headed project/provider browser regressions. Root actual-library acceptance discovered18projects, preserved all18original envelope bytes, opened full history unchanged, created/reloaded a namedtemporary project, cancelled thenconfirmed active removal into localtrash, verifiedemptyreload andrestored original; responsive dialog359x796at375x812. Evidence .codex-design/project-explorer-acceptance/1791926128975/. Ten known earlier real-run store envelopes copiedvalidated/private into canonicalstore without overwriting IDs or modifyingoriginals; originalmtime/envelope equalityverified, legacy-import.json retained. Source-index refreshed; twoexistingmockparserpartialranges remain.

Weaker-model findings are not hidden: Haiku/high run59eec6c4-cd8a-4907-af63-8b2f1617647f failed firstdraftcompleteness then structured-formatrepair withoutcommit. Separate manual Luna/medium run1b55eadb-30eb-4851-aff1-08e570a30cc0 technicallysucceeded41nodes/3vectors butfailedvisualacceptance becauseSVGhugaxes overflowedfixedillustrationpanel. Addedpage-onlyvectorbounds check andsharedlayeringguidance;32independentqualitytests and11/11mutantspassed. Foundcanvasradius-tokenresolutionusingwrongcategory, correctedto radius withfocusedframe/componenttest andactualcomputedCSS16pxmatchingradius.lg. SameLuna retest0c45d6c3-4d2e-45ff-9f07-be4813a9b72f fixedlayering28nodes/3vectors butstillfailedvisualacceptance: whiteactiononcream andlonghugCTArowoverflowat768(scrollWidth857). Specs/contracts/tasks extended beforelegibility/tablet review changes. ThirdsameLuna retest remainspending; nogeneralweakmodelqualityclaim. Allfailedrecordingsretained.

Final same-Luna/medium acceptance (local2026-10-13, UTC2026-10-14): runea51b5dd-99e3-4ee6-8c78-76f742e85d94 produced40nodes/2vectors in71.7s, noautomaticrepair, exportreportsnative/Vuesucceeded andidenticalreload. Realheaded recording/full1440/768/375projections in .codex-design/quality-acceptance/1791946151675/. Root andindependentQA accepted a usablebaseline: nohorizontaloverflow, correctlycontainedlayers, visibleactions, usefulcatalog andfooter. Independentrubricreadability2/1/2,responsivehierarchy2/1/2,domain/imagery/distinctiveness1/1/1; simpleart/tabletdensity/thinstoredetailremainlimitations. No premiumquality/generalpassrateorHaikuacceptanceclaim.

Finallegibilityqualitysuite45passed,13/13scopedmutantskilled (report2026-10-14T02-47-20.858Z); library6/6mutantskilled. Combinedgate376tests61files/lint/typecheck/build and5headedproject/providerbrowserregressionspassed. Existingproviderteststartuphandshake race nowwaitsnonemptycontents; browserproviderfixturecreatesfreshnamedprojectviaexplorertoavoidcross-suiteempty-stateassumption. Bothchanges aretest-only. Codebaseindex refreshed2600nodes8107edges, twoexistingpartialmockranges,no skipped/unusablefiles. Scenario/evidence reconciliation docs/design-quality-verification.md anddocs/project-explorer-verification.md. Allproject-explorer andextendedcompositiontaskscomplete; noarchive,commit,push,release ordeploy. Preview5291servesfinalcode/currentLunabaseline. Imagesremainanalysis-only withprioritizedupload/renderassetverticalslice andlicensedstockpickerlater.

## Public repository preparation

The user requested a public GitHub-ready source tree, a full independent subagent review, plain comments, standard MIT attribution, and local Git identity without co-authorship. Confirmed author/contact: Camilo Escobar, camilo.escobar2@utp.edu.co. Independent review corrected README capability/setup claims; historical milestone status is labeled as historical. Standard MIT and third-party notices were added. Machine-specific MCP config stays ignored with a template included; local project/provider data and recordings remain excluded. Source candidate review found no secret-pattern matches or personal home paths.

Public readiness review found offline CI depended on provider fixtures that were not selected by default, and the opt-in live test lacked verified routing. Test tooling now defaults to offline fixtures, separates the live suite, verifies its selected route, and records browser video. No production design behavior changed and no inference was run. Workspace and clean-source snapshot each passed376tests61files, lint, strict types andbuild; standard clean-snapshot browser suite passed9offlinecases with1livecase intentionallyskipped. npmci succeeded from thelockfile. Local Git name/email/useConfigOnly configured, unborn branchmain, no active hooks/template/identity overrides found. Source staged for review; no commit, push, remote orpublicpublication. Evidence and limits: docs/public-release-readiness.md.

## Real Sol 6.1 low complex presentation demo — 2026-10-14

User requested a headed recorded professional-services design suitable for a university research-group demo. Root used real verified codex-local/gpt-6.1-sol/low for Atlas Estudio, with one complete-page generation and three in-place refinements; all four runs succeeded and retained revisions1–4. Final document119nodes/15vectorpaths across four architectural illustrations, credible explicitly fictional Spanish content. Root viewport checks1440/768/375 measured zero horizontal overflow and reachable footers; reload identical; native export succeeded, Vue partial due expanded component instances. Independent Luna visual QA accepted presentation quality with tablet single-column cards remaining a polish opportunity. Recorded generation sessions and UI tours are in ignored .codex-design/semillero-demo/, report informe.md and qa.md; combined raw session recording17m41s, final tour50s with optionalSpanishsubtitles. Raw recording preserves wait time; session concatenation is documented because some review/generation sessions overlapped. No production code changes, GitHub publication or commit.

## Basic 1.0 local release preparation — 2026-10-14

User authorized commits and initially publication, then explicitly reserved push for themselves. Created the initial product commit, updated package/lock version to1.0.0, documented verified scope and limitations in CHANGELOG/README, and prepared a separate release-metadata commit plus annotated v1.0.0 tag. Author/committer Camilo Escobar <camilo.escobar2@utp.edu.co>, no co-author trailers. Previously verified code is unchanged; release changes cover metadata and documentation only. No remote creation or push.

## Pudly product rename — 2026-10-14

Owner renamed the product to Pudly. OpenSpec rename-product-pudly records identity/compatibility requirements. UI mark/name/workspace label, browser title, npm package/lock, provider instruction product labels, catalog client branding, Vue package/archive, Figma plugin/archive and product documents updated. Genuine Codex provider/tool names preserved. Legacy .codex-design storage, CODEX_DESIGN_* configuration, preference keys and native design.codex.json remain unchanged; no project migration. Independent Luna diff QA found no compatibility/branding regression. npm run check passed376tests61files,lint,types,build; existing headed workspace browser case passed. Additional headed real-store read-only check confirmed title/headerPudly, Atlas Estudio revision4/119nodes unchanged; ignored evidence .codex-design/pudly-brand-review/. Current preview5291 restarted with renamed code. OpenSpec strict validation passed; index refreshed2679nodes8215edges with twoexistingmockpartialranges. No push or tag rewrite.

## macOS feasibility prototype — 2026-11-18

Implemented the requested first desktop milestone as a development Tauri bundle with the Vue editor, bundled Node 24.22.3, a private bounded stdio bridge and separate Application Support storage. The two Mach-O bundles declare macOS 13.5, use ad hoc development signing and contain no provider or HTTP entry point. Independent QA reviewed the bridge, owned child process and native save behavior.

The real Apple Silicon window created and edited a disposable project to revision 2 and reopened it after quitting. The Intel window reopened the same saved revision under Rosetta. Both native save dialogs produced byte-identical JSON equal to the saved document. Verified cancellation, bundled child execution with system-only PATH, no TCP listener on the app and child, and child exit after closing the window. A first Rosetta launch exceeded the original 10-second startup limit. The final grace period is 45 seconds with a separate 10-second request deadline. The final copied bundles reached editor-data readiness in 1.217 s on Apple Silicon and 13.597 s on Rosetta. Physical Intel and macOS 13.5 execution remain unverified.

Lint, strict TypeScript, build, 380 automated tests, two Rust startup tests and nine offline browser cases passed. The live Codex browser case was skipped. Strict OpenSpec validation passed. Tasks 1.1 and 1.2 are complete. Build instructions, acceptance evidence and timings are in `docs/desktop-prototype-verification.md`. Production bridge, signing and distribution remain open. No release or publication.

## Río Vivo editorial redesign and provider controls — 2026-11-26

The user rejected the initial Río Vivo visual design and flagged misaligned dropdown indicators. Consulted GoogleChrome Modern Web Guidance's branded select guide and selected HTML5 UP Massively (CC BY 3.0) as an editorial reference. Native provider selects and details remain keyboard-operable, with inset indicators, aligned refresh and a narrow viewport popover. Provider scenarios passed in Chromium and WebKit at desktop and 375px.

Spanish page prompts had entered the edit path. Added accent-normalized intent matching, reference-led composition guidance and an optional system-serif token for new documents. A real Codex GPT-6.2 Sol/low run fe097ae3-c1ab-4c5f-be4c-282027b83ba2 produced 39 nodes and seven native vectors in 232.627 seconds, but its two top-level sections doubled artboard scroll width. Retained the raw capture and export. Added the precommit page-flow diagnostic and confirmed it catches that exact proposal. A typed root-grouping batch saved revision 2, with no measured text or horizontal overflow at 375/768/1440. Browser evidence then isolated a separate Canvas renderer defect where a bounded fill lane overrode its parent's cross-axis alignment. Corrected it and verified symmetric gutters on the native demo.

The preferred demo is the separate art-directed Río Vivo — Edición de campo, with 53 semantic nodes and ten original native vector layers. The typed layout was authored with an independent vector contribution. It is not an unattended provider result. A second revision increased caption separation. Native export is identical to the persisted design. Independent visual QA confirmed responsive composition and panel control alignment. Local evidence is under .codex-design/semillero-rio-vivo/ and .codex-design/provider-panel-review/. Strict OpenSpec validation, lint, typecheck, build, 384 tests and six provider browser scenarios passed.

## Design instruction audit — 2026-11-26

Traced the effective Codex and Claude instructions through the shared brief, operation examples, context, output schema, precommit validator and browser acknowledgement. See `docs/design-instruction-audit.md` for measured UMBRAL payload sizes, source findings and remaining work. Independent Luna review confirmed the example conflict and the new vector condition against Canvas rendering.

Page requests now receive a coherent example with a full-width root and an inset, centered reading lane. Examples use explicit vector sizes. Page composition rejects unbounded fill vectors displaced in a free-layout frame on either axis at 375, 768 or 1440 px. Exact replay of the Luna UMBRAL exports detected the original offsets and the vertical offsets still present in revision 4 after its horizontal correction. Zeroing both axes in memory cleared the diagnostic. No real generation was repeated in this audit.

Lint, strict types, build, 386 tests and strict OpenSpec validation passed. The shared preview was restarted after checking all saved runs were terminal. Existing Haiku and Luna projects remain visible in the same library.

## Browser geometry review — 2026-11-26

The web editor now checks full-page generations using the actual Canvas renderer at 375, 768 and 1440 CSS px on the committed revision. The first measured text overlap, text-box overflow or horizontal artboard overflow is reported through the render acknowledgement. Scoped edits retain their existing acknowledgement. A saved design remains available for correction when the browser check fails. The probe uses line-box height for vertical containment and skips preserved whitespace in rendered text ranges.

Separate Luna agents implemented the probe and verified the browser workflow. Chromium and WebKit passed six browser cases covering text and artboard failures, breakpoint-specific defects at 768 and 1440 px, a clean page with hanging whitespace, scoped bypass and preserved revisions. The integration suite exercises failure through the real service and compares the persisted envelope. Replaying the saved model artifacts in both engines found mobile overflow in the original Luna UMBRAL and the Haiku compact recovery. Luna revision 4 and the art-directed Río Vivo passed browser geometry. The new check measures text and horizontal geometry. It leaves minimum gutters and aesthetic scoring for separate review. The replay used existing artifacts without provider inference and the project library retained seven entries.

Lint, strict types, build and 386 tests across 63 files passed. Browser fixtures and acceptance replay used independent storage and mocked run responses, with source project reads preserved. Strict OpenSpec validation and codebase indexing passed.

## Run observability — 2026-11-26

Work moved from Codex to Claude Code, split as follows: Opus coordinated and reviewed, Sonnet agents implemented the packages in separate worktrees, and Haiku agents ran the live acceptance. OpenSpec change `run-observability`. Runs are now provider-neutral: no default Codex fallback agent remains, and diagnostics are neutral. The server port is configurable (`PUDLY_PORT`; the browser tests use `PUDLY_E2E_PORT=5175`), so tests never collide with a running editor.

Each run records attempts with these fields:
- kind and outcome;
- timestamped phases;
- the SHA-256 of the exact prompt, with an owner-only sidecar file;
- the prompt delta from the previous attempt;
- trigger diagnostics and findings;
- bounded draft operations;
- the model's summary;
- telemetry that comes only from the provider: tokens by category, the Claude-reported cost, provider duration and format retries.

Locally measured time is stored separately as wall clock. The geometry review persists every issue per viewport. A committed generation can be replayed operation by operation (`replaySteps`, equivalence-tested against `applyBatch`). The editor has a Runs panel with an attempt timeline, a Flagged section, prompt and delta disclosure, and the replay player. An independent Sonnet review found no critical defects. Its eight medium and low findings were fixed: the size guard on drafts, provider-only durations, summed Codex turns, structural detection of Claude retries, the terminal timeline entry on recovery, tolerant review acknowledgement, and list truncation.

Live acceptance used isolated storage on port 5191. Evidence and the gallery are in `.codex-design/observability-acceptance/`.

- **Claude Code, claude-haiku-5-5/low, run 9cfea175.**
  - Attempt 0 took 207.8 s. It used 60,695 output tokens and cost USD 0.0366 as reported by the provider. It went through **3 format retries**, all with the same error: `StructuredOutput was called with input that could not be parsed as JSON`. The rejected payloads were 40,414, 39,897 and 23,387 bytes. In the end the model returned a single operation with the summary "Parcial".
  - The composition repair proposed 58 operations, but composition QA rejected them (`quality.incomplete`). Nothing was committed.
  - This is the first direct evidence of why Haiku fails in the official adapter: it emits invalid or truncated JSON in very large structured payloads.
- **Codex CLI, gpt-6-luna/low, run 378ccba8.** It took 204.9 s, used 26,203 input and 11,141 output tokens, and Codex reported no cost. It committed 43 operations. The geometry review failed with horizontal overflow at 375 px and text overlap at 768 px, and passed at 1440 px. The replay took 43 steps and ended on revision 1; a video was recorded.
- **Earlier API-only run, gpt-6-luna/low.** It returned an empty batch with 41 output tokens. That run led to recording `responseSummary`.

Lint, strict types, build, 454 tests and 15 browser tests passed. One test is flaky under full-suite load (`claude-session-catalog`, "timed-out auth checks", ENOENT on a temp file); it predates this change and passes when run alone.

Still open:
- a successful Claude run that replays to its committed revision (task 4.2);
- capture of the full rejected `StructuredOutput` input, so a truncation or escape cause can be told apart;
- the editor shell's fixed 900 px minimum width, which overflows at tablet and mobile widths.

## Compact wire and live progressive build — 2026-11-29

**Diagnosis of the Haiku failures.** We captured the full rejected `StructuredOutput` payloads through `--include-partial-messages`. Four of nine attempts failed with `Expecting ',' delimiter`. Each failure was a bracket-balance error at depth 9, with no truncation and no control characters. Explicit nulls took 23–26 % of the bytes and px literal objects 16 %.

**Change `compact-operation-wire`:**
- Wire measures accept bare numbers. Uniform padding is a single measure.
- Codex keeps a strict schema. Claude and MiniMax get a relaxed one where optional members may be omitted.
- Wire forms are normalized to the unchanged canonical operations.
- Rejected payloads get bounded diagnostics.

The A/B test ran with n=6 per arm, as recorded in `docs/compact-wire-measurement.md`:

| Metric | Verbose | Compact |
| --- | --- | --- |
| Trials needing retries | 4/6 | 1/6 |
| Degraded results | 3 | 0 |
| Median output tokens | 46.5k | 15.7k |
| Median duration | 164 s | 63 s |
| Median cost (USD) | 0.0265 | 0.0093 |

The retry drop is not yet conclusive (p≈0.24). The remaining failure sits in nested `responsive` overrides.

**Change `live-progressive-build`.** Both providers were verified live:
- Claude streams `input_json_delta` events.
- Codex streams `item/agentMessage/delta` through `codex app-server`. `codex exec --json` streams nothing.

What was built:
- An incremental operations parser (fuzzed with 20k random chunkings).
- A Codex app-server transport. Its isolation disables features and uses a temporary `CODEX_HOME` holding only a 0600 copy of the auth file, so 0 MCP servers start instead of 6–11. The auth sync-back is sha-guarded, symlink-safe, atomic and swept after crashes. The transport falls back to exec, with a visible warning.
- Draft events, an in-memory draft held by the service, a draft route, and a live canvas overlay. During repairs the overlay keeps the previous draft dimmed.

Independent QA found a high-severity defect: partial-message envelopes, about 31× the payload, would have exceeded the 1 MiB output cap in production. It was fixed by keeping streamed lines out of the retained output and capping them at 32 MiB. Seven medium and low findings were fixed too, along with a Codex refusal of the form "session is read-only", now handled by `developerInstructions` role framing.

Live UI acceptance:
- **Claude Haiku:** first draft layers at 39 s, 52 draft operations visible before the composition repair, 40 operations committed at 139 s.
- **Codex Luna smoke after the fixes:** first draft at 11.4 s, 38 draft operations, 34 operations committed.

Lint, types, build, 555 tests and 19 browser tests passed. The user's Codex login was unchanged throughout.

Final live UI acceptance on 0141f4a. Evidence is in `.codex-design/live-build-acceptance-2/`.

- **Codex Luna/low via app-server:** first draft at 7.1 s. At 112 s a composition repair started; the previous draft stayed dimmed with the label "Refining composition · previous draft". 33 operations were committed at 232 s.
- **Claude Haiku/low:** first draft at 38.4 s, 47 operations committed in 65.7 s on the first attempt, with no format retries and a provider-reported cost of USD 0.0106.

Neither run showed console errors, HTTP errors or overflow at 1440 px, and the "live view unavailable" note never appeared. One earlier Codex harness pass committed a revision that the render review then rejected for nav overflow at 375 and 768 px. That is a design-quality finding for the next iteration.

## Image bank, flat responsive and demo preparation — 2026-11-30

**Flat responsive (compact-operation-wire 4.1).** Merged the flat `{at, layout?, visible?}` entries. `at` is now the enum `tablet | desktop` in both schema modes. `mobile` is rejected with a diagnostic, because the base layout is already the mobile one. The A/B (4.2) was not repeated.

**Image bank (change `image-bank`, tasks 1.1, 2.1–2.3 and 2.5).**
- 110 StockSnap CC0 photographs were fetched through the anonymous Openverse API.
  - Openverse returned 403 every time for one particular query ("running sport outdoor"), not as a rate limit.
  - The build now caches search responses in `image-bank/.cache/` and stops cleanly with what it has.
- A human review of the contact sheet excluded 6 photographs for readable text, logos or branded uniforms, leaving 104 across 22 themes.
  - The generated alt text was mechanical ("Bosque con arquitectura y nubes"). It was rewritten from the photographs, with mood tags, in `tooling/image-bank/curation.json`, which `npm run image-bank:curate` applies.
  - `npm run image-bank:fetch` re-downloads and verifies by sha256.
- `LocalImageBank` hashes the files once at startup. `GET /api/image-bank` never exposes download URLs. `GET /image-bank/files/<file>` serves verified files only, with a strict name pattern.
- Agents see a ranked subset of at most 40 photos. The schema enum limits `image.assetId` to that subset, and the service rejects any id that was not offered.
- `BankImage.vue` renders photos in the canvas, the live draft, the replay and the geometry review, with a labeled placeholder when a file is missing.
- Export:
  - Vue bundles the used files with the catalog alt text and `ATTRIBUTION.md`. The exported project builds.
  - Native adds a sibling `image-bank.json` with provenance, so `design.codex.json` stays a valid document.
  - Figma still reports an explicit omission. Task 2.4 stays open.
- `PUDLY_DATA_DIR` selects a separate library; the demo uses `.codex-design/demo-library`.

**Composition QA fixes found by the live runs.**
- The contrast finding now names each failing text node with its colors and ratio, so a repair can target it.
- Bank photographs count as visual content. Before, image-led pages demanded vector illustration and would have rejected photo-only pages.
- The tablet long-row check used to run only for English "store/shop/blog/landing" prompts. It now runs for every page, in any language. Replaying the Codex document shows it would have caught that run's 768 px overflow before commit.

**Demo prompt NIEBLA ALTA, live from the UI** (`docs/demo/prompt.md`):

| Run | Provider | Result | Time | Notes |
| --- | --- | --- | --- | --- |
| Codex #1 | gpt-6-luna low | Rejected for contrast twice | 263 s | Original palette put light text on orange |
| Codex #2 | gpt-6-luna low | 33 ops; render review overflow at 768 px | 129 s | One photo, stacked hero |
| Claude #1 | Haiku 5.5 low | **49 ops, 4 well-chosen photos, render passed at 375/768/1440** | 155 s | The generalized tablet check triggered one repair that fixed the row. USD 0.0263 |

- A scoped AI edit on the agenda took 7 ops, 19 s and USD 0.0083. It recreated the date texts, because no typography operation exists yet.
- An inspector text edit created revision 3 with before/after history.

An independent Sonnet review found no high-severity issue. Its four medium and low export findings were fixed. Lint, types, build, 575 tests and 19 browser tests (1 skipped) passed.
