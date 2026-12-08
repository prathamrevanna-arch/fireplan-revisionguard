import { useState } from "react";
import type { LayoutDocument, ProfileVersion } from "@shared/schema";

export interface ProjectSetupModalProps {
  open: boolean;
  loading: boolean;
  profiles?: ProfileVersion[];
  submitError?: string | null;
  onClose: () => void;
  onCreateAndUpload: (
    name: string,
    layoutA: LayoutDocument | null,
    layoutB: LayoutDocument | null,
    profileVersionId: string
  ) => void;
}

type ReviewMode = "single" | "compare";

const VALID_SOURCE_UNITS = new Set(["mm", "cm", "m", "ft", "in", "UNKNOWN"]);
const VALID_UNIT_STATUSES = new Set(["DECLARED", "CONFIRMED_IN_PREFLIGHT", "UNRESOLVED"]);
const VALID_ELEMENT_TYPES = new Set([
  "wall",
  "room",
  "corridor",
  "door",
  "furniture",
  "equipment",
  "exit",
  "exit_route",
]);
const VALID_GEOMETRY_KINDS = new Set(["point", "linestring", "polygon"]);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function hasValidTransform(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const transform = value as Record<string, unknown>;
  return (
    isFiniteNumber(transform.scale_factor_to_m) &&
    Array.isArray(transform.origin_offset_m) &&
    transform.origin_offset_m.length === 2 &&
    transform.origin_offset_m.every(isFiniteNumber) &&
    isFiniteNumber(transform.rotation_deg) &&
    typeof transform.is_mirrored === "boolean"
  );
}

function isPoint2D(value: unknown): value is [number, number] {
  return (
    Array.isArray(value) &&
    value.length === 2 &&
    isFiniteNumber(value[0]) &&
    isFiniteNumber(value[1])
  );
}

function validateGeometrySpec(geometry: unknown, elementId: string): string | null {
  if (!geometry || typeof geometry !== "object" || Array.isArray(geometry)) {
    return `Element "${elementId}" is missing a valid geometry object.`;
  }
  const geom = geometry as Record<string, unknown>;
  const extraKeys = Object.keys(geom).filter((key) => key !== "kind" && key !== "coordinates");
  if (extraKeys.length > 0) {
    return `Element "${elementId}" geometry contains unsupported extra field(s): ${extraKeys.join(", ")}.`;
  }
  if (typeof geom.kind !== "string" || !VALID_GEOMETRY_KINDS.has(geom.kind)) {
    return `Element "${elementId}" has unsupported geometry kind (expected point, linestring, or polygon).`;
  }
  const coords = geom.coordinates;
  if (geom.kind === "point") {
    if (!isPoint2D(coords)) {
      return `Element "${elementId}" point geometry must use finite numeric [x, y] coordinates.`;
    }
    return null;
  }
  if (geom.kind === "linestring") {
    if (!Array.isArray(coords) || coords.length < 2 || !coords.every(isPoint2D)) {
      return `Element "${elementId}" linestring geometry must contain at least two finite numeric [x, y] points.`;
    }
    return null;
  }
  if (!Array.isArray(coords) || coords.length === 0) {
    return `Element "${elementId}" polygon geometry must contain at least one coordinate ring.`;
  }
  for (const ring of coords) {
    if (!Array.isArray(ring) || ring.length < 4 || !ring.every(isPoint2D)) {
      return `Element "${elementId}" polygon rings must contain at least four finite numeric [x, y] points.`;
    }
    const first = ring[0];
    const last = ring[ring.length - 1];
    if (first[0] !== last[0] || first[1] !== last[1]) {
      return `Element "${elementId}" polygon rings must be closed (first point must equal last point).`;
    }
  }
  return null;
}

function validateElements(value: unknown): { missing: boolean; detail: string | null } {
  if (!Array.isArray(value)) {
    return { missing: true, detail: null };
  }
  const seenIds = new Set<string>();
  for (let i = 0; i < value.length; i += 1) {
    const item = value[i];
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { missing: true, detail: null };
    }
    const el = item as Record<string, unknown>;
    if (typeof el.id !== "string" || !el.id.trim()) {
      return { missing: true, detail: null };
    }
    const trimmedId = el.id.trim();
    if (seenIds.has(trimmedId)) {
      return { missing: false, detail: `Duplicate element ID "${trimmedId}" in LayoutDocument elements.` };
    }
    seenIds.add(trimmedId);
    if (typeof el.type !== "string" || !VALID_ELEMENT_TYPES.has(el.type)) {
      return {
        missing: false,
        detail: `Element "${trimmedId}" has unsupported type "${String(el.type)}". Supported types: wall, room, corridor, door, furniture, equipment, exit, exit_route.`,
      };
    }
    const geomError = validateGeometrySpec(el.geometry, trimmedId);
    if (geomError) {
      return { missing: false, detail: geomError };
    }
  }
  return { missing: false, detail: null };
}

