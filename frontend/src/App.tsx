import { useState } from "react";

import c03VersionA from "@fixtures/c03_vA.json";
import c03VersionB from "@fixtures/c03_vB.json";
import type {
  ApprovalDecision,
  ApprovalRecord,
  DiffEntry,
  GeometrySpec,
  LayoutDocument,
  LayoutElement,
  RevisionDiff,
  RuleConfig,
  RuleFinding,
} from "@shared/schema";
import {
  ApiError,
  apiClient,
  type ProjectReportResponse,
  type ProposeResponse,
  type VerifyResponse,
} from "./api/client";
import { AuditReportModal } from "./components/AuditReportModal";
import { DiffList } from "./components/DiffList";
import { DxfImportPanel } from "./components/DxfImportPanel";
import { FloorPlanViewer } from "./components/FloorPlanViewer";
import { ProjectSetupModal } from "./components/ProjectSetupModal";
import { ProposalPanel } from "./components/ProposalPanel";
import {
  VerificationView,
  type VerificationAttempt,
} from "./components/VerificationView";
import { buildProposedOverlay } from "./utils/proposalPreview";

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

function toApiError(caught: unknown): ApiError {
  if (caught instanceof ApiError) return caught;
  return new ApiError(0, caught instanceof Error ? caught.message : "Request failed", true);
}

