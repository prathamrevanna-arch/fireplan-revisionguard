import { useState } from "react";
import type { LayoutDocument, RuleConfig } from "@shared/schema";

export interface ProjectSetupModalProps {
  open: boolean;
  loading: boolean;
  submitError?: string | null;
  onClose: () => void;
  onCreateAndUpload: (
    name: string,
    ruleConfig: RuleConfig,
    layoutA: LayoutDocument | null,
    layoutB: LayoutDocument | null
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
  submitError,
  onClose,
  onCreateAndUpload,
}: ProjectSetupModalProps) {
  const [mode, setMode] = useState<ReviewMode>("single");
  const [name, setName] = useState("Floor plan review");
  const [minCorridor, setMinCorridor] = useState("1.2");
  const [minDoor, setMinDoor] = useState("0.85");
  const [exitBuffer, setExitBuffer] = useState("0.0");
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
    const mc = Number(minCorridor);
    const md = Number(minDoor);
    const eb = Number(exitBuffer);
    if (
      !Number.isFinite(mc) ||
      mc <= 0 ||
      !Number.isFinite(md) ||
      md <= 0 ||
      !Number.isFinite(eb) ||
      eb < 0
    ) {
      setParseError("Enter a valid width for the corridor and door, and a zero or greater exit clearance.");
      return;
    }

    const ruleConfig: RuleConfig = {
      min_corridor_clearance_m: mc,
      min_door_width_m: md,
      exit_route_buffer_m: eb,
    };

    if (mode === "single") {
      if (!singleLayout) {
        setParseError("Choose a floor plan JSON file to review.");
        return;
      }
      onCreateAndUpload(
        name.trim() || "Floor plan review",
        ruleConfig,
        null,
        { ...singleLayout, version_label: "B" }
      );
      return;
    }

    if (!layoutA || !layoutB) {
      setParseError("Choose both earlier and current floor plan JSON files to compare.");
      return;
    }

    onCreateAndUpload(
      name.trim() || "Floor plan review",
      ruleConfig,
      { ...layoutA, version_label: "A" },
      { ...layoutB, version_label: "B" }
    );
  }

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

          <fieldset className="rg-fieldset">
            <legend>
              Demo safety settings <small>These example values do not certify code compliance.</small>
            </legend>
            <div className="rg-threshold-grid">
              <label className="dxf-field">
                <span>Minimum clear corridor width (m)</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  value={minCorridor}
                  onChange={(e) => setMinCorridor(e.target.value)}
                />
              </label>
              <label className="dxf-field">
                <span>Minimum door width (m)</span>
                <input
                  type="number"
                  step="0.05"
                  min="0.1"
                  value={minDoor}
                  onChange={(e) => setMinDoor(e.target.value)}
                />
              </label>
              <label className="dxf-field">
                <span>Clear space around an exit route (m)</span>
                <input
                  type="number"
                  step="0.05"
                  min="0"
                  value={exitBuffer}
                  onChange={(e) => setExitBuffer(e.target.value)}
                />
              </label>
            </div>
          </fieldset>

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
