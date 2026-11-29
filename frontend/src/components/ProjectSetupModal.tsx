import { useState } from "react";
import type { LayoutDocument, RuleConfig } from "@shared/schema";

export interface ProjectSetupModalProps {
  open: boolean;
  loading: boolean;
  onClose: () => void;
  onCreateAndUpload: (
    name: string,
    ruleConfig: RuleConfig,
    layoutA: LayoutDocument | null,
    layoutB: LayoutDocument | null
  ) => void;
}

export function ProjectSetupModal({
  open,
  loading,
  onClose,
  onCreateAndUpload,
}: ProjectSetupModalProps) {
  const [name, setName] = useState("Floor plan review");
  const [minCorridor, setMinCorridor] = useState("1.2");
  const [minDoor, setMinDoor] = useState("0.85");
  const [exitBuffer, setExitBuffer] = useState("0.0");
  const [layoutA, setLayoutA] = useState<LayoutDocument | null>(null);
  const [layoutB, setLayoutB] = useState<LayoutDocument | null>(null);
  const [parseError, setParseError] = useState<string | null>(null);

  if (!open) return null;

  async function handleFile(
    file: File | undefined,
    setter: (doc: LayoutDocument | null) => void
  ) {
    if (!file) return;
    setParseError(null);
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as LayoutDocument;
      if (!parsed.layout_version_id || !Array.isArray(parsed.elements)) {
        throw new Error("This file is missing required floor plan information.");
      }
      setter(parsed);
    } catch {
      setParseError(`We couldn’t read ${file.name}. Choose a valid floor plan JSON file.`);
    }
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
    onCreateAndUpload(
      name.trim() || "Floor plan review",
      {
        min_corridor_clearance_m: mc,
        min_door_width_m: md,
        exit_route_buffer_m: eb,
      },
      layoutA,
      layoutB
    );
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Create a plan review"
      className="rg-modal-backdrop"
    >
      <form onSubmit={handleSubmit} className="rg-modal">
        <div className="rg-modal-header">
          <div><p className="eyebrow">NEW REVIEW</p><h2>Create a plan review</h2><p className="rg-muted-note">Add two saved plan files to compare an earlier layout with the current one.</p></div>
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
          {parseError && (
            <div role="alert" className="rg-alert rg-alert-error">
              {parseError}
            </div>
          )}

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

          <div className="rg-upload-grid">
            <label className="dxf-file-button">
              <span>{layoutA ? "Earlier plan ready" : "Choose earlier plan (.json)"}</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => handleFile(e.target.files?.[0], setLayoutA)}
              />
            </label>
            <label className="dxf-file-button">
              <span>{layoutB ? "Current plan ready" : "Choose current plan (.json)"}</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={(e) => handleFile(e.target.files?.[0], setLayoutB)}
              />
            </label>
          </div>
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
