# SafeRev v3.2 — Corrected Master Implementation Specification

**Status:** revised implementation baseline for the round-two build  
**Project:** SafeRev · **Team:** gg07 · **Track:** Track 3 — Agnes AI  
**Primary use:** fire-safety egress review and rescue preparedness  
**Supersedes:** v3.1 as the implementation specification, subject to team approval of this revision

This file is self-contained. The unchanged v3.1 source is a separate historical reference and must not be combined with this specification for implementation.

> **Purpose and limits.** SafeRev is an engineering review aid. It checks an explicit, mapped building-plan model against configured illustrative rules, explains uncertainty, and helps a qualified person review a proposed change. It does not certify a building, replace a fire engineer or authority having jurisdiction, or establish code compliance. Thresholds in the demo are illustrative unless a jurisdiction, adopted code edition, clause, applicability conditions, and approved interpretation are explicitly recorded and reviewed.

## 1. Executive summary

SafeRev addresses two related review situations. In a major redesign, a reviewer supplies one current plan and asks what egress and rescue-planning concerns can be evaluated in it. In a small revision, the reviewer supplies an earlier and a proposed plan so the system can identify what changed, trace the consequences of those changes, and focus review on affected checks. In both cases the user can inspect the current findings and choose which plan version to retain.

The product has one geometry model and one deterministic rule engine. The single-plan workflow runs all applicable checks. In the hackathon build, revision mode compares versions, traces direct and downstream affected checks, and then runs the full applicable rule suite on the proposed plan. This keeps the review reliable and avoids spending the demo build on result-cache machinery. Selective result reuse remains a later optimization only if real plan sizes make full runs measurably slow.

Agnes AI is a central interaction in the review, not the authority that decides safety. SafeRev uses Agnes to interpret the reviewer’s goal, explain findings in plain language, identify missing information, rank bounded candidate interventions, and propose a typed plan edit. The proposal is previewed on a working copy, then the deterministic engine rechecks the complete candidate plan. The user sees whether the target issue was resolved, remains, or whether a new failure or uncertainty appeared. Only the human reviewer can accept or reject the proposal. The main product story is: **Agnes proposes, SafeRev measures, the reviewer decides.**

## 2. Problem, users, and value

Small layout edits can make a room, corridor, exit approach, or route harder to use without making the consequence obvious in a drawing. Major redesigns have a different problem: reviewers need a structured way to inspect the new proposal without relying on an obsolete plan. Fire-safety reviewers, building and facilities teams, architects, emergency planners, and rescue-preparedness teams need a way to surface relevant issues, understand what the model could and could not evaluate, and retain a reviewable record.

SafeRev combines:

1. A useful review of a single proposed layout for substantial changes.
2. A version-to-version explanation for smaller changes, including changed elements and downstream checks affected by them.
3. An Agnes-guided intervention loop that can propose a bounded edit and explain its rationale.
4. Deterministic re-verification of the resulting full candidate layout, so an AI suggestion cannot mark itself safe.
5. Honest uncertainty and traceability, so missing mappings or unsupported conditions are visible instead of being reported as PASS.

## 3. Core product workflows

### 3.1 Workflow A — Review one plan 

1. Create a project and upload a supported JSON plan, or start from a curated sample. DXF import is an assisted path and must show its limitations and mapping review.
2. Agnes guides the user through required plan information and may suggest room, corridor, door, exit, route, obstacle, equipment, and occupancy mappings. A human confirms mappings that affect evaluation.
3. SafeRev validates units, bounds, element geometry, topology inputs, and required metadata. Invalid geometry is rejected with actionable validation messages.
4. The deterministic engine runs every applicable rule in the configured profile. It returns PASS, FAIL, INDETERMINATE, or NOT_EVALUATED with evidence and reasons.
5. Agnes explains the findings and, where supported, offers typed candidate interventions. It can ask for missing facts rather than guessing them.
6. The user selects a proposal. SafeRev applies it only to a separate working copy and shows a geometric preview.
7. SafeRev runs the complete applicable rule set on that candidate copy and compares before/after finding keys and measurements. Agnes may summarize the result but cannot change the engine’s statuses.
8. The reviewer accepts, rejects, or manually revises the working copy. The original submitted plan remains available.

### 3.2 Workflow B — Compare earlier and proposed plans

1. The reviewer selects an earlier plan version and a proposed version. The user can always ask for a full review of the proposed plan instead.
2. SafeRev matches elements by stable application ID or source handle first. It may use configured spatial fallback matching only when the match is sufficiently confident; uncertain matches are reported, not silently treated as exact.
3. The revision view shows added, removed, moved, resized, and uncertain elements in human-readable labels, with overlays on the plan.
4. SafeRev computes which rule inputs could have changed. It follows an explicit dependency graph from changed elements and changed geometry/topology facts to directly affected rules and their downstream dependencies.
5. SafeRev shows which rules may be affected by each change, including downstream dependencies, then runs every applicable rule on the full proposed plan. It does not skip checks or reuse cached results in the hackathon build.
6. Every affected rule is evaluated against the complete current plan geometry and topology relevant to that rule; implementation must not check a cropped drawing fragment as if it were the complete environment.
7. A final safety summary is based on the proposed version’s complete applicable rule result set. A version diff is context, not a substitute for checking the new plan.
8. The reviewer can retain either version or create a working copy. SafeRev does not assume that the newest version is preferred.

### 3.3 Revision impact trace and evaluation policy

The hackathon build does not implement incremental result caching or skip rule execution. Small plans should be fast to check, and a full run avoids a complex cache becoming a source of missed dependencies. The revision view still provides the useful part to the reviewer: a deterministic visual trace from changed elements to the rules that could be affected, including downstream checks.

- Map changed element types/relationships to direct rule inputs, then follow declared dependencies. For example, moving furniture can affect corridor clearance and exit obstruction; changing a room boundary or door connection can affect topology, reachability, travel distance, and dependent exit checks; changing occupancy can affect the applicable R08/R09/R10 checks.
- Display changed elements, affected rule names, and why each rule is in the impact trace. Label this “potentially affected”; do not claim that only those rules ran. All applicable rules run against the complete proposed plan.
- Agnes proposal candidates also receive a full applicable rule run. The impact trace is explanatory; it never authorizes a rule to be skipped.
- A future post-hackathon selective mode may reuse prior results only after profiling shows full runs are slow. It must match the source and target versions, rule implementation, profile/config, geometry/topology versions, and complete dependency fingerprints, and pass parity tests against full-run outputs. Unknown edits, uncertain matching, changed units/bounds/topology, or missing fingerprints must force a full run.
- No AI output can decide which checks are affected or skipped; the impact trace comes from deterministic code.

## 4. Scope and non-goals

The long-term product retains the ten review rule families and the supporting import, comparison, AI, verification, audit, and reporting capabilities described below. The team is not asked to delete ambition from the product. Build and demo order must nevertheless protect delivery: finish the core end-to-end loop and curated scenarios before polishing peripheral infrastructure. A feature is not “implemented” merely because it appears in this specification.

SafeRev is not a substitute for a licensed professional, a building-code authority, a fire-protection engineer, a site inspection, an evacuation simulation validated for the building, or emergency-service judgment. It does not control alarms, sprinklers, doors, or other physical systems. It does not infer that unmodelled or unmapped space is safe. It does not claim compliance from illustrative thresholds.

## 5. Canonical shared contracts (locked)

