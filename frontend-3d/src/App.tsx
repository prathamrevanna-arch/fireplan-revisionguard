import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DemoScenario,
  DemoScenarioDetail,
  AgnesRunResponse,
  LayoutDocument,
  ProfileVersion,
  RuleFinding,
} from "@shared/schema";
import { api, ApiError, readLayout, type CompareReview, type ReviewAssessment } from "./api";
import type { CameraPose } from "./PlanScene";
import { diffElementIds, findingElementIds } from "./sceneGeometry";

const PlanScene = lazy(() => import("./PlanScene"));

type ReviewMode = "single" | "compare";
type ReviewData = { earlier: LayoutDocument | null; current: LayoutDocument; assessment: ReviewAssessment; comparison: CompareReview | null; projectName: string };
type VerifiedCandidate = NonNullable<AgnesRunResponse["result"]>;

const RULE_TITLES: Record<string, string> = {
  R01: "Units and plan scale", R02: "Plan geometry", R03: "Exit connections",
  R04: "Corridor width", R07: "Exit route clearance",
  CORRIDOR_CLEARANCE: "Corridor width", EXIT_OBSTRUCTION: "Exit route clearance",
  EXIT_REACHABILITY: "Exit connections", UNITS_VALIDATION: "Units and plan scale", GEOMETRY_VALIDATION: "Plan geometry",
};

function ruleTitle(id: string): string {
  const key = id.split(":")[0];
  return RULE_TITLES[key] ?? key.replaceAll("_", " ").toLowerCase().replace(/^./, (letter) => letter.toUpperCase());
}

function humanStatus(status: string): string {
  return ({ PASS: "Looks clear", FAIL: "Needs attention", INDETERMINATE: "Needs review", NOT_APPLICABLE: "Not applicable", NOT_EVALUATED: "Not checked" } as Record<string, string>)[status] ?? status;
}

function elementLabel(layout: LayoutDocument | null, id: string | null): string {
  if (!id) return "New item";
  const element = layout?.elements.find((item) => item.id === id);
  if (!element) return "Plan item";
  const name = element.properties.name;
  if (typeof name === "string" && name.trim()) return name.trim();
  return `${element.type.replaceAll("_", " ")} item`;
}

function changeStatusLabel(status: string): string {
  return ({ ADDED: "Added", REMOVED: "Removed", MODIFIED: "Changed", RELOCATED: "Moved", UNCHANGED: "No change", UNCERTAIN: "Needs review" } as Record<string, string>)[status] ?? status.toLowerCase();
}

function formatMeasure(value: number | null, unit: string): string {
  if (value === null) return "Not measured";
  const precision = unit === "count" ? 0 : unit === "ratio" ? 2 : 3;
  return `${value.toFixed(precision)} ${unit === "m" ? "m" : unit === "m2" ? "m²" : unit === "ratio" ? "ratio" : ""}`.trim();
}

function getFindingPoint(finding: RuleFinding | null): [number, number] | null {
  if (!finding?.pinch_point) return null;
  return finding.pinch_point;
}

