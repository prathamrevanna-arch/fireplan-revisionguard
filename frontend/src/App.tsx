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
import { HomePage } from "./components/HomePage";
import { ProjectSetupModal } from "./components/ProjectSetupModal";
import { ProposalPanel } from "./components/ProposalPanel";
import {
  VerificationView,
  type VerificationAttempt,
} from "./components/VerificationView";
import { buildProposedOverlay } from "./utils/proposalPreview";
import { findingCopy, findingTitle, readableError } from "./utils/presentation";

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
    throw new Error(readableError(message?.detail ?? `Request failed (${response.status}).`));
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
  if (caught instanceof ApiError) return new ApiError(caught.status, readableError(caught.detail), caught.retryable);
  return new ApiError(0, readableError(caught instanceof Error ? caught.message : "The request could not be completed."), true);
}

export default function App() {
  const [showHome, setShowHome] = useState(true);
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
  const [rejectedProposalId, setRejectedProposalId] = useState<string | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [report, setReport] = useState<ProjectReportResponse | null>(null);

  function resetVerificationState() {
    setActiveProposal(null);
    setActiveVerification(null);
    setProposeError(null);
    setVerifyError(null);
    setRejectedProposalId(null);
  }

  function selectDefaultFinding(nextFindings: RuleFinding[]) {
    const firstFail = nextFindings.find((f) => f.status === "FAIL") ?? nextFindings[0] ?? null;
    setSelectedFinding(firstFail);
  }

  async function loadC03() {
    setBusy(true);
    setError("");
    setMessage("Loading the sample plans…");
    resetVerificationState();
    setHistoryByFinding({});
    setApprovalByVerification({});
    try {
      const runId = crypto.randomUUID();
      const nextA = preparedFixture(c03VersionA, "A", `viewer-${runId}-A`);
      const nextB = preparedFixture(c03VersionB, "B", `viewer-${runId}-B`);
      const project = await api<ProjectCreated>("/projects", { name: "Sample plan review" });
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
      setMessage(`Sample plans are ready. We found ${diffResponse.changes.length} changes and checked ${checkResponse.findings.length} safety items.`);
    } catch (caught) {
      setError(readableError(caught instanceof Error ? caught.message : "The sample plan check could not be completed."));
      setMessage("The sample plans could not load. Check that the app server is running, then try again.");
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
      if (uploadedA) {
        await apiClient.uploadLayout(created.project_id, uploadedA, "A");
      }
      if (uploadedB) {
        await apiClient.uploadLayout(created.project_id, uploadedB, "B");
      }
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
      setImportedDxfProjectId("");
      setSetupOpen(false);
      setMessage(
        uploadedA
          ? `“${name}” is ready. ${nextFindings.length} safety checks are available.`
          : `“${name}” is ready for single-plan review. ${nextFindings.length} safety checks are available.`
      );
    } catch (caught) {
      setError(readableError(caught instanceof Error ? caught.message : "Could not create the review."));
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
      setError(readableError(caught instanceof Error ? caught.message : "The imported drawings could not be compared."));
    }
    setProjectId(dxfProjectId);
    setImportOpen(false);
    setImportedDxfProjectId(dxfProjectId);
    setLayoutA(nextA);
    setLayoutB(nextB);
    setRevisionDiff(nextDiff);
    setFindings(visibleFindings);
    selectDefaultFinding(visibleFindings);
    setSelectedChange(null);
    setShowSampleProposal(false);
    setMessage(`The ${layout.version_label === "A" ? "earlier" : "current"} plan is ready. ${visibleFindings.length} safety checks are available.${warnings.length ? ` Please review ${warnings.length} drawing note${warnings.length === 1 ? "" : "s"}.` : ""}`);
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
      setRejectedProposalId(null);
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
      setRejectedProposalId(null);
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
      if (
        caught instanceof ApiError &&
        caught.status === 422 &&
        /INVALID_PROPOSAL/i.test(caught.detail)
      ) {
        setRejectedProposalId(activeProposal.proposal_id);
      }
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
      setError(readableError(caught instanceof Error ? caught.message : "Could not load the review history."));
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

  if (showHome) {
    return (
      <HomePage
        onGetStarted={() => setShowHome(false)}
        onTrySample={() => {
          setShowHome(false);
          void loadC03();
        }}
      />
    );
  }

  return (
    <div className="workspace-shell">
      <aside className="workspace-rail" aria-label="Main navigation">
        <div className="rail-brand"><span className="rail-mark">S</span><span>SAFEREV<small>PLAN REVIEW</small></span></div>
        <button className="rail-link" type="button" aria-label="SafeRev home" title="SafeRev home" onClick={() => setShowHome(true)}><span className="rail-icon">⌂</span> Home</button>
        <p className="rail-caption">WORKSPACE</p>
        <button className="rail-link rail-link-active" type="button" aria-label="Plan review" title="Plan review" aria-current="page" onClick={() => setImportOpen(false)}><span className="rail-icon">▦</span> Plan review</button>
        <button className={`rail-link${importOpen ? " rail-link-active" : ""}`} type="button" aria-label="Import plans" title="Import plans" onClick={() => setImportOpen((open) => !open)}><span className="rail-icon">↥</span> Import plans</button>
        {projectId && <button className="rail-link" type="button" aria-label="Review history" title="Review history" onClick={handleOpenReport} disabled={busy}><span className="rail-icon">≡</span> Review history</button>}
        <div className="rail-bottom"><span className="rail-status-dot" /> Review workspace <small>Compare plans and checks</small></div>
      </aside>

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="topbar-context"><span className="context-kicker">CURRENT REVIEW</span><strong>{layoutB?.layout_version_id.startsWith("dxf-") ? "Drawing review" : layoutB ? "Sample plan review" : "New plan review"}</strong></div>
          <div className="topbar-actions">
            <button className="button button-quiet" type="button" onClick={() => setSetupOpen(true)} disabled={busy}>Create project</button>
            <button className="button button-primary" type="button" onClick={loadC03} disabled={busy}>{busy ? "Loading…" : "Load sample plans"}</button>
          </div>
        </header>

        <section className="page-intro">
          <div><p className="eyebrow">PLAN REVIEW</p>
            <h1>
              {layoutB && !(layoutA && revisionDiff) ? (
                <>Inspect your plan.<br /><em>Know what needs attention.</em></>
              ) : (
                <>See what changed.<br /><em>Know what needs attention.</em></>
              )}
            </h1>
            <p className="intro-copy">
              {layoutB && !(layoutA && revisionDiff)
                ? "Inspect one floor plan, review safety checks, and evaluate suggested fixes in one place."
                : "Compare two floor plans, inspect safety checks, and review suggested fixes in one place."}
            </p>
          </div>
          {layoutB && <div className="review-summary"><span className="summary-mark">{findings.filter((finding) => finding.status === "FAIL").length ? "!" : "✓"}</span><div><strong>{findings.filter((finding) => finding.status === "FAIL").length ? `${findings.filter((finding) => finding.status === "FAIL").length} safety ${findings.filter((finding) => finding.status === "FAIL").length === 1 ? "issue needs" : "issues need"} attention` : "All safety checks clear"}</strong><span>Current plan · {findings.length} checks run</span></div></div>}
        </section>

        {(error || message) && <section className={`workspace-message${error ? " message-error" : ""}`} aria-live="polite"><span className="message-mark">{error ? "!" : "✓"}</span><p>{error || message}</p></section>}

        {importOpen && <section className="import-drawer"><div className="drawer-heading"><div><p className="eyebrow">ADD A FLOOR PLAN</p><h2>Import a drawing</h2></div><button className="icon-button" type="button" aria-label="Close import panel" onClick={() => setImportOpen(false)}>×</button></div><DxfImportPanel onImported={showImportedDxf} /></section>}

        {layoutB ? (
          <>
            <section
              className="review-grid"
              aria-label={layoutA && revisionDiff ? "Plan comparison" : "Plan review"}
            >
              <div className="drawing-column">
                <div className="section-heading">
                  <div>
                    <p className="eyebrow">DRAWING CANVAS</p>
                    <h2>{layoutA && revisionDiff ? "Plan comparison" : "Floor plan"}</h2>
                  </div>
                  {layoutA && revisionDiff ? (
                    <span className="version-pair"><span>EARLIER</span><b>→</b><span>CURRENT</span></span>
                  ) : (
                    <span className="version-pair"><span>CURRENT PLAN</span></span>
                  )}
                </div>
                <FloorPlanViewer
                  layoutA={layoutA}
                  layoutB={layoutB}
                  diff={revisionDiff}
                  findings={activeVerification ? activeVerification.after_findings : findings}
                  proposedOverlay={proposedOverlay}
                  selectedChange={selectedChange}
                  onSelectChange={handleSelectChange}
                />
                {!activeProposal && <label className="sample-overlay-toggle"><input type="checkbox" checked={showSampleProposal} onChange={(event) => setShowSampleProposal(event.target.checked)} /><span className="toggle-track" /><span>Preview an example furniture move <small>This preview is illustrative only.</small></span></label>}
              </div>
              {layoutA && revisionDiff && (
                <DiffList diff={revisionDiff} selectedChange={selectedChange} onSelectChange={handleSelectChange} />
              )}
            </section>

            <div className="review-lower-grid">
              <section className="safety-panel" aria-labelledby="safety-heading">
                <header className="section-heading safety-heading"><div><p className="eyebrow">CURRENT PLAN</p><h2 id="safety-heading">Safety checks</h2></div><span className="attention-count">{findings.filter((finding) => finding.status === "FAIL").length === 0 ? "All clear" : `${findings.filter((finding) => finding.status === "FAIL").length} to review`}</span></header>
                <ul className="finding-list">{findings.map((finding) => {
                  const isSelected = selectedFinding?.finding_id === finding.finding_id;
                  return <li key={finding.finding_key} className={`finding-item finding-${finding.status.toLowerCase()}${isSelected ? " finding-item-selected" : ""}`}><button type="button" className="finding-button" onClick={() => handleSelectFinding(finding)}><span className="finding-status">{finding.status === "FAIL" ? "Review" : finding.status === "PASS" ? "Clear" : "Check"}</span><span className="finding-copy"><strong>{findingTitle(finding)}</strong><span>{findingCopy(finding)}</span></span></button></li>;
                })}</ul>
              </section>
              <div className="decision-column">
                <ProposalPanel selectedFinding={selectedFinding} activeProposal={activeProposal} activeVerification={activeVerification} proposeLoading={proposeLoading} verifyLoading={verifyLoading} rejectedProposal={rejectedProposalId === activeProposal?.proposal_id} error={proposeError} onRequestProposal={handleRequestProposal} onVerifyProposal={handleVerifyProposal} onClearError={() => setProposeError(null)} />
                <VerificationView activeVerification={activeVerification} history={currentHistory} approval={currentApproval} approveLoading={approveLoading} proposeLoading={proposeLoading} verifyError={verifyError} onReviseWithAgnes={handleRequestProposal} onApproveDecision={handleApproveDecision} onRetryVerify={handleVerifyProposal} />
              </div>
            </div>
          </>
        ) : (
          <section className="welcome-workspace">
            <div className="welcome-copy"><p className="eyebrow">START A REVIEW</p><h2>Bring the two plans<br />into the same view.</h2><p>Load the sample to explore the review, or create a project with your own JSON plans.</p><div className="welcome-actions"><button className="button button-primary" type="button" onClick={loadC03} disabled={busy}>{busy ? "Loading sample…" : "Open the sample review"}</button><button className="button button-quiet" type="button" onClick={() => setImportOpen(true)}>Import a DXF drawing</button></div></div>
            <div className="welcome-graphic" aria-hidden="true"><div className="graphic-plan plan-one"><i /><i /><i /><i /></div><div className="graphic-plan plan-two"><i /><i /><i /></div><span className="graphic-route" /></div>
          </section>
        )}
        <footer className="workspace-footer">Demo settings are examples only and do not certify code compliance.</footer>
      </main>

      <ProjectSetupModal
        open={setupOpen}
        loading={busy}
        submitError={error || null}
        onClose={() => {
          setSetupOpen(false);
          setError("");
        }}
        onCreateAndUpload={handleCreateCustomProject}
      />

      <AuditReportModal report={report} onClose={() => setReport(null)} />
    </div>
  );
}