These names and behaviors are the shared source of truth for both developers. Do not create parallel types or change them independently in a feature branch. Any future contract change must first be made to the canonical shared schema and documented for both developers.

### 5.1 Layout and coordinates

- Canonical layout type: `LayoutDocument`.
- Canonical version identifier: `layout_version_id`; use it everywhere a plan version is identified. Do not introduce `base_version_id`, `current_version_id`, or a competing `LayoutVersion.id` API vocabulary.
- `LayoutDocument.version_label` is the single source for A, B, and WORKING_COPY labels.
- All geometry and measurement coordinates are right-handed XY in meters. Imported source units and conversions must be preserved as provenance.
- Supported element types: `wall`, `room`, `corridor`, `door`, `furniture`, `equipment`, `exit`, and `exit_route`.
- Geometry kinds are lowercase `point`, `linestring`, and `polygon`.
- Canonical quantization precision is `1e-3 m`; the revision geometry comparison epsilon is `0.01 m`. Do not use the revision epsilon for exit obstruction.
- L-shaped corridors require `properties.spine` or non-overlapping abutting segments. Split segments use deterministic graph node IDs `{corridor_id}__part_{i}`. Doors connect to corridor graph nodes within the agreed `0.2 m` tolerance. NetworkX is the agreed graph library.
- Canonical geometry stack: Shapely `>=2.1.0,<3.0.0`; repair uses `make_valid(method="structure", keep_collapsed=False)`.
- If invalid geometry repair produces an empty result, a multipart result, or a geometry collection, reject it with HTTP 422. Never silently discard pieces or turn partial repair into an ordinary single geometry.
- R01 unit/scale findings are rule results, not geometry-repair HTTP errors: unknown/unconfirmed source units produce INDETERMINATE; invalid scale or out-of-profile building extent produces an R01 FAIL and an `INVALID_INPUT_BLOCKED` `AssessmentResult`. Use `unit: "count"` for a scale-validation issue count or `unit: "m"` for a measured extent. HTTP 422 is reserved here for the specified invalid geometry repair outcomes (and ordinary request-schema validation errors).

### 5.2 Canonical backend interfaces

```python
validate_geometry(layout: LayoutDocument) -> tuple[LayoutDocument, list[str]]
run_all_rules(layout: LayoutDocument, profile: ProfileVersion) -> list[RuleEvaluation]
run_single_rule(layout: LayoutDocument, rule_id: str, profile: ProfileVersion) -> RuleEvaluation
compare_revisions(layout_a: LayoutDocument, layout_b: LayoutDocument) -> RevisionDiff
```

`RuleFinding` is defined once in `backend/app/models/layout.py`. Verification types live in `backend/app/models/verification.py`. Frontend types are imported from the canonical root `shared/schema.ts`; do not copy them into the app.

### 5.3 Rule identifiers and finding keys

The three existing keys are unchanged and remain authoritative for the three original rules:

```text
CORRIDOR_CLEARANCE:{corridor_id}
EXIT_OBSTRUCTION:{route_or_exit_id}:{obstacle_id}
EXIT_REACHABILITY:{room_id}
```

Because v3.2 retains ten rule families, these three keys alone are insufficient for cross-version verification. The following is an **additive key-contract amendment**: preserve the three locked shapes exactly and register stable keys for the additional rules before implementing them. A finding key identifies one issue instance; only findings with `status == FAIL` enter `before_fail_keys` and `after_fail_keys`. `INDETERMINATE`, `NOT_APPLICABLE`, and diagnostic warnings never count as failed keys.

| Rule | Stable key shape | Identity rule |
|---|---|---|
| R01 units/scale | `UNITS_VALIDATION:{issue_code}` | One deterministic code per plan-level unit/scale problem. |
| R02 geometry | `GEOMETRY_VALIDATION:{element_id}:{issue_code}` | `element_id` is stable; repair cases rejected by HTTP 422 do not create a RuleFinding. |
| R03 reachability | `EXIT_REACHABILITY:{room_id}` | **Existing locked shape; unchanged.** |
| R04 corridor width | `CORRIDOR_CLEARANCE:{corridor_id}` | **Existing locked shape; unchanged.** |
| R05 travel distance | `TRAVEL_DISTANCE:{room_id}` | One worst applicable distance finding per stable room ID. |
| R06 dead end | `DEAD_END:{corridor_id}:{terminal_node_id}` | Terminal node ID must be stable across versions; if it cannot be matched, mark the match uncertain and do not claim a comparable regression result. |
| R07 exit obstruction | `EXIT_OBSTRUCTION:{route_or_exit_id}:{obstacle_id}` | **Existing locked shape; unchanged.** |
| R08 door criterion | `DOOR_WIDTH:{door_id}:{issue_code}` | Stable door ID and controlled issue code (for example width or swing); never an Agnes action. |
| R09 independent exits | `TWO_EXIT_EGRESS:{room_id}:{issue_code}` | Stable room ID and controlled issue code (for example insufficient independent exits or remoteness). |
| R10 equipment coverage | `FIRE_EQUIPMENT_COVERAGE:{room_id}:{coverage_requirement_id}` | Stable room and profile requirement IDs; report separately from egress findings. |

Issue codes, requirement IDs, and identity rules are versioned registry values, not free-form prose. Do not include measured values or geometry coordinates in keys: those change during a correction and would create false new failures. New details belong in structured finding fields. The three original families remain byte-for-byte unchanged; the additional families are an explicit extension needed to safely verify the retained R01–R10 scope and must be mirrored in the canonical TS/Python models and tests.

**Granularity limit of the three locked keys:** `CORRIDOR_CLEARANCE:{corridor_id}` is a corridor-level summary key, with exactly one failing finding per corridor representing the worst pinch. If that corridor already fails, a second pinch or a worse pinch in the same corridor does not create a new key; under the locked `new_fail_keys` rule it is therefore not classified as `REGRESSION`. Show such same-key deterioration as a separate “existing finding worsened / additional pinch detected” evidence warning with before/after pinch geometry and measurements. `EXIT_REACHABILITY:{room_id}` is deliberately a binary room-to-at-least-one-exit result; additional required independent paths belong to R09 under its own key. The regression set rule detects new failing keys; it does not detect worsening of a pre-existing key. Do not change these locked key shapes to imply otherwise. If the product later needs per-pinch regression classification, propose a separately versioned key-contract amendment and migrate fixtures and verifier together.

For same-key worsening, the finding keeps the corridor/room key and carries all relevant before/after affected geometries in `evidence_geometry`, plus old/new measurements and subissue labels in `evidence_metrics`. The UI must surface this as changed evidence even though the overall verifier outcome remains based on the locked new-key set rule.

### 5.4 Locked result semantics

Rule status follows the canonical shared schema and includes `PASS`, `FAIL`, `INDETERMINATE`, `NOT_EVALUATED`, and `NOT_APPLICABLE` where the rule/profile explicitly supports applicability. `NOT_APPLICABLE` is not a pass and must include its reason. Do not substitute a green “building safe” result. A profile summary may be `ILLUSTRATIVE_UNVERIFIED`; it is not certification.

For proposal verification, define `before_fails` and `after_fails` as sets of stable failing finding keys from comparable rule results. Compute:

```text
new_fail_keys = after_fails - before_fails
```