export default function App() {
  const [projectId, setProjectId] = useState<string | null>(null);
  const [layoutA, setLayoutA] = useState<LayoutDocument | null>(null);
  const [layoutB, setLayoutB] = useState<LayoutDocument | null>(null);
  const [revisionDiff, setRevisionDiff] = useState<RevisionDiff | null>(null);
  const [findings, setFindings] = useState<RuleFinding[]>([]);
  const [selectedChange, setSelectedChange] = useState<DiffEntry | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<RuleFinding | null>(null);
  const [showSampleProposal, setShowSampleProposal] = useState(false);
  const [importedDxfProjectId, setImportedDxfProjectId] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Developer B proposal & verification state
  const [activeProposal, setActiveProposal] = useState<ProposeResponse | null>(null);
  const [activeVerification, setActiveVerification] = useState<VerifyResponse | null>(null);
  const [historyByFinding, setHistoryByFinding] = useState<Record<string, VerificationAttempt[]>>({});
  const [approvalByVerification, setApprovalByVerification] = useState<Record<string, ApprovalRecord>>({});
  const [proposeLoading, setProposeLoading] = useState(false);
  const [verifyLoading, setVerifyLoading] = useState(false);
  const [approveLoading, setApproveLoading] = useState(false);
  const [proposeError, setProposeError] = useState<ApiError | null>(null);
  const [verifyError, setVerifyError] = useState<ApiError | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [report, setReport] = useState<ProjectReportResponse | null>(null);

  function resetVerificationState() {
    setActiveProposal(null);
    setActiveVerification(null);
    setProposeError(null);
    setVerifyError(null);
  }

  function selectDefaultFinding(nextFindings: RuleFinding[]) {
    const firstFail = nextFindings.find((f) => f.status === "FAIL") ?? nextFindings[0] ?? null;
    setSelectedFinding(firstFail);
  }

  async function loadC03() {
    setBusy(true);
    setError("");
    setMessage("Sending the C03 plans to the local backend…");
    resetVerificationState();
    setHistoryByFinding({});
    setApprovalByVerification({});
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
      setProjectId(project.project_id);
      setLayoutA(nextA);
      setLayoutB(nextB);
      setRevisionDiff(diffResponse);
      setFindings(checkResponse.findings);
      selectDefaultFinding(checkResponse.findings);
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

  async function handleCreateCustomProject(
    name: string,
    ruleConfig: RuleConfig,
    uploadedA: LayoutDocument | null,
    uploadedB: LayoutDocument | null
  ) {
    setBusy(true);
    setError("");
    resetVerificationState();
    setHistoryByFinding({});
    setApprovalByVerification({});
    try {
      const created = await apiClient.createProject(name, ruleConfig);
      if (uploadedA) await apiClient.uploadLayout(created.project_id, uploadedA);
      if (uploadedB) await apiClient.uploadLayout(created.project_id, uploadedB);
      let nextDiff: RevisionDiff | null = null;
      let nextFindings: RuleFinding[] = [];
      if (uploadedA && uploadedB) {
        nextDiff = await apiClient.compareProject(
          created.project_id,
          uploadedA.layout_version_id,
          uploadedB.layout_version_id
        );
      }
      if (uploadedB) {
        const checked = await apiClient.checkProject(
          created.project_id,
          uploadedB.layout_version_id
        );
        nextFindings = checked.findings;
      }
      setProjectId(created.project_id);
      setLayoutA(uploadedA);
      setLayoutB(uploadedB);
      setRevisionDiff(nextDiff);
      setFindings(nextFindings);
      selectDefaultFinding(nextFindings);
      setSelectedChange(null);
      setShowSampleProposal(false);
      setSetupOpen(false);
      setMessage(`Project "${name}" created with ${nextFindings.length} rule finding(s).`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not create project.");
    } finally {
      setBusy(false);
    }
  }

  async function showImportedDxf(dxfProjectId: string, layout: LayoutDocument, nextFindings: RuleFinding[], warnings: string[]) {
    setError("");
    resetVerificationState();
    const sameProject = importedDxfProjectId === dxfProjectId;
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
        nextDiff = await api<RevisionDiff>(`/projects/${dxfProjectId}/compare`, {
          layout_a_version_id: nextA.layout_version_id,
          layout_b_version_id: nextB.layout_version_id,
        });
        if (layout.version_label !== "B") {
          const checked = await api<CheckResponse>(`/projects/${dxfProjectId}/check`, {
            layout_version_id: nextB.layout_version_id,
          });
          visibleFindings = checked.findings;
        }
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The imported DXF versions could not be compared.");
    }
    setProjectId(dxfProjectId);
    setImportedDxfProjectId(dxfProjectId);
    setLayoutA(nextA);
    setLayoutB(nextB);
    setRevisionDiff(nextDiff);
    setFindings(visibleFindings);
    selectDefaultFinding(visibleFindings);
    setSelectedChange(null);
    setShowSampleProposal(false);
    setMessage(`Imported Version ${layout.version_label} as a saved plan. ${visibleFindings.length} real rule finding(s) returned.${warnings.length ? ` Review ${warnings.length} warning(s) in the import panel.` : ""}`);
  }

  function handleSelectFinding(finding: RuleFinding) {
    setSelectedFinding(finding);
    resetVerificationState();
    if (revisionDiff) {
      const match = revisionDiff.changes.find(
        (c) =>
          (c.after_element_id && finding.affected_elements.includes(c.after_element_id)) ||
          (c.before_element_id && finding.affected_elements.includes(c.before_element_id))
      );
      if (match) setSelectedChange(match);
    }
  }

  function handleSelectChange(change: DiffEntry | null) {
    setSelectedChange(change);
    if (!change) return;
    const match = findings.find(
      (f) =>
        (change.after_element_id && f.affected_elements.includes(change.after_element_id)) ||
        (change.before_element_id && f.affected_elements.includes(change.before_element_id))
    );
    if (match && match.finding_id !== selectedFinding?.finding_id) {
      setSelectedFinding(match);
      resetVerificationState();
    }
  }

  async function handleRequestProposal() {
    if (!selectedFinding) return;
    setProposeLoading(true);
    setProposeError(null);
    setVerifyError(null);
    try {
      const resp = await apiClient.proposeForFinding(selectedFinding.finding_id);
      setActiveProposal(resp);
      setActiveVerification(null);
    } catch (caught) {
      setProposeError(toApiError(caught));
    } finally {
      setProposeLoading(false);
    }
  }

  async function handleVerifyProposal() {
    if (!activeProposal || !selectedFinding) return;
    setVerifyLoading(true);
    setVerifyError(null);
    try {
      const resp = await apiClient.verifyProposal(activeProposal.proposal_id);
      setActiveVerification(resp);
      const attempt: VerificationAttempt = {
        iteration: resp.iteration,
        actionSummary: `${activeProposal.proposal.action}(${activeProposal.proposal.element_id})`,
        verification: resp.verification,
        verificationId: resp.verification_id,
      };
      setHistoryByFinding((prev) => ({
        ...prev,
        [selectedFinding.finding_id]: [
          ...(prev[selectedFinding.finding_id] ?? []),
          attempt,
        ],
      }));
    } catch (caught) {
      setVerifyError(toApiError(caught));
    } finally {
      setVerifyLoading(false);
    }
  }

  async function handleApproveDecision(decision: ApprovalDecision, note: string) {
    if (!activeVerification) return;
    setApproveLoading(true);
    setVerifyError(null);
    try {
      const record = await apiClient.approveVerification(
        activeVerification.verification_id,
        decision,
        note
      );
      setApprovalByVerification((prev) => ({
        ...prev,
        [activeVerification.verification_id]: record,
      }));
    } catch (caught) {
      setVerifyError(toApiError(caught));
    } finally {
      setApproveLoading(false);
    }
  }

  async function handleOpenReport() {
    if (!projectId) return;
    setBusy(true);
    setError("");
    try {
      const data = await apiClient.getReport(projectId);
      setReport(data);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Could not load audit report.");
    } finally {
      setBusy(false);
    }
  }

  const proposedOverlay = activeProposal && layoutB
    ? buildProposedOverlay(layoutB, activeProposal.proposal, activeVerification?.working_copy ?? null)
    : layoutB && showSampleProposal
      ? sampleProposal(layoutB)
      : [];

  const currentHistory = selectedFinding ? historyByFinding[selectedFinding.finding_id] ?? [] : [];
  const currentApproval = activeVerification
    ? approvalByVerification[activeVerification.verification_id] ?? null
    : null;

  return (
    <main className="app-shell">
      <header className="app-header">
        <div>
          <p className="eyebrow">FirePlan RevisionGuard</p>
          <h1>Compare floor plan revisions</h1>
          <p className="intro">Load the agreed C03 example, upload JSON plans, or inspect your own DXF drawing to run deterministic rules and verified Agnes proposals.</p>
        </div>
        <div className="rg-header-actions">
          <button className="primary-button" type="button" onClick={loadC03} disabled={busy}>
            {busy ? "Checking C03…" : "Load and check C03"}
          </button>
          <button className="secondary-button" type="button" onClick={() => setSetupOpen(true)} disabled={busy}>
            New Project (JSON)
          </button>
          {projectId && (
            <button className="secondary-button" type="button" onClick={handleOpenReport} disabled={busy}>
              Audit Report
            </button>
          )}
        </div>
      </header>

      <section className={`status-message${error ? " status-error" : ""}`} aria-live="polite">
        <span className="status-dot" />
        <div><strong>{error ? "Could not complete request" : layoutB?.layout_version_id.startsWith("dxf-") ? "DXF plan imported" : "C03 demo"}</strong><p>{error || message || "Plans are checked by the local API; results are not invented in the browser."}</p></div>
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
                findings={activeVerification ? activeVerification.after_findings : findings}
                proposedOverlay={proposedOverlay}
                selectedChange={selectedChange}
                onSelectChange={handleSelectChange}
              />
              {!activeProposal && (
                <>
                  <label className="proposal-demo-toggle">
                    <input type="checkbox" checked={showSampleProposal} onChange={(event) => setShowSampleProposal(event.target.checked)} />
                    Show an illustrative proposed position for the cabinet
                  </label>
                  <p className="proposal-warning">Illustration only; it is not an Agnes proposal or a verified change. Request a real Agnes proposal below to overlay and verify.</p>
                </>
              )}
            </div>
            <DiffList diff={revisionDiff} selectedChange={selectedChange} onSelectChange={handleSelectChange} />
          </div>

          <div className="rg-findings-and-verification">
            <section className="findings-panel" aria-labelledby="findings-heading">
              <div className="findings-heading-row">
                <div><p className="eyebrow">Version {layoutB.version_label}</p><h2 id="findings-heading">Rule findings</h2></div>
                <span className="finding-count">{findings.filter((finding) => finding.status === "FAIL").length} failed</span>
              </div>
              <ul className="finding-list">
                {findings.map((finding) => {
                  const isSelected = selectedFinding?.finding_id === finding.finding_id;
                  return (
                    <li
                      key={finding.finding_key}
                      className={`finding-item finding-${finding.status.toLowerCase()}${isSelected ? " finding-item-selected" : ""}`}
                    >
                      <button
                        type="button"
                        className="finding-button"
                        onClick={() => handleSelectFinding(finding)}
                      >
                        <span className="finding-status">{finding.status}</span>
                        <div>
                          <strong>{finding.rule_id}</strong>
                          <span>{finding.explanation}</span>
                          <small>{finding.finding_key}</small>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>

            <div className="rg-verification-column">
              <ProposalPanel
                selectedFinding={selectedFinding}
                activeProposal={activeProposal}
                activeVerification={activeVerification}
                proposeLoading={proposeLoading}
                verifyLoading={verifyLoading}
                error={proposeError}
                onRequestProposal={handleRequestProposal}
                onVerifyProposal={handleVerifyProposal}
                onClearError={() => setProposeError(null)}
              />
              <VerificationView
                activeVerification={activeVerification}
                history={currentHistory}
                approval={currentApproval}
                approveLoading={approveLoading}
                proposeLoading={proposeLoading}
                verifyError={verifyError}
                onReviseWithAgnes={handleRequestProposal}
                onApproveDecision={handleApproveDecision}
                onRetryVerify={handleVerifyProposal}
              />
            </div>
          </div>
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

      <ProjectSetupModal
        open={setupOpen}
        loading={busy}
        onClose={() => setSetupOpen(false)}
        onCreateAndUpload={handleCreateCustomProject}
      />

      <AuditReportModal report={report} onClose={() => setReport(null)} />
    </main>
  );
}
