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

function validateLayoutJson(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return "The file must contain a JSON object.";
  }
  const doc = parsed as Record<string, unknown>;
  const missing: string[] = [];
  if (typeof doc.layout_version_id !== "string" || !doc.layout_version_id.trim()) {
    missing.push("layout_version_id");
  }
  if (typeof doc.units !== "string" || !doc.units.trim()) {
    missing.push("units");
  }
  if (
    !Array.isArray(doc.bounds) ||
    doc.bounds.length !== 4 ||
    doc.bounds.some((value) => typeof value !== "number" || !Number.isFinite(value))
  ) {
    missing.push("bounds");
  }
  if (!Array.isArray(doc.elements)) {
    missing.push("elements");
  }
  if (missing.length > 0) {
    return `Incomplete floor plan document: missing or invalid ${missing.join(", ")}.`;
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
                ? "Upload one JSON floor plan to run safety checks."
                : "Add two saved plan files to compare an earlier layout with the current one."}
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
                    : "Choose floor plan (.json)"}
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
                <span>{layoutA ? "Earlier plan ready" : "Choose earlier plan (.json)"}</span>
                <input
                  type="file"
                  accept=".json,application/json"
                  onChange={(e) => handleFile(e, setLayoutA)}
                />
              </label>
              <label className="dxf-file-button">
                <span>{layoutB ? "Current plan ready" : "Choose current plan (.json)"}</span>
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
