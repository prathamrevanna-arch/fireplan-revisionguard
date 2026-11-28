import { useState } from "react";

import c03VersionA from "@fixtures/c03_vA.json";
import c03VersionB from "@fixtures/c03_vB.json";
import type { DiffEntry, GeometrySpec, LayoutDocument, LayoutElement, RevisionDiff, RuleFinding } from "@shared/schema";
import { DiffList } from "./components/DiffList";
import { DxfImportPanel } from "./components/DxfImportPanel";
import { FloorPlanViewer } from "./components/FloorPlanViewer";

interface ProjectCreated {
  project_id: string;
}

interface CheckResponse {
  status: "COMPLETE" | "INDETERMINATE";
  layout_version_id: string;
  findings: RuleFinding[];
  warnings: string[];
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`/api/v1${path}`, {
    method: body === undefined ? "GET" : "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!response.ok) {
    const message = await response.json().catch(() => null) as { detail?: string } | null;
    throw new Error(message?.detail ?? `The backend returned HTTP ${response.status}.`);
  }
  return response.json() as Promise<T>;
}

function preparedFixture(source: unknown, label: "A" | "B", versionId: string): LayoutDocument {
  const fixture = source as LayoutDocument;
  return {
    ...fixture,
    layout_version_id: versionId,
    version_label: label,
    elements: fixture.elements.map((element) => ({
      ...element,
      properties: element.properties ?? {},
      source_ref: element.source_ref ?? { format: "json", confidence: 1 },
    })),
  };
}

function translateGeometry(geometry: GeometrySpec, dx: number, dy: number): GeometrySpec {
  if (geometry.kind === "point") {
    return { kind: "point", coordinates: [geometry.coordinates[0] + dx, geometry.coordinates[1] + dy] };
  }
  if (geometry.kind === "linestring") {
    return { kind: "linestring", coordinates: geometry.coordinates.map(([x, y]) => [x + dx, y + dy]) };
  }
  return {
    kind: "polygon",
    coordinates: geometry.coordinates.map((ring) => ring.map(([x, y]) => [x + dx, y + dy])),
  };
}

function sampleProposal(layout: LayoutDocument): LayoutElement[] {
  const cabinet = layout.elements.find((element) => element.id === "FURN-012");
  if (!cabinet) return [];
  return [{
    ...cabinet,
    geometry: translateGeometry(cabinet.geometry, 3.4, 0),
  }];
}