Build three indeterminate sets from the full before/after `RuleEvaluation[]`: `before_indeterminate_keys`, `after_indeterminate_keys`, and `relevant_indeterminate_keys`. The relevant set contains an unknown that is new after the proposal, affects the target rule or its declared dependency closure, or makes the target finding’s own rule NOT_EVALUATED/NOT_APPLICABLE. An unknown with the same key and same affected inputs in both assessments, outside the target/dependency closure, remains visible in the assessments but does not block this proposal’s outcome.

For these sets, use the `finding_key` of an INDETERMINATE `RuleFinding`; for a `RuleEvaluation` that is NOT_EVALUATED without a finding, use its stable `rule_id` as the evaluation key. A required evaluation or target subject missing entirely after the proposal is also relevant indeterminacy. Each `RuleEvaluation.subject_results` entry reports the status and finding keys for one stable subject (for example a corridor ID for R04 or room ID for R03). This prevents a missing/omitted evaluation from being mistaken for a resolved finding and allows one corridor to resolve while a sibling corridor still fails.

Apply this precedence using the target’s subject result, not the aggregate status for its whole rule:

1. If the target rule evaluation object or target subject result is missing after the proposal, or the target subject is INDETERMINATE, NOT_EVALUATED, or NOT_APPLICABLE when it was applicable before, outcome is `INDETERMINATE`. Apply this check to the target subject: when its subject result exists, do not substitute the aggregate rule status for that subject’s status. A vanished target fail key alone never means resolved.
2. If `relevant_indeterminate_keys` is non-empty for the target or its dependency closure, outcome is `INDETERMINATE` (while still showing any new failures).
3. Else if `new_fail_keys` is non-empty, outcome is `REGRESSION`.
4. Else if the target key is absent from `after_fail_keys` and its subject was evaluated PASS with no indeterminacy, outcome is `RESOLVED`. Sibling subjects may remain FAIL under the same aggregate `RuleEvaluation`; those failures do not block resolution of this target.
5. Else if the target remains failing but its comparable measured value improves in the rule’s documented direction, outcome is `PARTIALLY_RESOLVED`.
6. Otherwise outcome is `UNRESOLVED`.

Do not classify deterioration of a pre-existing finding as `REGRESSION` unless it creates a new failure key. Show worsening same-key metrics and additional pinch/path evidence as warnings with before/after values. The proposal-verification endpoint returns the `VerificationResult` together with both the full `before_assessment` and `after_assessment`; the UI uses those assessments to render the finding geometry and evidence, not just the key arrays. Keep unchanged unrelated unknowns visible but do not let them blanket the outcome as INDETERMINATE.

### 5.5 Exit-obstruction contract

`EXIT_OBSTRUCTION` measures the shortest distance in meters from an obstacle to its associated exit route, or to the exit geometry when no route applies. Touching or overlap measures `0`. The finding fails when `measured_value <= exit_route_buffer_m`. Higher distance means improvement. Choose the associated route/exit deterministically and document tie-breaking. The default illustrative buffer is `0.0 m`; there is no partial improvement while the object still touches/overlaps at that default. Do not apply the `0.01 m` revision-diff epsilon to this rule.

### 5.6 Door-width scope

`DOOR_WIDTH` is not in the AI proposal improvement-direction scope, and Agnes must not propose `widen_opening` in this version. A deterministic door-width check may be retained only when the profile has an explicit applicable criterion and required measurements; otherwise return NOT_EVALUATED with a reason. Do not imply an unsupported threshold or present door widening as an AI-resolvable action.

### 5.7 Canonical v3.2 schema vocabulary

The following TypeScript shape is the v3.2 contract target for `shared/schema.ts`. The Python models in `backend/app/models/layout.py` must mirror it; API payloads use the same names and JSON representation. There is no `obstacle` or `fire_equipment` element type: furniture and equipment can contribute obstacle geometry, and equipment subtype belongs in `properties`. `LayoutVersion` may remain a persistence-table name, but the API/domain document is `LayoutDocument` and its public identifier is always `layout_version_id`.