function validateLayoutJson(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return "The file must contain a SafeRev LayoutDocument JSON object.";
  }
  const doc = parsed as Record<string, unknown>;
  if (typeof doc.units === "string" && doc.units.trim() && doc.units !== "m") {
    return `Unsupported normalized units "${doc.units}": SafeRev LayoutDocument JSON requires normalized metric units ("m").`;
  }
  const missing: string[] = [];
  if (typeof doc.layout_version_id !== "string" || !doc.layout_version_id.trim()) {
    missing.push("layout_version_id");
  }
  if (doc.units !== "m") {
    missing.push("units");
  }
  if (
    !Array.isArray(doc.bounds) ||
    doc.bounds.length !== 4 ||
    doc.bounds.some((value) => !isFiniteNumber(value)) ||
    doc.bounds[0] >= doc.bounds[2] ||
    doc.bounds[1] >= doc.bounds[3]
  ) {
    missing.push("bounds");
  }
  if (typeof doc.source_units !== "string" || !VALID_SOURCE_UNITS.has(doc.source_units)) {
    missing.push("source_units");
  }
  if (
    typeof doc.unit_resolution_status !== "string" ||
    !VALID_UNIT_STATUSES.has(doc.unit_resolution_status)
  ) {
    missing.push("unit_resolution_status");
  }
  if (!hasValidTransform(doc.transform)) {
    missing.push("transform");
  }
  const elementsCheck = validateElements(doc.elements);
  if (elementsCheck.missing) {
    missing.push("elements");
  }
  if (missing.length > 0) {
    return `Incomplete SafeRev LayoutDocument JSON: missing or invalid ${missing.join(", ")}. Arbitrary JSON schemas and DXF files are not supported.`;
  }
  if (elementsCheck.detail) {
    return elementsCheck.detail;
  }
  return null;
}

