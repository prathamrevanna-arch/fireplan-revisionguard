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