```typescript
export type Point2D = [number, number];
export type GeometrySpec =
  | { kind: "point"; coordinates: Point2D }
  | { kind: "linestring"; coordinates: Point2D[] }
  | { kind: "polygon"; coordinates: Point2D[][] };

export type ElementType =
  | "wall" | "room" | "corridor" | "door" | "furniture"
  | "equipment" | "exit" | "exit_route";
export type VersionLabel = "A" | "B" | "WORKING_COPY";

export interface ElementProperties {
  movable?: boolean | null;
  thickness_m?: number | null;
  width_m?: number | null;
  connects?: [string, string] | null;
  occupiable?: boolean | null;
  occupancy_count?: number | null;
  swing_direction?: "INWARD" | "OUTWARD_TO_EXIT" | "UNKNOWN" | null;
  spine?: Point2D[] | null;
  equipment_kind?: string | null;
  [key: string]: unknown;
}

export interface SourceRef {
  format: string;
  layer?: string | null;
  handle?: string | null;
  confidence: number;
  [key: string]: unknown;
}

export interface SourceTransform {
  scale_factor_to_m: number;
  origin_offset_m: Point2D;
  rotation_deg: number;
  is_mirrored: boolean;
}

export interface LayoutElement {
  id: string;
  type: ElementType;
  geometry: GeometrySpec;
  properties: ElementProperties;
  source_ref: SourceRef;
}

export interface LayoutDocument {
  layout_version_id: string;
  version_label: VersionLabel;
  units: "m";
  source_units: "mm" | "cm" | "m" | "ft" | "in" | "UNKNOWN";
  unit_resolution_status: "DECLARED" | "CONFIRMED_IN_PREFLIGHT" | "UNRESOLVED";
  transform: SourceTransform;
  bounds: [number, number, number, number];
  elements: LayoutElement[];
  warnings: string[];
}

export interface RuleConfig {
  min_corridor_clearance_m: number | null;
  critical_width_ratio: number | null;
  max_travel_distance_m: number | null;
  max_dead_end_m: number | null;
  min_door_width_m: number | null;
  outward_swing_occupancy_threshold: number | null;
  two_exit_min_occupancy: number | null;
  two_exit_min_area_m2: number | null;
  min_exit_remoteness_ratio: number | null;
  exit_route_buffer_m: number | null;
  max_equipment_access_distance_by_kind_m: Record<string, number>;
  equipment_path_model_version: string | null;
}

export interface GeometryConfig {
  precision_m: number;
  revision_diff_epsilon_m: number;
  door_corridor_snap_tolerance_m: number;
  corridor_max_sample_step_m: number;
  junction_exclusion_radius_m: number;
  width_tolerance_m: number;
  distance_tolerance_m: number;
  min_polygon_area_m2: number;
  repair_area_tolerance_ratio: number;
}

export type RuleFindingStatus = "PASS" | "FAIL" | "INDETERMINATE" | "NOT_APPLICABLE";
export type MeasurementUnit = "m" | "m2" | "ratio" | "count";
export interface FindingEvidenceGeometry {
  role: string;
  geometry: GeometrySpec;
  element_ids: string[];
}
export interface RuleFinding {
  finding_id: string;
  finding_key: string;
  rule_id: string;
  status: RuleFindingStatus;
  severity: string;
  affected_elements: string[];
  measured_value: number | null;
  required_value: number | null;
  unit: MeasurementUnit;
  pinch_point: Point2D | null;
  evidence_geometry: FindingEvidenceGeometry[];
  evidence_metrics: Record<string, number | string | boolean | null>;
  explanation: string;
  layout_version_id: string;
}

export type RuleEvaluationStatus =
  | "PASS" | "FAIL" | "INDETERMINATE" | "NOT_APPLICABLE" | "NOT_EVALUATED";
export interface RuleEvaluation {
  rule_id: string;
  status: RuleEvaluationStatus;
  not_evaluated_reason: string | null;
  findings: RuleFinding[];
  subject_results: RuleSubjectResult[];
}
export interface RuleSubjectResult {
  subject_id: string;
  status: RuleEvaluationStatus;
  finding_keys: string[];
}

export interface ProfileVersion {
  profile_version_id: string;
  name: string;
  version_number: number;
  rule_config_version: string;
  geometry_config_version: string;
  jurisdiction: string | null;
  code_edition: string | null;
  verification_status: "ILLUSTRATIVE_UNVERIFIED" | "PROFESSIONALLY_REVIEWED";
  enabled_rule_ids: string[];
  rule_config: RuleConfig;
  geometry_config: GeometryConfig;
}

export type AssessmentOutcome =
  | "INVALID_INPUT_BLOCKED" | "CRITICAL_EGRESS_VIOLATION"
  | "HIGH_EGRESS_VIOLATION" | "SUPPLEMENTAL_FIRE_SAFETY_FINDINGS"
  | "INCOMPLETE_REVIEW" | "REVIEW_REQUIRED_WARNINGS"
  | "NO_VIOLATIONS_IN_EVALUATED_CHECKS";
export interface AssessmentResult {
  layout_version_id: string;
  profile_version_id: string;
  outcome: AssessmentOutcome;
  rule_evaluations: RuleEvaluation[];
  findings: RuleFinding[];
  warnings: string[];
}

export type VerificationStatus =
  | "RESOLVED" | "PARTIALLY_RESOLVED" | "UNRESOLVED"
  | "REGRESSION" | "INVALID_PROPOSAL" | "INDETERMINATE";
export interface VerificationResult {
  verification_id: string;
  status: VerificationStatus;
  target_finding_key: string;
  target_subject_id: string;
  before_fail_keys: string[];
  after_fail_keys: string[];
  new_fail_keys: string[];
  before_indeterminate_keys: string[];
  after_indeterminate_keys: string[];
  relevant_indeterminate_keys: string[];
  working_copy_version_id: string | null;
  summary: string;
}

export interface ProposalVerificationResponse {
  verification: VerificationResult;
  before_assessment: AssessmentResult;
  after_assessment: AssessmentResult;
  attempt_history: VerificationAttemptSummary[];
}

export interface VerificationAttemptSummary {
  attempt_number: number;
  proposal_id: string | null;
  status: VerificationStatus;
  feedback_sent_to_agnes: string[];
}

export type ProposalAction =
  | { action: "move_element"; element_id: string; dx: number; dy: number; reason: string }
  | { action: "rotate_element"; element_id: string; angle_deg: number; reason: string }
  | { action: "remove_element"; element_id: string; reason: string }
  | { action: "flag_for_manual_redesign"; element_id: string; reason: string };

export interface ProposalRequest {
  target_finding_key: string;
  objective: string;
  max_suggestions: number;
}
export interface Proposal {
  proposal_id: string;
  target_finding_key: string;
  actions: ProposalAction[];
  rationale: string;
  assumptions: string[];
  model_id: string;
  prompt_version: string;
}

export type DiffStatus = "ADDED" | "REMOVED" | "MODIFIED" | "RELOCATED" | "UNCHANGED" | "UNCERTAIN";
export interface DiffEntry {
  status: DiffStatus;
  before_element_id: string | null;
  after_element_id: string | null;
  element_type: ElementType;
  confidence: number;
  reason: string;
  candidate_ids: string[];
}
export interface RevisionDiff {
  layout_a_version_id: string;
  layout_b_version_id: string;
  changes: DiffEntry[];
}

export type ApprovalDecision = "APPROVED" | "REJECTED";
export interface ApprovalRecord {
  approval_id: string;
  verification_id: string;
  decision: ApprovalDecision;
  reviewer_note: string;
  decided_at: string;
}
```

`NOT_EVALUATED` belongs to the rule-evaluation/run status, not `RuleFindingStatus`; do not make a skipped check look like a finding. Keep `NOT_APPLICABLE` as a rule evaluation/finding status only where the canonical model supports it. `LayoutDocument.units` is always normalized meters; `source_units`, `unit_resolution_status`, and `transform` preserve source-unit and scale interpretation needed by R01. `occupancy_count` and `swing_direction` are explicit typed `ElementProperties` fields; equipment subtype is the typed `equipment_kind` property. Do not rely on the catch-all index signature for any field used by a rule. `RuleFinding.unit` is a measurement-unit union, never a hardcoded meter literal. `evidence_geometry` carries paths, pinch transects, and other displayable geometries; R05 emits the measured egress path as a `linestring` there. All rule thresholds, geometry tolerances, and enabled-rule IDs are available through the versioned `ProfileVersion`; rule functions receive that profile, not only its threshold subobject. There are no fallback threshold constants inside the rule functions.

`RuleEvaluation.status` is the aggregate rule status; `subject_results` is authoritative for target-specific verification. Use stable subject IDs: `LAYOUT` for R01, element ID for R02, room ID for R03/R05/R09/R10, corridor ID for R04, terminal-node ID for R06, route/obstacle pair for R07, and door ID for R08. Populate one R04 subject result per corridor even when the aggregate R04 status is FAIL because another corridor fails.

The snippet is the complete required contract surface for layout, rule configuration, findings, rule evaluation, assessment, proposal payloads, revision diff, verification, and human approval. The implementation may add fields, but cannot rename or omit these. Any API/schema addition must update TypeScript, Pydantic, database serialization, and contract tests together.

## 6. Rule profile and evaluation model

The ten rule families below remain the intended product scope. Every rule has an ID, version, applicability predicate, input requirements, dependencies, units, configured thresholds, computation method, evidence payload, uncertainty conditions, and tests. Rule configuration is explicit and versioned. No threshold is described as a legal minimum unless tied to a reviewed jurisdiction-specific code profile.

The agreed base illustrative defaults are: minimum corridor clearance `1.20 m`, door clear width `0.85 m` if that optional deterministic sub-check is enabled and its applicability is established, and exit-route obstruction buffer `0.0 m`. These are not code-compliance claims. Store them in the versioned profile; do not hardcode them in rule implementations. The separate near-miss demo profile described in §6.1.1 intentionally overrides only the exit buffer for that demonstration.

