import { useState } from "react";

import type { LayoutDocument, ProfileVersion, RuleFinding } from "@shared/schema";
import { elementTypeLabel, readableError } from "../utils/presentation";

type ElementType = LayoutDocument["elements"][number]["type"];

interface DxfLayer {
  name: string;
  entity_counts: Record<string, number>;
  supported_entity_count: number;
  requires_mapping: boolean;
}

interface DxfInspection {
  filename: string;
  size_bytes: number;
  source_unit_name: string;
  meters_per_unit: number | null;
  layers: DxfLayer[];
  warnings: string[];
  temp_file_id: string;
  expires_at: string;
}

interface DxfImportResponse {
  layout_version_id: string;
  layout: LayoutDocument;
  warnings: string[];
}

interface CheckResponse {
  findings: RuleFinding[];
  warnings: string[];
}

interface ProjectResponse {
  project_id: string;
}

interface Props {
  profiles?: ProfileVersion[];
  onImported: (
    projectId: string,
    layout: LayoutDocument,
    findings: RuleFinding[],
    warnings: string[],
    profileVersionId: string
  ) => void;
}

const ELEMENT_TYPES: ElementType[] = [
  "wall", "room", "corridor", "door", "furniture", "equipment", "exit", "exit_route",
];

const DXF_OBJECT_LABELS: Record<string, string> = {
  LINE: "Line", LWPOLYLINE: "Polyline", POLYLINE: "Polyline", ARC: "Arc",
  CIRCLE: "Circle", INSERT: "Grouped object", SPLINE: "Curved line",
  TEXT: "Text", MTEXT: "Text", HATCH: "Filled shape",
};

function readableWarning(warning: string): string {
  if (warning.includes("units are unitless or unrecognized")) return "The drawing does not say what units it uses. Enter the scale in metres per drawing unit before importing.";
  if (warning.includes("properties.spine")) return "Some corridor shapes need a marked centre path before their clear width can be checked.";
  if (warning.includes("Map layer")) return "Choose what each layer represents before importing.";
  if (warning.includes("recovered the drawing")) return "The drawing needed repair while opening. Review the imported shapes before using this plan.";
  if (warning.includes("structural errors")) return "Some parts of the drawing may not have been read.";
  if (warning.includes("Nested INSERT depth")) return warning.replace(/Nested INSERT depth exceeded \d+ on layer '([^']+)'.*$/, "A deeply nested group in layer ‘$1’ was skipped.");
  if (warning.includes("could not expand") || warning.includes("could not be fully expanded")) return "Some grouped drawing objects could not be opened and may be missing from the plan.";
  if (warning.includes("contains content")) return "Some grouped drawing objects could not be read and may be missing from the plan.";
  if (warning.includes("Skipped unsupported")) return warning.replace(/Skipped unsupported .*? entity .*? on layer '([^']+)'.?/, "Some unsupported drawing objects in layer ‘$1’ were skipped.");
  if (warning.includes("unmapped layer")) return warning.replace(/Skipped supported .*? on unmapped layer '([^']+)'.?/, "Objects in layer ‘$1’ were skipped because that layer was not assigned a use.");
  if (warning.includes("non-planar")) return "Some objects were skipped because they are not flat on the floor plan.";
  if (warning.includes("Projected")) return "Some objects were above or below the drawing plane and have been placed onto the 2D plan.";
  if (warning.includes("Used the supplied unit_scale")) return "The scale you entered was used to interpret the drawing size.";
  if (warning.includes("non-rectangular corridors")) return "A curved or angled corridor needs its centre path marked before its clear width can be checked.";
  if (warning.includes("Skipped")) return "Some drawing objects could not be imported. Review the source drawing before relying on this plan.";
  return "Please review this drawing note before using the imported plan.";
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null;
    throw new Error(readableError(body?.detail ?? `The drawing could not be processed (${response.status}).`));
  }
  return response.json() as Promise<T>;
}

async function postJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return readResponse<T>(response);
}