export function ProjectSetupModal({
  open,
  loading,
  profiles = [],
  submitError,
  onClose,
  onCreateAndUpload,
}: ProjectSetupModalProps) {
  const [mode, setMode] = useState<ReviewMode>("single");
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [name, setName] = useState("Floor plan review");
  const [singleLayout, setSingleLayout] = useState<LayoutDocument | null>(null);
  const [layoutA, setLayoutA] = useState<LayoutDocument | null>(null);
  const [layoutB, setLayoutB] = useState<LayoutDocument | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  if (!open) return null;

  async function handleFile(
    event: React.ChangeEvent<HTMLInputElement>,
    setter: (doc: LayoutDocument | null) => void
  ) {
    const file = event.target.files?.[0];
    if (!file) return;
    setParseError(null);
    let parsed: unknown;
    try {
      const text = await file.text();
      parsed = JSON.parse(text);
    } catch {
      setter(null);
      event.target.value = "";
      setParseError(`We couldn’t read ${file.name} as JSON. Choose a valid floor plan JSON file.`);
      return;
    }

    const validationError = validateLayoutJson(parsed);
    if (validationError) {
      setter(null);
      event.target.value = "";
      setParseError(`${file.name}: ${validationError}`);
      return;
    }
    setter(parsed as LayoutDocument);
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setParseError(null);

    if (!selectedProfileId) {
      setParseError("Select an assessment profile before creating the review.");
      return;
    }

    if (mode === "single") {
      if (!singleLayout) {
        setParseError("Choose a floor plan JSON file to review.");
        return;
      }
      onCreateAndUpload(
        name.trim() || "Floor plan review",
        null,
        { ...singleLayout, version_label: "B" },
        selectedProfileId
      );
      return;
    }

    if (!layoutA || !layoutB) {
      setParseError("Choose both earlier and current floor plan JSON files to compare.");
      return;
    }

    onCreateAndUpload(
      name.trim() || "Floor plan review",
      { ...layoutA, version_label: "A" },
      { ...layoutB, version_label: "B" },
      selectedProfileId
    );
  }

  const selectedProfile = profiles.find((p) => p.profile_version_id === selectedProfileId) ?? null;
  const displayedError = parseError || submitError || null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create a plan review"
      className="rg-modal-backdrop"
    >
      <form onSubmit={handleSubmit} className="rg-modal">
        <div className="rg-modal-header">
          <div>
            <p className="eyebrow">NEW REVIEW</p>
            <h2>Create a plan review</h2>
            <p className="rg-muted-note">
              {mode === "single"
                ? "Upload one SafeRev LayoutDocument JSON file for the five scoped checks (R01, R02, R03, R04, R07). Branching T/Y corridors must be split into non-overlapping mapped corridor segments or supplied with a complete spine; otherwise R04 may be INDETERMINATE. Arbitrary JSON schemas, DXF files, and deferred rules (R05, R06, R08, R09, R10) are not supported."
                : "Upload two SafeRev LayoutDocument JSON files to compare an earlier and current layout. Branching T/Y corridors must be split into non-overlapping mapped corridor segments or supplied with a complete spine; otherwise R04 may be INDETERMINATE. Arbitrary JSON schemas, DXF files, and deferred rules (R05, R06, R08, R09, R10) are not supported."}
            </p>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={onClose}
            aria-label="Close modal"
          >
            Close
          </button>
        </div>

        <div className="rg-modal-body">
          {displayedError && (
            <div role="alert" className="rg-alert rg-alert-error">
              {displayedError}
            </div>
          )}

          <div className="rg-mode-toggle" role="group" aria-label="Review mode">
            <button
              type="button"
              className={mode === "single" ? "primary-button" : "secondary-button"}
              aria-pressed={mode === "single"}
              onClick={() => {
                setMode("single");
                setParseError(null);
              }}
            >
              Single plan check
            </button>
            <button
              type="button"
              className={mode === "compare" ? "primary-button" : "secondary-button"}
              aria-pressed={mode === "compare"}
              onClick={() => {
                setMode("compare");
                setParseError(null);
              }}
            >
              Compare two plans (A / B)
            </button>
          </div>

          <label className="dxf-field">
            <span>Review name</span>
            <input
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>

          <label className="dxf-field">
            <span>Assessment profile</span>
            <select
              aria-label="Assessment profile"
              value={selectedProfileId}
              onChange={(e) => {
                setSelectedProfileId(e.target.value);
                setParseError(null);
              }}
            >
              <option value="">Select an assessment profile…</option>
              {profiles.map((profile) => (
                <option key={profile.profile_version_id} value={profile.profile_version_id}>
                  {profile.name} ({profile.profile_version_id})
                </option>
              ))}
            </select>
          </label>

          {selectedProfile && (
            <div className="rg-subcard" aria-label="Active profile thresholds">
              <div className="rg-row-between">
                <strong>{selectedProfile.name}</strong>
                <span className="rg-mono-meta">{selectedProfile.verification_status}</span>
              </div>
              <p className="rg-mono-meta">
                Enabled rules: {selectedProfile.enabled_rule_ids.join(", ")} · Deferred in this demo: R05, R06, R08, R09, R10
              </p>
              <dl className="rg-kv-list">
                <div>
                  <dt>Plan extent range (R01)</dt>
                  <dd>{selectedProfile.rule_config.min_plan_extent_m}–{selectedProfile.rule_config.max_plan_extent_m} m</dd>
                </div>
                <div>
                  <dt>Minimum clear corridor width (R04)</dt>
                  <dd>
                    {selectedProfile.rule_config.min_corridor_clearance_m} m (critical ratio {selectedProfile.rule_config.critical_width_ratio})
                  </dd>
                </div>
                <div>
                  <dt>Exit route clearance buffer (R07)</dt>
                  <dd>{selectedProfile.rule_config.exit_route_buffer_m} m</dd>
                </div>
              </dl>
              <p className="rg-muted-note">Read-only profile thresholds; these illustrative values do not certify code compliance.</p>
            </div>
          )}

          {mode === "single" ? (
            <div className="rg-upload-grid">
              <label className="dxf-file-button">
                <span>
                  {singleLayout
                    ? `Current plan ready (${singleLayout.layout_version_id})`
                    : "Choose LayoutDocument (.json)"}
                </span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFile(e, setSingleLayout)}
                />
              </label>
            </div>
          ) : (
            <div className="rg-upload-grid">
              <label className="dxf-file-button">
                <span>{layoutA ? "Earlier plan ready" : "Choose earlier LayoutDocument (.json)"}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFile(e, setLayoutA)}
                />
              </label>
              <label className="dxf-file-button">
                <span>{layoutB ? "Current plan ready" : "Choose current LayoutDocument (.json)"}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFile(e, setLayoutB)}
                />
              </label>
            </div>
          )}
        </div>

        <div className="rg-modal-footer">
          <button type="button" className="secondary-button" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" className="primary-button" disabled={loading}>
            {loading ? "Creating review…" : "Create review"}
          </button>
        </div>
      </form>
    </div>
  );
}