function ErrorMessage({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  return <div className="notice notice-error" role="alert"><div><strong>Could not complete the review</strong><p>{message}</p></div><button onClick={onDismiss} aria-label="Dismiss error">×</button></div>;
}

function FindingCard({ finding, active, onClick }: { finding: RuleFinding; active: boolean; onClick: () => void }) {
  return (
    <button className={`finding-card ${active ? "is-active" : ""}`} onClick={onClick} type="button">
      <span className={`status-dot status-${finding.status.toLowerCase()}`} />
      <span className="finding-copy">
        <strong>{ruleTitle(finding.rule_id)}</strong>
        <span>{finding.explanation}</span>
        {finding.measured_value !== null && <small>Measured {formatMeasure(finding.measured_value, finding.unit)}{finding.required_value !== null ? ` · target ${formatMeasure(finding.required_value, finding.unit)}` : ""}</small>}
      </span>
      <span className={`status-label status-${finding.status.toLowerCase()}`}>{humanStatus(finding.status)}</span>
    </button>
  );
}

export default function App() {
  const [profiles, setProfiles] = useState<ProfileVersion[]>([]);
  const [scenarios, setScenarios] = useState<DemoScenario[]>([]);
  const [scenarioId, setScenarioId] = useState("");
  const [mode, setMode] = useState<ReviewMode>("single");
  const [review, setReview] = useState<ReviewData | null>(null);
  const [selectedFinding, setSelectedFinding] = useState<RuleFinding | null>(null);
  const [selectedChange, setSelectedChange] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [heightScale, setHeightScale] = useState(1);
  const [visibleTypes, setVisibleTypes] = useState<string[]>(["room", "corridor", "wall", "door", "furniture", "equipment", "exit", "exit_route"]);
  const [syncCamera, setSyncCamera] = useState(true);
  const [cameraPose, setCameraPose] = useState<CameraPose | null>(null);
  const [selectedElementId, setSelectedElementId] = useState("");
  const [selectedElementVersion, setSelectedElementVersion] = useState<"A" | "B" | null>(null);
  const [agnesResult, setAgnesResult] = useState<AgnesRunResponse | null>(null);
  const [agnesLoading, setAgnesLoading] = useState(false);
  const [earlierFile, setEarlierFile] = useState<File | null>(null);
  const [currentFile, setCurrentFile] = useState<File | null>(null);
  const [singleFile, setSingleFile] = useState<File | null>(null);
  const [apiReady, setApiReady] = useState<boolean | null>(null);
  const uploadRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let live = true;
    Promise.all([api.profiles(), api.scenarios()]).then(([loadedProfiles, loadedScenarios]) => {
      if (!live) return;
      setProfiles(loadedProfiles);
      const supportedScenarios = loadedScenarios.filter((scenario) => scenario.supported_flow === "single_plan" || scenario.supported_flow === "ab_revision");
      setScenarios(supportedScenarios);
      setApiReady(true);
      setScenarioId(supportedScenarios[0]?.scenario_id ?? "");
    }).catch((reason: unknown) => {
      if (!live) return;
      setApiReady(false);
      setError(reason instanceof Error ? reason.message : "Could not connect to the SafeRev backend.");
    });
    return () => { live = false; };
  }, []);

  const current = review?.current ?? null;
  const earlier = review?.earlier ?? null;
  const visibleCurrent = useMemo(() => current ? { ...current, elements: current.elements.filter((element) => visibleTypes.includes(element.type)) } : null, [current, visibleTypes]);
  const visibleEarlier = useMemo(() => earlier ? { ...earlier, elements: earlier.elements.filter((element) => visibleTypes.includes(element.type)) } : null, [earlier, visibleTypes]);
  const findings = review?.assessment.findings ?? [];
  const statusCounts = useMemo(() => findings.reduce((acc, finding) => { acc[finding.status] = (acc[finding.status] ?? 0) + 1; return acc; }, {} as Record<string, number>), [findings]);
  const currentHighlightIds = useMemo(() => {
    if (selectedFinding) return findingElementIds(selectedFinding);
    if (selectedChange !== null && review?.comparison) return diffElementIds(review.comparison.changes[selectedChange]).current;
    return selectedElementId && selectedElementVersion === "B" ? [selectedElementId] : [];
  }, [selectedFinding, selectedChange, review?.comparison, selectedElementId, selectedElementVersion]);
  const earlierHighlightIds = useMemo(() => {
    if (selectedChange !== null && review?.comparison) return diffElementIds(review.comparison.changes[selectedChange]).earlier;
    return selectedElementId && selectedElementVersion === "A" ? [selectedElementId] : [];
  }, [selectedChange, review?.comparison, selectedElementId, selectedElementVersion]);

  const onCameraPose = useCallback((pose: CameraPose) => { if (syncCamera) setCameraPose(pose); }, [syncCamera]);

  const runPlanReview = async (layoutA: LayoutDocument | null, layoutB: LayoutDocument, projectName: string, profileId: string) => {
    setLoading(true); setError(""); setReview(null); setSelectedFinding(null); setSelectedChange(null); setSelectedElementId(""); setSelectedElementVersion(null); setCameraPose(null); setAgnesResult(null);
    try {
      const project = await api.createProject(projectName, profileId);
      const savedA = layoutA ? await api.upload(project.project_id, "A", layoutA) : null;
      const savedB = await api.upload(project.project_id, "B", layoutB);
      const storedA = layoutA && savedA
        ? { ...layoutA, layout_version_id: savedA.layout_version_id, version_label: "A" as const }
        : null;
      const storedB = { ...layoutB, layout_version_id: savedB.layout_version_id, version_label: "B" as const };
      if (layoutA && savedA) {
        const comparison = await api.compare(project.project_id, savedA.layout_version_id, savedB.layout_version_id, profileId);
        setReview({ earlier: storedA, current: storedB, assessment: comparison.assessment, comparison, projectName });
        setMode("compare");
      } else {
        const assessment = await api.check(project.project_id, savedB.layout_version_id, profileId);
        setReview({ earlier: null, current: storedB, assessment, comparison: null, projectName });
        setMode("single");
      }
    } catch (reason) {
      setError(reason instanceof ApiError ? reason.message : reason instanceof Error ? reason.message : "The plan could not be reviewed.");
    } finally { setLoading(false); }
  };

  const loadScenario = async () => {
    if (!scenarioId) return;
    setLoading(true); setError("");
    try {
      const detail: DemoScenarioDetail = await api.scenario(scenarioId);
      await runPlanReview(detail.layout_a, detail.layout_b, detail.title, detail.profile_version_id);
    } catch (reason) {
      setLoading(false);
      setError(reason instanceof Error ? reason.message : "The sample plan could not be loaded.");
    }
  };

  const uploadPlans = async () => {
    try {
      if (mode === "compare") {
        if (!earlierFile || !currentFile) throw new ApiError("Choose both the earlier and current SafeRev plan JSON files.");
        const [a, b] = await Promise.all([readLayout(earlierFile, "A"), readLayout(currentFile, "B")]);
        await runPlanReview(a, b, "Uploaded plan comparison", profiles[0]?.profile_version_id ?? "saferev-demo-illustrative-v1");
      } else {
        if (!singleFile) throw new ApiError("Choose a SafeRev plan JSON file first.");
        await runPlanReview(null, await readLayout(singleFile, "B"), "Uploaded plan review", profiles[0]?.profile_version_id ?? "saferev-demo-illustrative-v1");
      }
    } catch (reason) { setError(reason instanceof Error ? reason.message : "The selected file could not be read."); }
  };

  const requestAgnesFix = async (finding: RuleFinding) => {
    if (!current || finding.status !== "FAIL") return;
    setAgnesLoading(true); setAgnesResult(null); setError("");
    try {
      const result = await api.agnesRun({
        layout_version_id: current.layout_version_id,
        target_finding_key: finding.finding_key,
        objective: "Suggest a practical change that addresses this issue without creating another safety problem.",
        profile_version_id: review?.assessment.profile_version_id ?? profiles[0]?.profile_version_id ?? "saferev-demo-illustrative-v1",
      });
      setAgnesResult(result);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Agnes could not prepare a proposal. The saved plan has not changed.");
    } finally { setAgnesLoading(false); }
  };

  const findingPoint = getFindingPoint(selectedFinding);
  const allTypes = ["room", "corridor", "wall", "door", "furniture", "equipment", "exit", "exit_route"];
  const selectedElementLayout = current?.elements.some((element) => element.id === selectedElementId) ? current : earlier;
  const selectedElementName = elementLabel(selectedElementLayout, selectedElementId);

  return (
    <main className="app-shell">
      <header className="topbar">
        <a className="brand" href="#home" onClick={(event) => { event.preventDefault(); setReview(null); setError(""); }} aria-label="SafeRev home">
          <span className="brand-mark">S</span><span>SafeRev</span>
        </a>
        <div className="topbar-context">Fire-safety plan review</div>
        <div className="connection-state"><span className={apiReady ? "connection-dot is-live" : "connection-dot"} />{apiReady ? "Backend connected" : apiReady === false ? "Backend unavailable" : "Connecting"}</div>
      </header>

      {!review || !current ? (
        <section className="setup-page" id="home">
          <div className="setup-intro"><div className="intro-mark">SR / PLAN REVIEW</div><h1>See the plan<br /><span>from every angle.</span></h1><p>Explore SafeRev floor plans in 3D, then open the checks that need your attention.</p></div>
          <div className="setup-grid">
            <section className="setup-panel sample-panel">
              <div className="panel-title"><div><span className="panel-kicker">Start with a prepared example</span><h2>Explore a sample review</h2></div><span className="panel-index">01</span></div>
              <label className="field-label" htmlFor="scenario">Sample plan</label>
              <select id="scenario" value={scenarioId} onChange={(event) => setScenarioId(event.target.value)} disabled={!scenarios.length}>
                {scenarios.map((item) => <option key={item.scenario_id} value={item.scenario_id}>{item.title}</option>)}
              </select>
              <button className="button button-primary" onClick={loadScenario} disabled={loading || !scenarioId}>{loading ? "Loading review…" : "Open sample in 3D"}</button>
              {!apiReady && <p className="help-text">Start the SafeRev backend, then reload this page. Samples and checks come from the backend.</p>}
            </section>
            <section className="setup-panel upload-panel">
              <div className="panel-title"><div><span className="panel-kicker">Use your own plan</span><h2>Review JSON plans</h2></div><span className="panel-index">02</span></div>
              <div className="mode-switch" role="group" aria-label="Review mode">
                <button className={mode === "single" ? "selected" : ""} onClick={() => setMode("single")} type="button">One plan</button>
                <button className={mode === "compare" ? "selected" : ""} onClick={() => setMode("compare")} type="button">Earlier + current</button>
              </div>
              {mode === "single" ? (
                <label className="file-drop"><input ref={uploadRef} type="file" accept=".json,application/json" onChange={(event) => setSingleFile(event.target.files?.[0] ?? null)} /><span className="file-icon">＋</span><strong>{singleFile?.name ?? "Choose a SafeRev plan"}</strong><small>JSON · SafeRev LayoutDocument format</small></label>
              ) : (
                <div className="file-pair">
                  <label className="file-drop compact"><input type="file" accept=".json,application/json" onChange={(event) => setEarlierFile(event.target.files?.[0] ?? null)} /><strong>{earlierFile?.name ?? "Earlier plan (A)"}</strong><small>SafeRev JSON</small></label>
                  <label className="file-drop compact"><input type="file" accept=".json,application/json" onChange={(event) => setCurrentFile(event.target.files?.[0] ?? null)} /><strong>{currentFile?.name ?? "Current plan (B)"}</strong><small>SafeRev JSON</small></label>
                </div>
              )}
              <p className="help-text">Only SafeRev plan JSON is supported here. Heights shown in 3D are illustrative unless your source contains measured heights.</p>
              <button className="button button-secondary" onClick={uploadPlans} disabled={loading || apiReady === false}>{loading ? "Checking plan…" : mode === "compare" ? "Compare these plans" : "Check this plan"}</button>
            </section>
          </div>
          {error && <ErrorMessage message={error} onDismiss={() => setError("")} />}
          <div className="setup-footnote"><span>AI can suggest a change.</span><span>SafeRev’s rules check the plan.</span><span>A reviewer makes the decision.</span></div>
        </section>
      ) : (
        <section className="review-page">
          <div className="review-heading">
            <button className="back-button" onClick={() => { setReview(null); setError(""); }} type="button">← All plans</button>
            <div><h1>{mode === "compare" ? "Compare plan versions" : "Plan review"}</h1><p>{review.projectName}</p></div>
            <button className="button button-secondary compact-action" onClick={() => { setReview(null); setError(""); }} type="button">New review</button>
          </div>
          {error && <ErrorMessage message={error} onDismiss={() => setError("")} />}
          <div className="review-toolbar">
            <div className="summary-pills"><span className={`outcome-pill outcome-${review.assessment.outcome.toLowerCase()}`}>{review.assessment.outcome.replaceAll("_", " ").toLowerCase()}</span><span>{findings.length} review notes</span><span>{statusCounts.FAIL ?? 0} need attention</span></div>
            <label className="height-control">Illustrative height <input type="range" min="0.5" max="1.5" step="0.1" value={heightScale} onChange={(event) => setHeightScale(Number(event.target.value))} /><span>{heightScale.toFixed(1)}×</span></label>
            {mode === "compare" && <button className={`sync-button ${syncCamera ? "active" : ""}`} onClick={() => { setSyncCamera((value) => !value); setCameraPose(null); }} aria-pressed={syncCamera} type="button">{syncCamera ? "Views linked" : "Link views"}</button>}
          </div>

          <div className="review-layout">
            <div className="models-column">
              <div className="viewer-legend"><span><i className="legend-room" />Rooms and corridors</span><span><i className="legend-solid" />Plan elements</span><span><i className="legend-highlight" />Selected finding or change</span></div>
              {mode === "compare" && earlier && visibleEarlier && <section className="model-card"><div className="model-heading"><div><span className="version-mark">A</span><div><h2>Earlier plan</h2><p>Before the proposed revision</p></div></div><span>{earlier.elements.length} elements</span></div><Suspense fallback={<div className="scene-loading" role="status">Preparing the 3D view…</div>}><PlanScene layout={visibleEarlier} heightScale={heightScale} highlightIds={earlierHighlightIds} syncCamera={syncCamera} cameraPose={cameraPose} onCameraPose={onCameraPose} onSelectElement={(id) => { setSelectedElementId(id); setSelectedElementVersion("A"); }} accessibleLabel="Earlier floor plan, interactive three-dimensional view" /></Suspense></section>}
              {visibleCurrent && <section className="model-card current-model"><div className="model-heading"><div><span className="version-mark current-mark">{mode === "compare" ? "B" : "3D"}</span><div><h2>{mode === "compare" ? "Current plan" : "Reviewed plan"}</h2><p>{mode === "compare" ? "After the proposed revision" : "Submitted plan"}</p></div></div><span>{current.elements.length} elements · metres</span></div><Suspense fallback={<div className="scene-loading" role="status">Preparing the 3D view…</div>}><PlanScene layout={visibleCurrent} heightScale={heightScale} highlightIds={currentHighlightIds} focusPoint={findingPoint} syncCamera={syncCamera} cameraPose={cameraPose} onCameraPose={onCameraPose} onSelectElement={(id) => { setSelectedElementId(id); setSelectedElementVersion("B"); }} accessibleLabel="Current floor plan, interactive three-dimensional view" /></Suspense></section>}
              <div className="model-disclosure"><strong>What the model shows</strong><p>The plan’s supplied 2D shapes are placed on a ground plane. Any vertical heights without source measurements are illustrative viewing defaults; this is not a construction model.</p></div>
              <section className="layer-panel"><div><h3>Visible plan layers</h3><p>Show or hide plan elements.</p></div><div className="layer-chips">{allTypes.map((type) => <button key={type} className={visibleTypes.includes(type) ? "on" : ""} onClick={() => setVisibleTypes((types) => types.includes(type) ? types.filter((item) => item !== type) : [...types, type])} aria-pressed={visibleTypes.includes(type)} type="button">{type.replaceAll("_", " ")}</button>)}</div></section>
              {selectedElementId && <div className="selected-element">Selected plan item <strong>{selectedElementName}</strong><details><summary>Technical ID</summary><span>{selectedElementId}</span></details><button type="button" onClick={() => { setSelectedElementId(""); setSelectedElementVersion(null); }}>Clear</button></div>}
            </div>
            <aside className="review-sidebar">
              {mode === "compare" && review.comparison && <section className="side-section change-section"><div className="side-heading"><div><span className="panel-kicker">Revision detail</span><h2>What changed</h2></div><span className="count-badge">{review.comparison.changes.length}</span></div><p className="side-description">Select a change to highlight its earlier and current locations.</p><div className="change-list">{review.comparison.changes.map((change, index) => {
                const beforeName = elementLabel(earlier, change.before_element_id);
                const afterName = elementLabel(current, change.after_element_id);
                const summary = change.status === "ADDED" ? `${afterName} added` : change.status === "REMOVED" ? `${beforeName} removed` : change.status === "RELOCATED" ? `${beforeName} moved` : change.status === "MODIFIED" ? `${beforeName} updated` : change.status === "UNCERTAIN" ? `Possible match: ${beforeName} / ${afterName}` : `${beforeName} stays in place`;
                const confidence = change.confidence >= 0.99 ? "Certain match" : `Possible match · ${Math.round(change.confidence * 100)}%`;
                return <div className="change-row" key={`${change.status}-${change.before_element_id ?? "none"}-${change.after_element_id ?? "none"}-${index}`}><button className={`change-item ${selectedChange === index ? "active" : ""}`} onClick={() => { setSelectedFinding(null); setSelectedElementId(""); setSelectedElementVersion(null); setAgnesResult(null); setSelectedChange(index); }} type="button"><span className={`change-state state-${change.status.toLowerCase()}`}>{changeStatusLabel(change.status)}</span><strong>{change.element_type.replaceAll("_", " ")}</strong><small>{summary}</small><span className="confidence">{confidence}</span></button><details className="change-technical"><summary>Technical details</summary><p>{change.reason}</p><p>Earlier item: {change.before_element_id ?? "None"} · Current item: {change.after_element_id ?? "None"}</p>{change.candidate_ids.length > 0 && <p>Possible matches: {change.candidate_ids.join(", ")}</p>}</details></div>;
              })}</div>{review.comparison.impact_trace && <details className="impact-detail"><summary>Checks that may be affected</summary><p>{review.comparison.impact_trace.full_evaluation_note}</p><ul>{review.comparison.impact_trace.potentially_affected_rules.map((rule) => <li key={rule.rule_id}>{ruleTitle(rule.rule_id)}</li>)}</ul></details>}</section>}
              <section className="side-section findings-section"><div className="side-heading"><div><span className="panel-kicker">SafeRev review</span><h2>Findings</h2></div><span className="count-badge">{findings.length}</span></div>{review.assessment.warnings.length > 0 && <div className="warning-box">{review.assessment.warnings.map((warning) => <p key={warning}>{warning}</p>)}</div>}{findings.length ? <div className="finding-list">{findings.map((finding) => <FindingCard key={finding.finding_id} finding={finding} active={selectedFinding?.finding_id === finding.finding_id} onClick={() => { setSelectedChange(null); setSelectedElementId(""); setSelectedElementVersion(null); setSelectedFinding(finding); setAgnesResult(null); }} />)}</div> : <div className="empty-findings"><span>✓</span><strong>No findings were returned.</strong><p>Confirm that the plan review completed before treating this as a clear result.</p></div>}{selectedFinding?.status === "FAIL" && <div className="agnes-box"><div><span className="panel-kicker">Optional AI assistance</span><h3>Ask Agnes about this issue</h3><p>Agnes proposes a change; SafeRev checks a separate copy with its deterministic rules.</p></div><button className="button button-primary" type="button" onClick={() => void requestAgnesFix(selectedFinding)} disabled={agnesLoading}>{agnesLoading ? "Asking Agnes and checking…" : "Suggest and verify a fix"}</button></div>}{agnesResult && <AgnesCandidate result={agnesResult} onSelectFinding={(finding) => { setSelectedFinding(finding); setSelectedChange(null); }} heightScale={heightScale} />}<details className="technical-details"><summary>Review details</summary><p>Review outcome: {review.assessment.outcome.replaceAll("_", " ")}</p><p>Current plan version: {review.assessment.layout_version_id}</p>{earlier && <p>Earlier plan version: {review.comparison?.layout_a_version_id}</p>}<p>Enabled checks: {review.assessment.enabled_rule_ids?.join(", ") ?? "Provided by the backend"}</p></details></section>
            </aside>
          </div>
        </section>
      )}
      {loading && <div className="loading-cover" role="status"><span className="spinner" /><span>SafeRev is checking the plan…</span></div>}
    </main>
  );
}

