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
  spine?: Point2D[] | null;
  [key: string]: unknown;
}

export interface SourceRef {
  format: string;
  layer?: string | null;
  handle?: string | null;
  confidence: number;
  [key: string]: unknown;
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
  bounds: [number, number, number, number];
  elements: LayoutElement[];
  warnings: string[];
}

export interface RuleConfig {
  min_corridor_clearance_m: number;
  min_door_width_m: number;
  exit_route_buffer_m: number;
}

export type RuleFindingStatus = "PASS" | "FAIL" | "INDETERMINATE" | "NOT_APPLICABLE";

export interface RuleFinding {
  finding_id: string;
  finding_key: string;
  rule_id: string;
  status: RuleFindingStatus;
  severity: string;
  affected_elements: string[];
  measured_value: number | null;
  required_value: number | null;
  unit: "m";
  pinch_point: Point2D | null;
  explanation: string;
  layout_version_id: string;
}

export type VerificationStatus =
  | "RESOLVED"
  | "PARTIALLY_RESOLVED"
  | "UNRESOLVED"
  | "REGRESSION"
  | "INVALID_PROPOSAL"
  | "INDETERMINATE";

export interface VerificationResult {
  status: VerificationStatus;
  target_finding_key: string;
  before_fail_keys: string[];
  after_fail_keys: string[];
  new_fail_keys: string[];
  indeterminate_keys: string[];
  working_copy_version_id: string | null;
  summary: string;
}

export type ProposalActionType =
  | "move_element"
  | "rotate_element"
  | "remove_element"
  | "widen_opening"
  | "flag_for_manual_redesign";

export interface ProposalAction {
  action: ProposalActionType;
  element_id: string;
  dx?: number | null;
  dy?: number | null;
  angle_deg?: number | null;
  target_width_m?: number | null;
  reason?: string;
}

export type ApprovalDecision = "APPROVED" | "REJECTED";

export interface ApprovalRecord {
  approval_id: string;
  verification_id: string;
  decision: ApprovalDecision;
  reviewer_note: string;
  decided_at: string;
}

export type DiffStatus = "ADDED" | "REMOVED" | "MODIFIED" | "RELOCATED" | "UNCHANGED" | "UNCERTAIN";

export interface DiffEntry {
  status: DiffStatus;
  before_element_id: string | null;
  after_element_id: string | null;
  element_type: string;
  confidence: number;
  reason: string;
  candidate_ids: string[];
}

export interface RevisionDiff {
  layout_a_version_id: string;
  layout_b_version_id: string;
  changes: DiffEntry[];
}