export default function App() {
  const [layoutA, setLayoutA] = useState<LayoutDocument | null>(null);
  const [layoutB, setLayoutB] = useState<LayoutDocument | null>(null);
  const [revisionDiff, setRevisionDiff] = useState<RevisionDiff | null>(null);
  const [findings, setFindings] = useState<RuleFinding[]>([]);
  const [selectedChange, setSelectedChange] = useState<DiffEntry | null>(null);
  const [showSampleProposal, setShowSampleProposal] = useState(false);
  const [importedDxfProjectId, setImportedDxfProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  async function loadC03() {
    setBusy(true);
    setError("");
    setMessage("Sending the C03 plans to the local backend…");
    try {
      const runId = crypto.randomUUID();
      const nextA = preparedFixture(c03VersionA, "A", `viewer-${runId}-A`);
      const nextB = preparedFixture(c03VersionB, "B", `viewer-${runId}-B`);
      const project = await api<ProjectCreated>("/projects", { name: `C03 viewer check ${runId.slice(0, 8)}` });
      await api(`/projects/${project.project_id}/layouts`, { layout: nextA });
      await api(`/projects/${project.project_id}/layouts`, { layout: nextB });
      const [diffResponse, checkResponse] = await Promise.all([
        api<RevisionDiff>(`/projects/${project.project_id}/compare`, {
          layout_a_version_id: nextA.layout_version_id,
          layout_b_version_id: nextB.layout_version_id,
        }),
        api<CheckResponse>(`/projects/${project.project_id}/check`, {
          layout_version_id: nextB.layout_version_id,
        }),
      ]);
      setLayoutA(nextA);
      setLayoutB(nextB);
      setRevisionDiff(diffResponse);
      setFindings(checkResponse.findings);
      setSelectedChange(null);
      setShowSampleProposal(false);
      setImportedDxfProjectId("");
      setMessage(`C03 loaded. The backend saved both plans and returned ${diffResponse.changes.length} change(s) and ${checkResponse.findings.length} rule finding(s).`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The C03 check could not be completed.");
      setMessage("Start the backend, then try loading C03 again.");
    } finally {
      setBusy(false);
    }
  }

  async function showImportedDxf(projectId: string, layout: LayoutDocument, nextFindings: RuleFinding[], warnings: string[]) {
    setError("");
    const sameProject = importedDxfProjectId === projectId;
    const nextA = sameProject ? (layout.version_label === "A" ? layout : layoutA ?? layout) : layout;
    const nextB = sameProject ? (layout.version_label === "B" ? layout : layoutB ?? layout) : layout;
    let nextDiff: RevisionDiff = {
      layout_a_version_id: layout.layout_version_id,
      layout_b_version_id: layout.layout_version_id,
      changes: [],
    };
    let visibleFindings = nextFindings;
    try {
      if (nextA.version_label === "A" && nextB.version_label === "B") {
        nextDiff = await api<RevisionDiff>(`/projects/${projectId}/compare`, {
          layout_a_version_id: nextA.layout_version_id,
          layout_b_version_id: nextB.layout_version_id,
        });
        if (layout.version_label !== "B") {
          const checked = await api<CheckResponse>(`/projects/${projectId}/check`, {
            layout_version_id: nextB.layout_version_id,
          });
          visibleFindings = checked.findings;
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The imported DXF versions could not be compared.");
    }
    setImportedDxfProjectId(projectId);
    setLayoutA(nextA);
    setLayoutB(nextB);
    setRevisionDiff(nextDiff);
    setFindings(visibleFindings);
    setSelectedChange(null);
    setShowSampleProposal(false);
    setMessage(`Imported Version ${layout.version_label} as a saved plan. ${visibleFindings.length} real rule finding(s) returned.${warnings.length ? ` Review ${warnings.length} warning(s) in the import panel.` : ""}`);
  }

  const proposedOverlay = layoutB && showSampleProposal ? sampleProposal(layoutB) : [];

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">FirePlan RevisionGuard · Developer A preview</p>
          <h1>Compare floor plan revisions</h1>
          <p className="intro">Load the agreed C03 example or inspect your own DXF drawing to see the plan and real safety findings.</p>
        </div>
        <button className="primary-button" type="button" onClick={loadC03} disabled={busy}>
          {busy ? "Checking C03…" : "Load and check C03"}
        </button>
      </header>

      <section className={`status-message${error ? " status-error" : ""}`} aria-live="polite">
        <span className="status-dot" />
        <div><strong>{error ? "Could not load C03" : layoutB?.layout_version_id.startsWith("dxf-") ? "DXF plan imported" : "C03 demo"}</strong><p>{error || message || "Plans are checked by the local API; results are not invented in the browser."}</p></div>
      </section>

      <DxfImportPanel onImported={showImportedDxf} />

      {layoutA && layoutB && revisionDiff ? (
        <>
          <div className="preview-grid">
            <div className="viewer-column">
              <FloorPlanViewer
                layoutA={layoutA}
                layoutB={layoutB}
                diff={revisionDiff}
                findings={findings}
                proposedOverlay={proposedOverlay}
                selectedChange={selectedChange}
                onSelectChange={setSelectedChange}
              />
              <label className="proposal-demo-toggle">
                <input type="checkbox" checked={showSampleProposal} onChange={(event) => setShowSampleProposal(event.target.checked)} />
                Show an illustrative proposed position for the cabinet
              </label>
              <p className="proposal-warning">Illustration only; it is not an Agnes proposal or a verified change. B can later pass a real working-copy overlay using the same layout element format.</p>
            </div>
            <DiffList diff={revisionDiff} selectedChange={selectedChange} onSelectChange={setSelectedChange} />
          </div>
          <section className="findings-panel" aria-labelledby="findings-heading">
            <div className="findings-heading-row"><div><p className="eyebrow">Version {layoutB.version_label}</p><h2 id="findings-heading">Rule findings</h2></div><span className="finding-count">{findings.filter((finding) => finding.status === "FAIL").length} failed</span></div>
            <ul className="finding-list">
              {findings.map((finding) => (
                <li key={finding.finding_key} className={`finding-item finding-${finding.status.toLowerCase()}`}>
                  <span className="finding-status">{finding.status}</span>
                  <div><strong>{finding.rule_id}</strong><span>{finding.explanation}</span><small>{finding.finding_key}</small></div>
                </li>
              ))}
            </ul>
          </section>
        </>
      ) : (
        <section className="empty-preview">
          <div className="empty-icon" aria-hidden="true">⌖</div>
          <h2>Ready to inspect the C03 pair</h2>
          <p>Start the backend, then load the two fixture plans. The viewer will use the API’s actual saved diff and rule findings.</p>
          <code>uvicorn backend.app.main:app --reload</code>
        </section>
      )}
      <footer className="app-footer">Meter-based 2D plans · Geometry checks are demo parameters, not a certified code-compliance decision.</footer>
    </main>
  );
}