For the hackathon demo, ship a curated, fully mapped illustrative profile and clearly show its name, version, thresholds, and limitations. For real uploads, missing or ambiguous inputs lead to INDETERMINATE or NOT_EVALUATED, not an invented PASS. Relevant authority references may be added only after a qualified review maps each requirement to the adopted code edition and clause. NBC Part 4 is a possible India-specific reference for fire and life safety/egress, but mentioning it does not establish compliance; record its applicable edition and clause before claiming a code mapping. [Bureau of Indian Standards — National Building Code](https://www.bis.gov.in/standards/national-building-code/?lang=en)

### 6.1 Rule catalogue

| ID | Rule family | Core behavior | Required inputs / uncertainty |
|---|---|---|---|
| R01 | Units and plan bounds | Establish consistent metric plan extent; reject invalid or implausibly transformed bounds. | Declared or human-confirmed source units; conversion provenance. Unknown units block measurement-dependent rules. |
| R02 | Geometry validity | Validate supported geometry and apply locked repair/rejection policy. | Geometry kind, bounds, validity. Empty, multipart, or collection repair output is HTTP 422. |
| R03 | Connectivity and exit reachability | Build room/corridor/door/exit connections from declared geometry and reviewed mappings; determine whether each in-scope room can reach an exit. Surface uncertain topology. | Required doors, connections, and mapped exits; human confirmation may be needed for ambiguous real CAD. Never fabricate a connection. |
| R04 | Corridor clear width | Measure minimum clear width across navigable corridor, including vertex-projected transects so pinches between regular stations are not missed. | Valid corridor boundary and obstacle geometries; explicit threshold. Ambiguous centerline/segments or unsupported precision means INDETERMINATE. |
| R05 | Travel distance | Calculate route distance on an obstacle-aware navigable model; use a visibility graph where the profile requires it, not straight-line distance. | Reviewed traversable space, doors, obstacles, exit destinations, configured criterion; R03 topology must be valid. |
| R06 | Dead ends | Identify dead-end corridor segments under the configured graph definition and measure their extent. | Reviewed corridor graph and threshold. If topology is not established, no definitive result. |
| R07 | Exit obstruction/approach | Apply exact locked `EXIT_OBSTRUCTION` distance semantics. Any additional approach-zone check must be separately identified, versioned, and configured. | Obstacle, deterministic associated route or exit, buffer. Missing association is INDETERMINATE. |
| R08 | Door width / swing | Optional deterministic check only with an explicit applicable criterion and complete measurement. Not an Agnes action. | Door geometry and verified criterion; otherwise NOT_EVALUATED. Agnes cannot propose widening. |
| R09 | Two-way egress / exit remoteness | Evaluate independent exits and configured remoteness where profile criteria and required inputs are available. | Reviewed topology, occupancy/area criteria, and exit geometry; otherwise INDETERMINATE/NOT_EVALUATED. |
| R10 | Fire-equipment coverage | Evaluate mapped fire-safety equipment coverage as a separate supplemental review, not egress compliance. It cannot turn an egress failure into PASS. | Equipment type/location and chosen illustrative or professionally reviewed coverage model, assumptions, and required room/occupancy inputs. Missing inputs yield INDETERMINATE/NOT_EVALUATED. |

### 6.1.1 Complete configurable thresholds

`ProfileVersion` is the resolved, immutable configuration snapshot passed to every rule run. The rule functions read enabled rule IDs from `profile.enabled_rule_ids`, thresholds from `profile.rule_config`, and geometric tolerances from `profile.geometry_config`; they must not substitute defaults when a value is absent. `RuleConfig` holds rule thresholds, while `GeometryConfig` holds computation tolerances; both are versioned through the profile. A missing required threshold makes the affected rule `NOT_EVALUATED` with `MISSING_PROFILE_THRESHOLD`.

| Configuration field | Rule use | Unit | Default policy |
|---|---|---|---|
| `min_corridor_clearance_m` | R04 minimum clear width | m | Demo illustration: 1.20 m; configurable by profile. |
| `critical_width_ratio` | R04 critical severity boundary | ratio | Must be explicitly configured; no hidden default. |
| `max_travel_distance_m` | R05 maximum navigable route distance | m | Must be explicitly configured for the selected profile. |
| `max_dead_end_m` | R06 maximum dead-end spur length | m | Must be explicitly configured. |
| `min_door_width_m` | R08 optional deterministic door-width subcheck | m | Demo illustration: 0.85 m only if the check is enabled and applicable. Never an Agnes action. |
| `outward_swing_occupancy_threshold` | R08 swing-direction applicability | persons | Must be explicitly configured; otherwise the swing subcheck is not evaluated. |
| `two_exit_min_occupancy` | R09 two-exit trigger | persons | Must be explicitly configured. |
| `two_exit_min_area_m2` | R09 two-exit trigger | m² | Must be explicitly configured. |
| `min_exit_remoteness_ratio` | R09 exit separation relative to room/building diagonal | ratio | Must be explicitly configured. |
| `exit_route_buffer_m` | R07 obstruction clearance | m | Canonical base configuration remains the locked 0.0 m. The named near-miss demo profile overrides it to 0.30 m for demonstration only; label this as illustrative, not a code requirement. Higher distance is improvement. |
| `max_equipment_access_distance_by_kind_m` | R10 maximum navigable path from a room to each required equipment kind | m per equipment kind | Each included equipment kind needs its own explicit configured value and coverage basis. |
| `equipment_path_model_version` | R10 path computation definition | version label | Must identify the deterministic path model used. |

`GeometryConfig` also explicitly supplies geometry precision, revision diff epsilon, door-to-corridor snap tolerance, corridor sample step, junction exclusion radius, width and distance tolerances, minimum polygon area, and any safe single-polygon repair tolerance. These are not rule thresholds. The locked values remain `precision_m = 0.001`, `revision_diff_epsilon_m = 0.01`, and door/corridor connection tolerance `0.2 m`; do not reuse the revision epsilon for rule results.

### 6.1.2 Overall assessment outcome

The API returns an `AssessmentResult` for a successfully accepted plan. A geometry request rejected under the locked 422 policy returns a validation error instead of a fabricated assessment. For accepted plans, derive `outcome` in this order:

1. `INVALID_INPUT_BLOCKED` when a blocking R01 validation failure prevents rule execution.
2. `CRITICAL_EGRESS_VIOLATION` when a confirmed critical egress finding exists (R03 reachability, R04 critical-width condition, or R07 obstruction as configured).
3. `HIGH_EGRESS_VIOLATION` when any other required egress rule R04–R09 has a FAIL.
4. `SUPPLEMENTAL_FIRE_SAFETY_FINDINGS` when R10 has a FAIL and no higher-priority egress outcome applies. This is explicitly equipment coverage, not egress compliance.
5. `INCOMPLETE_REVIEW` when any enabled, applicable rule is `INDETERMINATE` or `NOT_EVALUATED` and no higher-priority failure outcome applies. Include incomplete counts even when a failure outcome takes precedence.
6. `REVIEW_REQUIRED_WARNINGS` when there are no failures or incomplete required checks but import/geometry warnings require human review.
7. `NO_VIOLATIONS_IN_EVALUATED_CHECKS` only when every enabled applicable rule is PASS or NOT_APPLICABLE and no review warnings exist. This never means the building is safe or certified.

Rule-level `NOT_APPLICABLE` is permitted only with a recorded applicability reason. Never use a fixed minimum evaluated-rule count; derive required checks from the profile and rule applicability.

Do not use a single fragile requirement such as “at least 8 rules evaluated”: some rules are legitimately not applicable. Define required rule sets by profile and applicability, list exclusions with reasons, and report completeness by category. Overall status cannot be PASS if a required applicable rule is indeterminate, not evaluated, or missing.

### 6.2 Geometry and measurement safeguards

- Corridor clearance uses the navigable corridor region after subtracting applicable obstacles. Implement regular transects and transects projected from relevant obstacle/boundary vertices, with deterministic endpoint and split-corridor handling.
- Multi-element rule evaluations retain per-subject statuses and measurements alongside their aggregate status. A passing corridor subject remains PASS even if another corridor makes aggregate R04 FAIL.
- Do not advertise a numerical error bound unless mathematically established and tested. If geometry or sampling cannot support a reliable minimum, return INDETERMINATE and explain why.
- Travel distance follows the declared navigable network and obstacles. Straight-line room-centroid-to-exit distance is not a substitute.
- Exit association is deterministic. Define ordering and stable tie-breaks for multiple routes/exits and include the selected association in evidence.
- Preserve canonical geometry internally; use the locked precision for canonicalization/comparison. Keep rule measurement tolerances separate from revision matching epsilon.
- Store every profile threshold and method with a version. Results include units, threshold, measured value, geometry references, and method version.

## 7. Agnes AI as the central product interaction

### 7.1 Agnes responsibilities

Agnes (the agreed `agnes-3.0-flash` model through the team’s approved Agnes endpoint) makes the workflow useful by:

1. Helping a reviewer express an objective, such as “clear the exit route while preserving room access.”
2. Translating deterministic findings into plain-language explanations tied to exact finding and geometry evidence.
3. Asking targeted questions when missing mapping, units, topology, occupancy, or equipment information prevents evaluation.
4. Proposing a small ranked set of typed interventions with rationale, affected elements, expected rule effects, and uncertainty.
5. Explaining old-versus-new changes and why dependent checks were rerun.
6. Summarizing completed deterministic verification without changing, suppressing, or inventing findings.

### 7.2 Bounded proposal and verification loop

Allowed proposal actions in this release: `move_element`, `rotate_element`, `remove_element` (movable items only), and `flag_for_manual_redesign`. Do not expose arbitrary code, free-form geometry patches, or `widen_opening`. Validate every field against a typed schema, bounds, movable-element policy, unit rules, and permissions. Maximum: **three total Agnes proposal attempts** for one user request, including the initial response; invalid responses count toward the limit.

Use an action preference order: try a safe `move_element` first, then `rotate_element`; consider `remove_element` only when a move/rotation cannot solve the finding, only for elements explicitly marked movable, and with a clear rationale that the reviewer must approve. Enforce this order server-side: reject `remove_element` in attempt 1; in later attempts accept it only if attempt history shows a move/rotation was tried or ruled out with a specific geometric reason. `flag_for_manual_redesign` is the safe fallback when a typed action cannot be justified. Agnes cannot directly remove or commit an element: every proposal is only a preview until the reviewer approves it.

For each attempt:

1. Give Agnes the reviewer objective, relevant finding evidence, allowed action schema, current best candidate summary, and prior attempt outcomes. Do not send secrets or unrelated plan data.
2. Parse structured output and reject malformed or out-of-scope actions. Treat model output as untrusted. Return validation errors to Agnes and automatically retry if an attempt remains; never apply the invalid action.
3. Apply the proposal to a child working copy of the last best non-regressing candidate. Never mutate Version A or Version B. If the attempt is invalid or regresses, discard that child and preserve the last best candidate.
4. Run geometry validation and the complete applicable rule set on the candidate copy.
5. Compare before/after outcomes using the locked finding-key set rule and documented rule-specific improvement directions.
6. If verification is `UNRESOLVED`, `PARTIALLY_RESOLVED`, or `REGRESSION`, automatically send Agnes a structured retry message containing the target result, new failing keys, changed measurements/evidence, and reason the attempt failed. Ask it for a different or refined proposal. Repeat up to the three-attempt limit.
7. If a relevant result becomes INDETERMINATE/NOT_EVALUATED, required mapping/data is missing, or validation fails, stop automatic retries and ask the reviewer for the missing information or manual review. Agnes must not guess missing facts.
8. Stop early when the target is RESOLVED with no regression, or when the attempt limit is reached. Show the full attempt history, proposal previews, and before/after assessments. The reviewer accepts or rejects the best candidate; no proposal is auto-approved. Acceptance creates an auditable version and is not code compliance or professional sign-off.

The demo centers on this loop: engine finding → Agnes understands the goal → bounded proposal → full deterministic check → automatic evidence-based retry when needed → resolved issue or caught regression. Include at least one harmful proposal correctly rejected because it creates a new failure, and one that improves the target without a new failure. Use a clearly labelled seeded proposal fixture when a specific harmful proposal is needed on cue; do not depend on a live model misbehaving. Do not choreograph false success or imply Agnes verified safety.

### 7.3 AI reliability and safety

- API keys stay server-side in `.env`; `.env` is excluded from Git. Rotate any key previously pasted into chat or committed accidentally.
- Use timeouts, bounded retries, response-size limits, and clear provider errors. Deterministic analysis remains available when Agnes is unavailable.
- Log model/version, prompt-template version, request IDs where allowed, validated action, and reviewer decision. Do not log secrets or unnecessary plan data.
- Use structured outputs and schema validation. Defend against prompt injection in filenames, layer names, labels, and uploaded text.
- Agnes may explain or propose; only the deterministic engine produces rule statuses. Never call an AI response a pass/fail result.

## 8. Revision matching and change analysis

Matching order: stable SafeRev element ID; trustworthy source handle plus source-file identity; then spatial fallback. Spatial matching uses configured, versioned thresholds and compatible element types. Distance gates, IoU cutoffs, size ratios, confidence thresholds, and context radii must not remain unexplained hardcoded constants. Report candidate identity, method, confidence, and ambiguity. If multiple candidates are plausible or confidence is low, report an uncertain match and trigger full evaluation for affected rules.

RANSAC alignment and Hungarian assignment may remain as later methods if benchmark evidence justifies them; they are not prerequisites for the basic demo. Alignment cannot silently scale a plan: resolve units/orientation explicitly and store transform/residual evidence. Do not hide unmatched elements to make the diff appear cleaner.

`RevisionDiff` contains stable added, removed, modified, unchanged, and uncertain entries, source IDs, method, confidence, and a human-readable reason. The `0.01 m` epsilon applies only to revision geometry comparisons, not rule measurements. UI labels should say “Cabinet moved” or “Exit route changed,” not expose raw UUIDs or internal finding keys by default.

## 9. Data model, persistence, and audit

Use the canonical v3.2 schema in §5.7 as the only domain/API naming authority. The full relational model contains **20 tables**: `users`, `rule_profiles`, `rule_profile_versions`, `projects`, `project_members`, `layout_versions`, `working_copy_sessions`, `analysis_runs`, `rule_evaluations`, `rule_findings`, `proposals`, `proposal_actions`, `verifications`, `comparisons`, `element_matches`, `finding_diffs`, `review_decisions`, `audit_events`, `background_jobs`, and `exported_reports`. Any migration, seed data, API route, or ORM model must use the v3.2 names and semantics; never reintroduce v3.1 aliases such as `base_version_id` in a public API (use `base_layout_version_id` where that database relation is needed). The v3.1 migration is a reference only and must be rewritten against this v3.2 contract before use. A may implement only the migration needed for the current delivery stage, but the documented full inventory remains 20 and deferred tables must be marked deferred, not claimed as implemented.

Store immutable plan versions, source metadata, unit conversions, confirmed mappings, rule profiles/config versions, rule runs/evidence, revision diffs, Agnes requests/proposals, working copies, verification results, reviewer decisions, and export metadata. Store a canonical content hash for integrity and reproducibility. A hash chain can make tampering detectable within its threat model, but it is not a cryptographic signature and does not prove a qualified person signed or approved a plan. Rename “Signed Provenance Export” to “Integrity-Checked Review Export” unless signer identity, signing key custody, signature format, verification method, and revocation plan are actually implemented and reviewed.

Persist machine-readable JSON and a readable report. Version schemas and profiles. Record the complete rule run and its deterministic revision impact trace. If selective result reuse is implemented after the hackathon, record source/target versions and dependency fingerprints. Escape user-controlled labels in exports. Define retention and deletion behavior for uploaded building plans.

## 10. API and frontend behavior

Keep one frontend app and import shared types from root `shared/schema.ts` through its configured alias. The backend owns rule and verification truth. Frontend renders and requests actions; it does not recreate rule logic.

Core API operations include project create/read, plan upload/read, single-plan analysis, revision comparison, DXF inspection/import, Agnes proposal request, proposal verification, reviewer decision, and report export. Every endpoint uses `layout_version_id`. `GET /projects/{id}` returns `layout_a_version_id` and `layout_b_version_id` (or agreed nullable representation), never legacy version `_id` fields. Invalid/rejected geometry returns HTTP 422 with element IDs and actionable reasons.

The approval endpoint remains `POST /verifications/{ver_id}/approve`. Its `{ver_id}` is the same value as `VerificationResult.verification_id`, and the stored `ApprovalRecord.verification_id` references it. Do not add a separate `POST /approvals` route unless the team deliberately revises the API contract.

The UI distinguishes failure, uncertainty, not evaluated, resolved proposal, regression, partial improvement, and human approval. Show profile name/version, thresholds, limitations, selected route/exit, evidence, and missing information. In revision mode, show the changed elements and potentially affected rules, then disclose that the full applicable rule suite was run. Never show “building safe.”

DXF is a staged workflow: inspect file metadata, layers, entities, units, warnings; ask the user to map supported layers; preview; require review of uncertain semantics; then create an immutable plan version. Do not modify the source file. Report unsupported entities, nested blocks, XREFs, unit ambiguity, and lossy conversions. DXF is not required for the primary demo; use curated JSON/sample presets unless DXF is reliable.

## 11. Demo and benchmark

Use frozen, versioned fixtures with expected findings and exact denominators. Do not select only cases the engine passes. Report applicable, evaluated, indeterminate, not-evaluated, detected, and missed counts. Separate geometry-engine accuracy from Agnes proposal quality.

Minimum demonstration set:

- A single-plan baseline with a corridor pinch, blocked route, reachable room, and unreachable room.
- **Two-corridor target-resolution test:** before the proposal, Corridor A and Corridor B both fail R04. The proposal clears A while B remains failing. The aggregate R04 stays FAIL, but A’s `RuleSubjectResult` is PASS, A’s target key is absent from `after_fail_keys`, and no new failure key appears; verification must return `RESOLVED` for Corridor A while the UI still reports Corridor B’s failure.
- In the named near-miss demonstration profile (`exit_route_buffer_m = 0.30 m`), a cabinet 0.01 m from its route still fails. This profile-only value demonstrates non-zero clearance behavior and is not represented as a code threshold; the canonical base configuration remains 0.0 m.
- A small revision where one region changes and downstream checks are correctly invalidated.
- A dependent-change case: a room boundary/access change affects a door/corridor connection and therefore reachability/travel; show these rules in the deterministic impact trace and verify the full rule run reports the resulting state.
- **SCN-10 regression catch (allowed Agnes action):** Corridor A fails clearance because movable cabinet `FURN-012` blocks it. Agnes proposes `move_element` for `FURN-012` out of Corridor A. The fixture places the proposed cabinet in Room B’s mapped exit-access route. The candidate therefore resolves `CORRIDOR_CLEARANCE:CORR-A` but creates `EXIT_OBSTRUCTION:ROUTE-B:FURN-012`. Full candidate re-verification must report `REGRESSION` because the after-failure set contains that new key. The proposal is a deterministic seeded fixture; the live model is not expected to produce it on cue.
- One successful Agnes proposal and one harmful/invalid proposal rejected by typed validation or deterministic recheck.
- One uncertainty example from incomplete mapping or ambiguous topology.
- A recorded full-run result for every revision fixture; selective-cache parity is post-hackathon work and is not required for the demo.

Label fixtures synthetic/curated and rules illustrative. Make no fabricated performance claims, compliance claims, or endorsements. For Agnes, measure valid-action rate, target-resolution rate, new-failure rate, rejection reasons, and reviewer choice with denominators and model/prompt version.

## 12. Security, privacy, and operational boundaries

Validate file type/size, parse time, geometry count, nesting depth, and numeric ranges. Treat plans and embedded text as untrusted. Use safe filenames, isolated temporary storage and cleanup. Restrict CORS, keep credentials server-side, avoid logging plan contents, apply project access checks, and protect exports. Implement RBAC/JWT and rate limiting for production, staged behind the demonstrable path. If a worker is added, make jobs idempotent and expose failure states; synchronous bounded execution is acceptable for the first demo.

## 13. Sequential implementation and ownership (no shared tasks)

The team uses the strict sequence Pratham requested: **A completes and pushes all A-owned work; only after that handoff does B begin B-owned work.** There is no parallel coding, no shared implementation task, and A does not keep adding rules while B works. B starts from A’s pushed commit and extends it without rewriting A’s canonical geometry/rule engine. The final team gate after B is verification/QA, not another development stage.

### Stage A — Developer A builds and hands off

**A owns the complete foundation and single-plan review path:**

1. First write the v3.2 `shared/schema.ts`, matching Pydantic models in `backend/app/models/layout.py`, and the migration/model field map from §9. Then implement project/layout models, geometry validation, metric units, and locked HTTP 422 repair rejection. Add contract-parity tests so camel/snake case JSON, enum values, version IDs, and rule keys agree before either feature stage proceeds.
2. Rule configuration and the complete deterministic R01–R10 engine for the agreed v3.2 demo profile, with applicability, uncertainty, evidence, and tests. Every rule enabled in the demo profile must be implemented before handoff; an unimplemented enabled rule blocks the handoff. A rule may be excluded only by an explicit profile decision before implementation, and it must not be claimed as evaluated.
3. Publish and test the stable finding-key registry and exact proposal-verification contract. A owns the rule-engine interfaces; B implements the proposal verifier in Stage B using those published semantics, with no shared implementation of the verifier.
4. Plan/project persistence, migrations, backend setup, and APIs for upload, analysis, project, and version reads.
5. Curated JSON fixtures and the single-plan frontend: load plan, view findings, inspect evidence and limitations.
6. Unit/API tests for geometry, rules, invalid inputs, and keys; sample outputs used by B.
7. A commits and pushes the foundation on A’s branch and makes the exact handoff commit available. A writes a handoff note with commit, implemented contracts, known gaps, commands, and fixture outputs.

**A completion gate:** clean install and CI pass; single-plan sample works end-to-end; all R01–R10 enabled in the agreed demo profile are implemented and tested; schema/rule contracts match this document; no secrets are committed. If A has not met this gate, B waits and does not start coding. Once B starts, A’s Stage A work is frozen; any later contract correction is handled as an explicit follow-up change, not overlapping implementation.

### Stage B — Developer B continues from A’s pushed work

**B owns the sequential extension:**

1. Sync the exact A handoff commit and run A’s documented checks before editing.
2. Implement Agnes client and objective/question/proposal experience using canonical types and A’s findings.
3. Implement typed proposal validation, working-copy edits, preview, full deterministic re-verification, and reviewer decision flow. Do not alter rule semantics.
4. Implement revision matching/diff and the deterministic change-to-rule impact trace, then run the full applicable rules on the proposed version. Do not build a result cache for the hackathon demo.
5. Implement reports, benchmark measures, and end-to-end scenarios including SCN-10 and the revision impact trace.
6. Commit and push the extension. Record contract mismatches as explicit change proposals rather than silently forking types or rewriting A’s engine.

### Final team gate

After B completes, run full CI on the combined branch, replay every frozen fixture, verify each revision shows its impact trace and full evaluation, verify Agnes proposal/retry flow and SCN-10, review uncertainty wording, and inspect a fresh install. This is QA, not shared implementation ownership.

```text
A: foundation + single-plan deterministic review → push handoff
                         ↓
B: Agnes proposal/verification + revision/dependency workflow → push extension
                         ↓
Team: full QA, benchmark replay, and final demo
```

## 14. Delivery priorities without deleting product scope

The full product scope remains intact; sequence delivery to protect a usable demo:

1. **Demo-critical:** canonical layout and mapped profile; core egress rules; single-plan analysis; Agnes proposal → working-copy preview → full verification; caught regression; uncertainty messaging.
2. **Revision-critical:** stable matching, human-readable diff, deterministic impact trace for core rules, full evaluation of the proposed version, and user choice of retained version. Selective cached evaluation is post-hackathon.
3. **Extended review:** travel distance, dead ends, door width only with an applicable criterion, equipment coverage as a separate supplemental result, broader DXF support, more report formats.
4. **Production hardening:** full 20-table migrations where needed, workers, RBAC/JWT, rate limiting, genuine signed exports only if signing is implemented, deployment and retention controls.

These priorities sequence work; they do not permit deferred items to be labelled done. The demo foregrounds the verified-AI loop and small-change impact trace, not infrastructure screens.

## 15. Acceptance criteria

1. Single-plan workflow checks a complete proposed layout and labels outcomes with evidence and limits.
2. Revision workflow identifies changes, displays the deterministic dependency impact trace, and runs every applicable rule against complete proposed-plan inputs.
3. Hackathon implementation has no result cache; the screen accurately reports a full run. Any later selective reuse must have exact version/config/dependency fingerprints and automated parity against full runs.
4. UI allows retaining old or proposed version and does not assume newer is preferred.
5. Agnes is central to goal interpretation and typed proposals; deterministic code alone determines statuses.
6. Every Agnes proposal is validated, applied to a working copy, and fully rechecked before acceptance.
7. Harmful proposal creating a new failing key is reported as REGRESSION under the locked set rule.
8. Repairs yielding empty, multipart, or geometry collection are rejected with HTTP 422; no pieces are dropped.
9. All ten rule families have a registered stable finding-key strategy; the three pre-existing key shapes remain unchanged. Canonical TS/Python/SQL/API naming matches §§5.7 and 9.
10. R06 preconditions/applicability are explicit; no fixed “8 rules evaluated” shortcut masks N/A cases.
11. Table counts and audit terminology agree: 20 full-schema tables; hash chain is not described as a signature.
12. Thresholds, matching tolerances, and profile versions are explicit; no “zero hardcoded assumptions” claim while constants remain unexplained.
13. Frozen benchmark denominators and scenario outcomes are reproducible; the full rule suite runs for each supported revision fixture.
14. A completes and pushes before B begins; each stage has one owner and explicit handoff.
15. No certification, building-safety, guaranteed-rescue, or code-compliance claim without professional and code-specific validation.
16. R05, R06, R08, R09, and R10 thresholds come only from the versioned profile; absent required values produce NOT_EVALUATED, never a hardcoded substitute.
17. The canonical schema explicitly carries source-unit provenance, occupancy, door swing, profile and geometry configuration, assessment outcome, evidence geometries, proposals, revision diffs, and approval records.
18. Measurements declare their units; R09 ratios are not represented as meters, and R05 evidence includes the measured route polyline.
19. The documented corridor-level and room-level key granularity limits are visible in the UI as extra/worsened evidence, without falsely reporting a new-key REGRESSION.
20. The full v3.2 TypeScript/Python contract and migration mapping are written by A before rule implementations; B consumes them without restoring v3.1 aliases.
21. `run_all_rules` and `run_single_rule` return `RuleEvaluation` objects, so NOT_EVALUATED is represented without inventing a `RuleFinding` status.
22. A target that becomes NOT_EVALUATED/INDETERMINATE cannot be labelled RESOLVED; unchanged unrelated unknowns do not blanket the proposal outcome.
23. A two-corridor regression test starts with Corridors A and B both failing R04, moves an obstacle so A passes while B still fails, and confirms aggregate R04 remains FAIL while verification for target Corridor A is RESOLVED. The UI must continue to display Corridor B's failure.
24. Agnes receives failed verification evidence and can retry automatically up to three total attempts; each candidate is fully rechecked and none is auto-approved.
25. Moves/rotations rank ahead of removal; removing a movable element is a last resort requiring the reviewer’s approval.
26. The near-miss demo profile uses a named non-zero buffer while the agreed base buffer remains 0.0 m; both values are clearly labeled illustrative.

## 16. Changes from v3.1

- Made Agnes central to the reviewer journey and demo while preserving deterministic rule authority.
- Added a deterministic revision impact trace; the hackathon build runs the full rule suite instead of implementing result caching.
- Required full checks for every Agnes candidate and every proposed revision plan.
- Replaced parallel/shared-task language with A foundation → push → B continuation.
- Reconciled IDs, result semantics, keys, exit obstruction, repair rejection, route/door contracts, and API names with locked alignment.
- Added stable keys for all ten retained rule families while preserving the three existing key shapes exactly; added the canonical v3.2 schema target and removed the conflicting v3.1 appendix from this active spec.
- Rewrote SCN-10 as a permitted `move_element` proposal that resolves one finding and creates a different exit-obstruction finding.
- Completed the rule-profile threshold set, typed proposal/diff/approval payloads, source-unit and occupancy fields, overall assessment outcome, evidence geometries, and unit-aware measurements.
- Documented the exact granularity limit of corridor/room-level locked finding keys instead of overstating what the set-based regression rule detects.
- Changed the hackathon revision flow to show a deterministic affected-check trace while always running the complete applicable rule suite; selective result caching is post-hackathon.
- Changed rule-run interfaces to return `RuleEvaluation` objects, hardened verification against missing/NOT_EVALUATED target results, and limited INDETERMINATE outcomes to new or relevant unknowns.
- Added automatic evidence-based Agnes retries (up to three proposal attempts), server-enforced move/rotate-before-remove policy, and a named 0.30 m near-miss demonstration profile while retaining the 0.0 m base config.
- Corrected the 18/20 table inconsistency and removed the false equivalence between a hash chain and a signed decision.
- Clarified R06 preconditions and removed brittle minimum evaluated-rule count.
- Kept all ten rule families; separated equipment coverage from egress conclusions and made missing data explicit.
- Required versioned matching/threshold configuration, conservative uncertainty, deterministic association, and benchmark parity.
- Kept long-term scope while sequencing delivery for a polished, credible demo.

---

**Document control:** This v3.2 is the active corrected baseline. The original v3.1 file remains unchanged and separate; do not attach it beside this specification when asking a coding agent to implement v3.2. The three original finding-key shapes remain locked. The additional registered keys are an explicit additive contract amendment needed for the retained ten-rule scope; A must place them in the canonical schema first and B must consume that same schema. If this v3.2 document conflicts with the locked geometry/version/API contracts, preserve those exact contracts and update this document before coding.
