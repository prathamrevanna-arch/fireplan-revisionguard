import { useState } from "react";

import type { LayoutDocument, RuleFinding } from "@shared/schema";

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
  onImported: (projectId: string, layout: LayoutDocument, findings: RuleFinding[], warnings: string[]) => void;
}

const ELEMENT_TYPES: ElementType[] = [
  "wall", "room", "corridor", "door", "furniture", "equipment", "exit", "exit_route",
];

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const body = await response.json().catch(() => null) as { detail?: string } | null;
    throw new Error(body?.detail ?? `The backend returned HTTP ${response.status}.`);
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

export function DxfImportPanel({ onImported }: Props) {
  const [file, setFile] = useState<File | null>(null);
  const [inspection, setInspection] = useState<DxfInspection | null>(null);
  const [projectId, setProjectId] = useState("");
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
      setError("Choose a DXF drawing first.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("Inspecting the drawing and its layers…");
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
      setMessage(`Found ${result.layers.length} layer(s). Choose what each useful layer represents, then import it.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The DXF drawing could not be inspected.");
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
      setError("Map at least one layer before importing.");
      return;
    }
    const scale = unitScale.trim() === "" ? undefined : Number(unitScale);
    if (scale !== undefined && (!Number.isFinite(scale) || scale <= 0)) {
      setError("The unit scale must be a positive number of meters per drawing unit.");
      return;
    }
    setBusy(true);
    setError("");
    setMessage("Converting the mapped drawing into a saved plan and checking it…");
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
      });
      const warnings = [...new Set([...inspection.warnings, ...imported.warnings, ...checked.warnings])];
      onImported(projectId, imported.layout, checked.findings, warnings);
      setImportWarnings(warnings);
      setImported(true);
      setMessage(`Imported Version ${versionLabel}. The saved plan and rule findings are now shown below.`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The DXF drawing could not be imported.");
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
          <p>First inspect its layers. Then tell the app what the layers mean before saving the plan.</p>
        </div>
        <label className="dxf-file-button">
          Choose .dxf file
          <input
            type="file"
            accept=".dxf,application/dxf"
            onChange={(event) => {
              setFile(event.target.files?.[0] ?? null);
              setInspection(null);
              setError("");
              setImportWarnings([]);
            }}
          />
        </label>
      </div>
      {file && <p className="dxf-selected-file">Selected: <strong>{file.name}</strong> ({(file.size / 1024).toFixed(1)} KB)</p>}
      <button className="secondary-button" type="button" onClick={inspectFile} disabled={busy || !file}>
        {busy && !inspection ? "Inspecting…" : "Inspect drawing"}
      </button>
      {message && <p className="dxf-message" role="status">{message}</p>}
      {error && <p className="dxf-error" role="alert">{error}</p>}

      {inspection && (
        <div className="dxf-inspection">
          <p><strong>Units found:</strong> {inspection.source_unit_name}{inspection.meters_per_unit === null ? " (unknown; enter the scale below)" : ` · ${inspection.meters_per_unit} m per drawing unit`}</p>
          <label className="dxf-field">
            Meters per drawing unit
            <input
              type="number"
              min="0.000001"
              step="any"
              value={unitScale}
              onChange={(event) => setUnitScale(event.target.value)}
              placeholder="Required when drawing units are unknown"
            />
          </label>
          <label className="dxf-field dxf-version-field">
            Save as plan version
            <select value={versionLabel} onChange={(event) => setVersionLabel(event.target.value as "A" | "B")}>
              <option value="A">Version A (earlier plan)</option>
              <option value="B">Version B (current plan)</option>
            </select>
          </label>
          <div className="dxf-table-wrap">
            <table className="dxf-table">
              <thead><tr><th>Layer</th><th>Entities</th><th>Use this layer as</th></tr></thead>
              <tbody>
                {inspection.layers.map((layer) => (
                  <tr key={layer.name}>
                    <th scope="row">{layer.name}</th>
                    <td>{Object.entries(layer.entity_counts).map(([type, count]) => `${type}: ${count}`).join(", ") || "empty"}</td>
                    <td>
                      <select
                        aria-label={`Map layer ${layer.name}`}
                        value={layerMap[layer.name] ?? ""}
                        onChange={(event) => setLayerMap((current) => ({ ...current, [layer.name]: event.target.value as ElementType | "" }))}
                      >
                        <option value="">Skip this layer</option>
                        {ELEMENT_TYPES.map((type) => <option key={type} value={type}>{type.replace("_", " ")}</option>)}
                      </select>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button className="primary-button dxf-import-button" type="button" onClick={importFile} disabled={busy || imported}>
            {busy ? "Importing…" : imported ? "Imported · inspect another drawing" : "Import and check plan"}
          </button>
          <p className="dxf-expiry">This inspected upload expires {new Date(inspection.expires_at).toLocaleTimeString()} if you do not import it.</p>
          {!imported && inspection.warnings.length > 0 && <ul className="dxf-warnings">{inspection.warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
          {importWarnings.length > 0 && <ul className="dxf-warnings" aria-label="Import warnings">{importWarnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>}
        </div>
      )}
    </section>
  );
}