function AgnesCandidate({ result, onSelectFinding, heightScale }: { result: AgnesRunResponse; onSelectFinding: (finding: RuleFinding) => void; heightScale: number }) {
  const candidate: VerifiedCandidate | null = result.result;
  if (!candidate) return <div className="agnes-result" role="status"><strong>Agnes could not return a verified plan change.</strong><p>{result.stop_reason ?? "No checked candidate was produced. The saved plan is unchanged."}</p>{result.attempts.length > 0 && <ol>{result.attempts.map((attempt) => <li key={attempt.attempt_number}>Try {attempt.attempt_number}: {attempt.feedback ?? attempt.status}</li>)}</ol>}</div>;
  const targetAfter = candidate.after_findings.find((finding) => finding.finding_key === candidate.verification.target_finding_key);
  const highlightIds = targetAfter ? findingElementIds(targetAfter) : candidate.proposal ? [candidate.proposal.element_id] : [];
  const statusText = ({ RESOLVED: "The target issue was resolved in this check.", PARTIALLY_RESOLVED: "The target issue improved but still needs review.", UNRESOLVED: "The target issue remains after the proposed change.", REGRESSION: "The proposed change introduced another failing check.", INVALID_PROPOSAL: "The proposal could not be applied to a valid working copy.", INDETERMINATE: "The result needs a human review." } as Record<string, string>)[candidate.verification.status];
  return <div className="agnes-result"><div className="agnes-result-heading"><div><span className="panel-kicker">Separate, unapproved working copy</span><h3>Agnes proposal check</h3></div><span className={`status-label status-${candidate.verification.status.toLowerCase()}`}>{candidate.verification.status.replaceAll("_", " ")}</span></div><p>{statusText} {candidate.verification.summary}</p>{candidate.proposal && <div className="proposal-summary"><strong>{candidate.proposal.action.replaceAll("_", " ")}</strong><span>{candidate.proposal.reason || "SafeRev checked this proposed change against the plan."}</span></div>}<div className="model-card candidate-model"><div className="model-heading"><div><span className="version-mark current-mark">P</span><div><h2>Suggested working copy</h2><p>Not applied to the saved plan</p></div></div><span>{candidate.working_copy.elements.length} elements</span></div><Suspense fallback={<div className="scene-loading" role="status">Preparing the 3D view…</div>}><PlanScene layout={candidate.working_copy} heightScale={heightScale} highlightIds={highlightIds} focusPoint={targetAfter ? getFindingPoint(targetAfter) : null} accessibleLabel="Agnes suggested working copy, interactive three-dimensional view" /></Suspense></div>{candidate.after_findings.length > 0 && <details className="technical-details"><summary>Checks on the suggested copy ({candidate.after_findings.length})</summary><div className="finding-list">{candidate.after_findings.map((finding) => <FindingCard key={finding.finding_id} finding={finding} active={false} onClick={() => onSelectFinding(finding)} />)}</div></details>}{result.attempts.length > 1 && <p className="attempt-note">Agnes tried {result.attempts.length} proposals. The view shows the candidate returned by SafeRev’s verification API.</p>}</div>;
}
