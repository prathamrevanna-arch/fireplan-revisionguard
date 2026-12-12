import { useEffect, useState } from "react";

import type {
  AgnesRunResponse,
  ApprovalDecision,
  ApprovalRecord,
  DemoScenario,
  DiffEntry,
  LayoutDocument,
  ProfileVersion,
  RuleFinding,
} from "@shared/schema";
import {
  ApiError,
  apiClient,
  type CompareResponse,
  type ProjectReportResponse,
} from "./api/client";
import { AuditReportModal } from "./components/AuditReportModal";
import { DiffList } from "./components/DiffList";
import { FloorPlanViewer } from "./components/FloorPlanViewer";
import { HomePage } from "./components/HomePage";
import { ProjectSetupModal } from "./components/ProjectSetupModal";
import { ProposalPanel } from "./components/ProposalPanel";
import { VerificationView } from "./components/VerificationView";
import { buildProposedOverlay } from "./utils/proposalPreview";
import { findingCopy, findingTitle, readableError } from "./utils/presentation";

function preparedFixture(source: LayoutDocument, label: "A" | "B", versionId: string): LayoutDocument {
  return {
    ...source,
    layout_version_id: versionId,
    version_label: label,
    elements: source.elements.map((element) => ({
      ...element,
      properties: element.properties ?? {},
      source_ref: element.source_ref ?? { format: "json", confidence: 1 },
    })),
  };
}

function toApiError(caught: unknown): ApiError {
  if (caught instanceof ApiError) return new ApiError(caught.status, readableError(caught.detail), caught.retryable);
  return new ApiError(0, readableError(caught instanceof Error ? caught.message : "The request could not be completed."), true);
}

function scenarioTitle(scenario: DemoScenario): string {
  if (scenario.scenario_id === "c03-single-plan") return "Check a sample plan";
  if (scenario.scenario_id === "c03-ab-revision") return "Compare earlier and current plans";
  if (scenario.scenario_id === "scn-10-regression") return "See how a move can create a new issue";
  return scenario.title;
}

function scenarioDescription(scenario: DemoScenario): string {
  if (scenario.scenario_id === "c03-single-plan") {
    return "Review one sample floor plan. SafeRev checks plan measurements and shapes, paths to exits, corridor width, and blocked exit routes.";
  }
  if (scenario.scenario_id === "c03-ab-revision") {
    return "Compare an earlier plan with the current one to see what changed. SafeRev then checks the whole current plan.";
  }
  if (scenario.scenario_id === "scn-10-regression") {
    return "A cabinet blocks one corridor. Moving it clears that corridor but blocks another exit route, so you can see SafeRev catch the new problem.";
  }
  return scenario.description;
}

function scenarioPlanLabel(scenario: DemoScenario): string {
  return scenario.supported_flow === "single_plan" ? "One plan" : "Earlier plan → Current plan";
}