// Deferred post-demo: excluded from active demo entry points in App.tsx.
export function DxfImportPanel({ profiles = [], onImported }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<DxfInspection | null>(null);
  const [projectId, setProjectId] = useState("");
  const [selectedProfileId, setSelectedProfileId] = useState("");
  const [layerMap, setLayerMap] = useState<Record<string, ElementType | "">>({});
  const [versionLabel, setVersionLabel] = useState<"A" | "B">("B");
  const [unitScale, setUnitScale] = useState("");
  const [imported, setImported] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [importWarnings, setImportWarnings] = useState<string[]>([]);

  async function inspectFile() {
    if (!file) {
      setError("Choose a .dxf drawing first.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("Reading the drawing…");
    setInspection(null);
    setImported(false);
    try {
      let activeProjectId = projectId;
      if (!activeProjectId) {
        const project = await postJson<ProjectResponse>("/projects", { name: `DXF import: ${file.name}` });
        activeProjectId = project.project_id;
        setProjectId(activeProjectId);
      }
      const form = new FormData();
      form.append("file", file);
      const response = await fetch(`/api/v1/projects/${activeProjectId}/layouts/dxf/inspect`, {
        method: "POST",
        body: form,
      });
      const result = await readResponse<DxfInspection>(response);
      setInspection(result);
      setLayerMap(Object.fromEntries(result.layers.map((layer) => [layer.name, ""])));
      setUnitScale(result.meters_per_unit === null ? "" : String(result.meters_per_unit));
      setMessage(`Found ${result.layers.length} drawing layer${result.layers.length === 1 ? "" : "s"}. Choose what each layer represents, then import the plan.`);
    } catch (caught) {
      setError(readableError(caught instanceof Error ? caught.message : "The drawing could not be read."));
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  async function importFile() {
    if (!inspection || !projectId) return;
    const mappedLayers = Object.fromEntries(
      Object.entries(layerMap).filter((entry): entry is [string, ElementType] => entry[1] !== ""),
    );
    if (Object.keys(mappedLayers).length === 0) {
      setError("Choose at least one drawing layer to include.");
      return;
    }
    if (!selectedProfileId) {
      setError("Select an assessment profile before importing and checking the plan.");
      return;
    }
    const scale = unitScale.trim() === "" ? undefined : Number(unitScale);
    if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0)) {
      setError("Enter a scale greater than zero, in metres per drawing unit.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("Saving the plan and checking its safety…");
    try {
      const imported = await postJson<DxfImportResponse>(
        `/projects/${projectId}/layouts/dxf/import`,
        {
          temp_file_id: inspection.temp_file_id,
          version_label: versionLabel,
          ...(scale === undefined ? {} : { unit_scale: scale }),
          layer_map: mappedLayers,
        },
      );
      const checked = await postJson<CheckResponse>(`/projects/${projectId}/check`, {
        layout_version_id: imported.layout_version_id,
        profile_version_id: selectedProfileId,
      });
      const warnings = [...new Set([...inspection.warnings, ...imported.warnings, ...checked.warnings])];
      onImported(projectId, imported.layout, checked.findings, warnings, selectedProfileId);
      setImportWarnings(warnings);
      setImported(true);
      setMessage(`The ${versionLabel === "A" ? "earlier" : "current"} plan is ready. Its safety checks are shown below.`);
    } catch (caught) {
      setError(readableError(caught instanceof Error ? caught.message : "The drawing could not be imported."));
      setMessage("");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dxf-panel" aria-labelledby="dxf-heading">
      <div className="dxf-heading">
        <div>
          <p className="eyebrow">Use your own drawing</p>
          <h2 id="dxf-heading">Inspect and import a DXF</h2>
          <p>CAD layers group objects in a drawing. Choose what each layer represents so the plan can be checked.</p>
        </div>
        <label className="dxf-file-button">
          Choose a .dxf file
          <input
            type="file"
            accept=".dxf,application/dxf"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setInspection(null);
              setImported(false);
              setError("");
              setImportWarnings([]);
            }}
          />
        </label>
      </div>
      {file && <p className="dxf-selected-file">Drawing selected: <strong>{file.name}</strong> ({(file.size / 1024).toFixed(1)} KB)</p>}
      <button className="secondary-button" type="button" onClick={inspectFile} disabled={busy || !file}>
        {busy && !inspection ? "Reading drawing…" : "Read drawing layers"}
      </button>
      {message && <p className="dxf-message" role="status">{message}</p>}
      {error && <p className="dxf-error" role="alert">{error}</p>}

      {inspection && (
        <div className="dxf-inspection">
          <p><strong>Drawing units:</strong> {inspection.source_unit_name}{inspection.meters_per_unit === null ? " (not set; enter its scale below)" : ` · 1 unit equals ${inspection.meters_per_unit} m`}</p>
          <label className="dxf-field">
            Metres per drawing unit
            <input
              type="number"
              min="0.000001"
              step="any"
              value={unitScale}
              onChange={(event) => setUnitScale(event.target.value)}
              placeholder="Needed when units are not set"
            />
          </label>
          <label className="dxf-field dxf-version-field">
            This drawing is the
            <select value={versionLabel} onChange={(event) => setVersionLabel(event.target.value as "A" | "B")}>
              <option value="A">Earlier plan</option>
              <option value="B">Current plan</option>
            </select>
          </label>
          <label className="dxf-field">
            Assessment profile
            <select
              aria-label="Assessment profile"
              value={selectedProfileId}
              onChange={(event) => {
                setSelectedProfileId(event.target.value);
                setError("");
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
          <div className="dxf-table-wrap">
            <table className="dxf-table">
              <thead><tr><th>Drawing layer</th><th>Objects found</th><th>Use this layer for</th></tr></thead>
              <tbody>
                {inspection.layers.map((layer) => (
                  <tr key={layer.name}>
                    <th scope="row">{layer.name}</th>
                    <td>{Object.entries(layer.entity_counts).map(([type, count]) => `${DXF_OBJECT_LABELS[type] ?? "Other object"}: ${count}`).join(", ") || "No objects found"}</td>
                    <td>
                      <select
                        aria-label={`Map layer ${layer.name}`}
                        value={layerMap[layer.name] ?? ""}
                        onChange={(event) => setLayerMap((current) => ({ ...current, [layer.name]: event.target.value as ElementType | "" }))}
                      >
                        <option value="">Skip this layer</option>
                        {ELEMENT_TYPES.map((type) => <option key={type} value={type}>{elementTypeLabel(type)}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="primary-button dxf-import-button" type="button" onClick={importFile} disabled={busy || imported}>
            {busy ? "Saving and checking…" : imported ? "Plan imported" : "Import and run checks"}
          </button>
          {!imported && inspection.warnings.length > 0 && <ul className="dxf-warnings">{inspection.warnings.map((warning) => <li key={warning}>{readableWarning(warning)}</li>)}</ul>}
          {importWarnings.length > 0 && <ul className="dxf-warnings" aria-label="Drawing notes">{importWarnings.map((warning) => <li key={warning}>{readableWarning(warning)}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}