export default function App() {
  const [showHome, setShowHome] = useState(true);
  const [projectId, setProjectId] = useState<string | null>(null);
  const [layoutA, setLayoutA] = useState<LayoutDocument | null>(null);
  const [layoutB, setLayoutB] = useState<LayoutDocument | null>(null);
  const [revisionDiff, setRevisionDiff] = useState<CompareResponse | null>(null);
  const [findings, setFindings] = useState<RuleFinding[]>([]);
  const [selectedChange, setSelectedChange] = useState<DiffEntry | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<RuleFinding | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  // Server-owned Agnes run & verification state
  const [objective, setObjective] = useState("Resolve the selected finding within layout bounds");
  const [activeRun, setActiveRun] = useState<AgnesRunResponse | null>(null);
  const [approvalByVerification, setApprovalByVerification] = useState<Record<string, ApprovalRecord>>({});
  const [agnesRunLoading, setAgnesRunLoading] = useState(false);
  const [approveLoading, setApproveLoading] = useState(false);
  const [agnesRunError, setAgnesRunError] = useState<ApiError | null>(null);
  const [availableProfiles, setAvailableProfiles] = useState<ProfileVersion[]>([]);
  const [activeProfile, setActiveProfile] = useState<ProfileVersion | null>(null);
  const [activeProfileId, setActiveProfileId] = useState<string | null>(null);
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [scenariosLoading, setScenariosLoading] = useState(false);
  const [scenariosError, setScenariosError] = useState<string | null>(null);
  const [activeScenario, setActiveScenario] = useState<DemoScenario | null>(null);
  const [setupOpen, setSetupOpen] = useState(false);
  const [report, setReport] = useState<ProjectReportResponse | null>(null);

  function resetReviewSelection() {
    setProjectId(null);
    setLayoutA(null);
    setLayoutB(null);
    setRevisionDiff(null);
    setFindings([]);
    setSelectedChange(null);
    setSelectedFinding(null);
    setActiveScenario(null);
    setActiveProfile(null);
    setActiveProfileId(null);
    setActiveRun(null);
    setAgnesRunError(null);
    setApprovalByVerification({});
    setMessage("");
    setError("");
  }

  async function ensureProfilesLoaded(): Promise<ProfileVersion[]> {
    if (availableProfiles.length > 0) return availableProfiles;
    const loaded = await apiClient.getProfiles();
    setAvailableProfiles(loaded);
    return loaded;
  }

  async function ensureScenariosLoaded(): Promise<DemoScenario[]> {
    if (scenarios.length > 0) return scenarios;
    setScenariosLoading(true);
    setScenariosError(null);
    try {
      const loaded = await apiClient.getScenarios();
      setScenarios(loaded);
      return loaded;
    } catch (caught) {
      const msg = readableError(
        caught instanceof Error ? caught.message : "Could not load demo scenarios."
      );
      setScenariosError(msg);
      throw caught;
    } finally {
      setScenariosLoading(false);
    }
  }

  useEffect(() => {
    if (showHome) return;
    void ensureScenariosLoaded().catch(() => []);
    void ensureProfilesLoaded().catch(() => []);
  }, [showHome]);

  function resetVerificationState() {
    setActiveRun(null);
    setAgnesRunError(null);
  }

  function selectDefaultFinding(nextFindings: RuleFinding[]) {
    const firstFail = nextFindings.find((f) => f.status === "FAIL") ?? nextFindings[0] ?? null;
    setSelectedFinding(firstFail);
  }

  async function loadScenario(scenario: DemoScenario) {
    setBusy(true);
    setError("");
    setMessage(`Loading “${scenario.title}”…`);
    resetVerificationState();
    setApprovalByVerification({});
    try {
      const [detail, loadedProfiles] = await Promise.all([
        apiClient.getScenario(scenario.scenario_id),
        ensureProfilesLoaded(),
      ]);
      const matchedProfile =
        loadedProfiles.find((p) => p.profile_version_id === detail.profile_version_id) ?? null;
      if (!matchedProfile) {
        throw new Error("The sample plan's check settings are unavailable. Please reload the page and try again.");
      }
      const created = await apiClient.createProject(detail.title, matchedProfile.profile_version_id);
      const runId = crypto.randomUUID();
      const nextB = preparedFixture(detail.layout_b, "B", `viewer-${runId}-B`);

      if (detail.supported_flow === "ab_revision") {
        if (!detail.layout_a) {
          throw new Error(`Scenario "${detail.scenario_id}" requires an earlier A plan.`);
        }
        const nextA = preparedFixture(detail.layout_a, "A", `viewer-${runId}-A`);
        await apiClient.uploadLayout(created.project_id, nextA, "A");
        await apiClient.uploadLayout(created.project_id, nextB, "B");
        const diffResponse = await apiClient.compareProject(
          created.project_id,
          nextA.layout_version_id,
          nextB.layout_version_id,
          matchedProfile.profile_version_id
        );
        setProjectId(created.project_id);
        setActiveScenario(detail);
        setActiveProfile(matchedProfile);
        setActiveProfileId(matchedProfile.profile_version_id);
        setLayoutA(nextA);
        setLayoutB(nextB);
        setRevisionDiff(diffResponse);
        setFindings(diffResponse.assessment.findings);
        selectDefaultFinding(diffResponse.assessment.findings);
        setSelectedChange(null);
        setMessage(
          `“${detail.title}” is ready. We found ${diffResponse.changes.length} changes and checked ${diffResponse.assessment.findings.length} safety items.`
        );
      } else {
        await apiClient.uploadLayout(created.project_id, nextB, "B");
        const assessed = await apiClient.runAnalysis(
          nextB.layout_version_id,
          matchedProfile.profile_version_id
        );
        setProjectId(created.project_id);
        setActiveScenario(detail);
        setActiveProfile(matchedProfile);
        setActiveProfileId(matchedProfile.profile_version_id);
        setLayoutA(null);
        setLayoutB(nextB);
        setRevisionDiff(null);
        setFindings(assessed.findings);
        const seededTarget = detail.scenario_id === "scn-10-regression"
          ? assessed.findings.find((finding) => finding.finding_key === "CORRIDOR_CLEARANCE:CORR-A")
          : undefined;
        if (seededTarget) setSelectedFinding(seededTarget);
        else selectDefaultFinding(assessed.findings);
        setSelectedChange(null);
        setMessage(
          `${scenarioTitle(detail)} is ready. SafeRev completed ${assessed.findings.length} safety checks.`
        );
      }
    } catch (caught) {
      setError(
        readableError(
          caught instanceof Error ? caught.message : "The selected scenario could not be loaded."
        )
      );
      setMessage("The scenario could not load. Check that the backend is running, then try again.");
    } finally {
      setBusy(false);
    }
  }

  function openPreparedRegressionExample() {
    const regression = scenarios.find((scenario) => scenario.scenario_id === "scn-10-regression");
    if (!regression) {
      setError("The prepared example is unavailable. Reload the sample plans and try again.");
      return;
    }
    void loadScenario(regression);
  }

  async function handleCreateCustomProject(
    name: string,
    uploadedA: LayoutDocument | null,
    uploadedB: LayoutDocument | null,
    profileVersionId: string
  ) {
    setBusy(true);
    setError("");
    resetVerificationState();
    setApprovalByVerification({});
    try {
      const loadedProfiles = await ensureProfilesLoaded();
      const selectedProfile =
        loadedProfiles.find((p) => p.profile_version_id === profileVersionId) ?? null;
      if (!selectedProfile) {
        throw new Error("Those check settings are unavailable. Please reload the page and try again.");
      }
      const created = await apiClient.createProject(name, selectedProfile.profile_version_id);
      if (uploadedA) {
        await apiClient.uploadLayout(created.project_id, uploadedA, "A");
      }
      if (uploadedB) {
        await apiClient.uploadLayout(created.project_id, uploadedB, "B");
      }
      let nextDiff: CompareResponse | null = null;
      let nextFindings: RuleFinding[] = [];
      if (uploadedA && uploadedB) {
        nextDiff = await apiClient.compareProject(
          created.project_id,
          uploadedA.layout_version_id,
          uploadedB.layout_version_id,
          selectedProfile.profile_version_id
        );
        nextFindings = nextDiff.assessment.findings;
      } else if (uploadedB) {
        const assessed = await apiClient.runAnalysis(
          uploadedB.layout_version_id,
          selectedProfile.profile_version_id
        );
        nextFindings = assessed.findings;
      }
      setProjectId(created.project_id);
      setActiveScenario(null);
      setActiveProfile(selectedProfile);
      setActiveProfileId(selectedProfile.profile_version_id);
      setLayoutA(uploadedA);
      setLayoutB(uploadedB);
      setRevisionDiff(nextDiff);
      setFindings(nextFindings);
      selectDefaultFinding(nextFindings);
      setSelectedChange(null);
      setSetupOpen(false);
      setMessage(
        uploadedA
          ? `“${name}” is ready. ${nextFindings.length} safety checks are available.`
          : `“${name}” is ready. SafeRev completed ${nextFindings.length} safety checks.`
      );
    } catch (caught) {
      setError(readableError(caught instanceof Error ? caught.message : "Could not create the review."));
    } finally {
      setBusy(false);
    }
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

  async function handleRunAgnes(demoSeed?: "scn-10-regression") {
    if (!layoutB || !selectedFinding || !activeProfileId) return;
    setAgnesRunLoading(true);
    setAgnesRunError(null);
    try {
      const run = await apiClient.runAgnes({
        layoutVersionId: layoutB.layout_version_id,
        targetFindingKey: selectedFinding.finding_key,
        objective: demoSeed
          ? "Demonstrate the corridor fix and catch any newly blocked exit route."
          : objective,
        profileVersionId: activeProfileId,
        ...(demoSeed ? { demoSeed } : {}),
      });
      setActiveRun(run);
    } catch (caught) {
      setAgnesRunError(toApiError(caught));
    } finally {
      setAgnesRunLoading(false);
    }
  }

  async function handleApproveDecision(decision: ApprovalDecision, note: string) {
    const activeVerification = activeRun?.result ?? null;
    if (!activeVerification) return;
    setApproveLoading(true);
    setAgnesRunError(null);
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
      setAgnesRunError(toApiError(caught));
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

  const activeVerification = activeRun?.result ?? null;
  const activeProposalAction =
    activeVerification?.proposal ??
    [...(activeRun?.attempts ?? [])].reverse().find((a) => a.proposal !== null)?.proposal ??
    null;

  const proposedOverlay = activeProposalAction && layoutB
    ? buildProposedOverlay(layoutB, activeProposalAction, activeVerification?.working_copy ?? null)
    : [];

  const currentApproval = activeVerification
    ? approvalByVerification[activeVerification.verification_id] ?? null
    : null;

  if (showHome) {
    return (
      <HomePage
        onGetStarted={() => {
          resetReviewSelection();
          setShowHome(false);
        }}
        onTrySample={() => {
          resetReviewSelection();
          setShowHome(false);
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
        <button className="rail-link rail-link-active" type="button" aria-label="Plan review" title="Plan review" aria-current="page"><span className="rail-icon">▦</span> Plan review</button>
        {projectId && <button className="rail-link" type="button" aria-label="Review history" title="Review history" onClick={handleOpenReport} disabled={busy}><span className="rail-icon">≡</span> Review history</button>}
        <div className="rail-bottom"><span className="rail-status-dot" /> Review workspace <small>Compare plans and checks</small></div>
      </aside>

      <main className="workspace-main">
        <header className="workspace-topbar">
          <div className="topbar-context">
            <span className="context-kicker">CURRENT REVIEW</span>
            <strong>{activeScenario ? scenarioTitle(activeScenario) : layoutB ? "Plan review" : "Sample plans"}</strong>
          </div>
          <div className="topbar-actions">
            <button
              className="button button-quiet"
              type="button"
              onClick={() => {
                void ensureProfilesLoaded().catch((caught) => {
                  setError(readableError(caught instanceof Error ? caught.message : "Could not load profiles."));
                });
                setSetupOpen(true);
              }}
              disabled={busy}
            >
              New review
            </button>
            <button
              className="button button-primary"
              type="button"
              onClick={() => {
                setLayoutA(null);
                setLayoutB(null);
                setRevisionDiff(null);
                setFindings([]);
                setActiveScenario(null);
                setMessage("");
                void ensureScenariosLoaded().catch(() => []);
              }}
              disabled={busy}
            >
              Sample plans
            </button>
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
          {layoutB && (
            <div className="review-summary">
              <span className="summary-mark">{findings.filter((finding) => finding.status === "FAIL").length ? "!" : "✓"}</span>
              <div>
                <strong>
                  {findings.filter((finding) => finding.status === "FAIL").length
                    ? `${findings.filter((finding) => finding.status === "FAIL").length} safety ${findings.filter((finding) => finding.status === "FAIL").length === 1 ? "issue needs" : "issues need"} attention`
                    : "All safety checks clear"}
                </strong>
                <span>
                  Current plan checked · {findings.length} checks completed · Example values only; this does not confirm code compliance.
                </span>
              </div>
            </div>
          )}
        </section>

        {(error || message) && <section className={`workspace-message${error ? " message-error" : ""}`} aria-live="polite"><span className="message-mark">{error ? "!" : "✓"}</span><p>{error || message}</p></section>}

        {activeScenario?.scenario_id === "c03-single-plan" && (
          <section className="prepared-example-callout" aria-label="Prepared safety example">
            <div>
              <p className="eyebrow">PREPARED EXAMPLE</p>
              <strong>See how a helpful move can create a new issue</strong>
              <p>A cabinet move clears one corridor but blocks another exit route. SafeRev checks the change and points out the new issue. This is a prepared example, not a live Agnes suggestion.</p>
            </div>
            <button
              className="button button-quiet"
              type="button"
              disabled={busy}
              onClick={openPreparedRegressionExample}
            >
              Open the prepared example
            </button>
          </section>
        )}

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
              </div>
              {layoutA && revisionDiff && (
                <DiffList diff={revisionDiff} impactTrace={revisionDiff.impact_trace} selectedChange={selectedChange} onSelectChange={handleSelectChange} />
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
                <ProposalPanel
                  selectedFinding={selectedFinding}
                  objective={objective}
                  activeRun={activeRun}
                  runLoading={agnesRunLoading}
                  error={agnesRunError}
                  onObjectiveChange={setObjective}
                  onRunAgnes={() => void handleRunAgnes()}
                  onRunSeededDemo={() => void handleRunAgnes("scn-10-regression")}
                  showSeededRegressionDemo={activeScenario?.scenario_id === "scn-10-regression"}
                  onClearError={() => setAgnesRunError(null)}
                />
                <VerificationView
                  activeVerification={activeVerification}
                  attempts={activeRun?.attempts ?? []}
                  stopReason={activeRun?.stop_reason ?? null}
                  approval={currentApproval}
                  approveLoading={approveLoading}
                  runLoading={agnesRunLoading}
                  runError={agnesRunError}
                  onRunAgnes={() => void handleRunAgnes()}
                  onApproveDecision={handleApproveDecision}
                  onRetryRun={() => void handleRunAgnes()}
                />
              </div>
            </div>
          </>
        ) : (
          <section className="welcome-workspace" aria-label="Curated demo scenarios">
            <div className="welcome-copy">
              <p className="eyebrow">CURATED DEMO SCENARIOS</p>
              <h2>Choose a sample<br />plan to review.</h2>
              <p>
                Choose a sample or upload a SafeRev plan file (.json). Other drawing formats are not supported in this demo.
              </p>

              {scenariosLoading && <p className="rg-muted-note">Loading demo scenarios…</p>}
              {scenariosError && (
                <div role="alert" className="rg-alert rg-alert-error">
                  <div className="rg-alert-title">Could not load demo scenarios</div>
                  <p>{scenariosError}</p>
                </div>
              )}

              {scenarios.length > 0 && (
                <div className="rg-scenario-list" aria-label="Scenario chooser">
                  {scenarios.filter((scenario) => scenario.scenario_id !== "scn-10-regression").map((scenario) => (
                    <article key={scenario.scenario_id} className="rg-subcard">
                      <div className="rg-row-between">
                        <strong>{scenarioTitle(scenario)}</strong>
                        <span className="rg-mono-meta">
                          {scenarioPlanLabel(scenario)}
                        </span>
                      </div>
                      <p className="rg-body-copy">{scenarioDescription(scenario)}</p>
                      <p className="rg-muted-note"><strong>About this demo:</strong> The plans and check values are examples, not official requirements. The results do not certify a real building. Other safety checks and drawing formats are not included.</p>
                      <button
                        className="button button-primary"
                        type="button"
                        disabled={busy}
                        onClick={() => void loadScenario(scenario)}
                      >
                        Open {scenarioTitle(scenario)}
                      </button>
                    </article>
                  ))}
                </div>
              )}

              <div className="welcome-actions">
                <button
                  className="button button-quiet"
                  type="button"
                  onClick={() => {
                    void ensureProfilesLoaded().catch(() => []);
                    setSetupOpen(true);
                  }}
                >
                  Upload JSON plans
                </button>
              </div>
            </div>
            <div className="welcome-graphic" aria-hidden="true"><div className="graphic-plan plan-one"><i /><i /><i /><i /></div><div className="graphic-plan plan-two"><i /><i /><i /></div><span className="graphic-route" /></div>
          </section>
        )}
        <footer className="workspace-footer">Demo settings are examples only and do not certify code compliance.</footer>
      </main>

      <ProjectSetupModal
        open={setupOpen}
        loading={busy}
        profiles={availableProfiles}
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
