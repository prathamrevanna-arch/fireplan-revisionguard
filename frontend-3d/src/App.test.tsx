import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup } from "@testing-library/react";
import type { DemoScenario, DemoScenarioDetail, LayoutDocument, ProfileVersion, RuleFinding } from "@shared/schema";
import c03A from "../../fixtures/layouts/c03_vA.json";
import c03B from "../../fixtures/layouts/c03_vB.json";
import App from "./App";
import { api } from "./api";

vi.mock("./api", () => ({
  api: {
    profiles: vi.fn(), scenarios: vi.fn(), scenario: vi.fn(), createProject: vi.fn(), upload: vi.fn(), check: vi.fn(), compare: vi.fn(), agnesRun: vi.fn(),
  },
  ApiError: class ApiError extends Error {},
  readLayout: vi.fn(),
}));

vi.mock("./PlanScene", () => ({
  default: ({ layout, highlightIds, accessibleLabel }: { layout: LayoutDocument; highlightIds: string[]; accessibleLabel: string }) =>
    <div role="img" aria-label={accessibleLabel} data-testid={`scene-${layout.version_label}`} data-highlight={highlightIds.join(",")} />,
}));

const profile = { profile_version_id: "saferev-demo-illustrative-v1" } as ProfileVersion;
const singleScenario = { scenario_id: "c03-single-plan", title: "Corridor review", supported_flow: "single_plan" } as DemoScenario;
const compareScenario = { scenario_id: "c03-ab-revision", title: "Revision comparison", supported_flow: "ab_revision" } as DemoScenario;
const detailSingle = { ...singleScenario, profile_version_id: profile.profile_version_id, layout_a: null, layout_b: c03B } as unknown as DemoScenarioDetail;
const detailCompare = { ...compareScenario, profile_version_id: profile.profile_version_id, layout_a: c03A, layout_b: c03B } as unknown as DemoScenarioDetail;

const finding = {
  finding_id: "finding-1", finding_key: "CORRIDOR_CLEARANCE:CORR-01", rule_id: "CORRIDOR_CLEARANCE", status: "FAIL",
  severity: "HIGH", affected_elements: ["CORR-01"], measured_value: 0, required_value: 1.2, unit: "m",
  pinch_point: [8, 2], evidence_geometry: [], evidence_metrics: {}, explanation: "Clear width needs more room.", layout_version_id: "fixture-c03-b",
} as RuleFinding;

const assessment = (findings: RuleFinding[] = []) => ({
  layout_version_id: "fixture-c03-b", profile_version_id: profile.profile_version_id, outcome: "CRITICAL_EGRESS_VIOLATION",
  warnings: [], findings, rule_evaluations: [], enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"], deferred_rule_ids: [],
}) as never;

function setupApi(scenarios: DemoScenario[] = [singleScenario]) {
  vi.mocked(api.profiles).mockResolvedValue([profile]);
  vi.mocked(api.scenarios).mockResolvedValue(scenarios);
  vi.mocked(api.scenario).mockImplementation(async (id) => id === "c03-ab-revision" ? detailCompare : detailSingle);
  vi.mocked(api.createProject).mockResolvedValue({ project_id: "p-1", name: "Sample", profile_version_id: profile.profile_version_id });
  vi.mocked(api.upload).mockImplementation(async (_project, label, layout) => ({ layout_version_id: layout.layout_version_id, version_label: label, warnings: [] }));
  vi.mocked(api.check).mockResolvedValue(assessment([finding]));
  vi.mocked(api.compare).mockResolvedValue({
    diff_id: "diff-1", layout_a_version_id: "fixture-c03-a", layout_b_version_id: "fixture-c03-b",
    changes: [{ status: "MODIFIED", before_element_id: "FURN-012", after_element_id: "FURN-012", element_type: "furniture", confidence: 1, reason: "Moved", candidate_ids: [] }],
    impact_trace: { changed_element_ids: ["FURN-012"], potentially_affected_rules: [], full_evaluation_note: "All enabled checks run on the complete current plan." },
    assessment: assessment([finding]),
  });
  vi.mocked(api.agnesRun).mockResolvedValue({} as never);
}

beforeEach(() => { vi.resetAllMocks(); });
afterEach(cleanup);

describe("SafeRev 3D review workspace", () => {
  it("loads the real single-plan sample through the backend and highlights findings", async () => {
    setupApi();
    render(<App />);
    await screen.findByRole("option", { name: "Corridor review" });
    fireEvent.click(screen.getByRole("button", { name: "Open sample in 3D" }));
    await screen.findByRole("heading", { name: "Plan review" });
    expect(api.createProject).toHaveBeenCalledTimes(1);
    expect(api.upload).toHaveBeenCalledWith("p-1", "B", expect.objectContaining({ layout_version_id: "fixture-c03-b" }));
    expect(api.check).toHaveBeenCalledWith("p-1", "fixture-c03-b", profile.profile_version_id);
    fireEvent.click(screen.getByRole("button", { name: /Corridor width/ }));
    await waitFor(() => expect(screen.getByTestId("scene-B")).toHaveAttribute("data-highlight", "CORR-01"));
  });

  it("shows separate earlier and current 3D scenes for an A/B review", async () => {
    setupApi([compareScenario]);
    render(<App />);
    await screen.findByRole("option", { name: "Revision comparison" });
    fireEvent.click(screen.getByRole("button", { name: "Open sample in 3D" }));
    await screen.findByRole("heading", { name: "Compare plan versions" });
    expect(screen.getByRole("heading", { name: "Earlier plan" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Current plan" })).toBeInTheDocument();
    expect(api.compare).toHaveBeenCalledWith("p-1", "fixture-c03-a", "fixture-c03-b", profile.profile_version_id);
    fireEvent.click(screen.getByRole("button", { name: /Certain match/ }));
    await waitFor(() => expect(screen.getByTestId("scene-A")).toHaveAttribute("data-highlight", "FURN-012"));
    expect(screen.getAllByTestId("scene-B").some((scene) => scene.getAttribute("data-highlight") === "FURN-012")).toBe(true);
  });

  it("shows a clear error when the backend cannot load samples", async () => {
    vi.mocked(api.profiles).mockRejectedValue(new Error("Backend unavailable"));
    vi.mocked(api.scenarios).mockRejectedValue(new Error("Backend unavailable"));
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Backend unavailable");
  });

  it("requests Agnes verification through the backend and displays its separate working copy", async () => {
    setupApi();
    vi.mocked(api.agnesRun).mockResolvedValue({
      run_id: "run-1", profile_version_id: profile.profile_version_id, objective: "Resolve the issue", attempts: [],
      total_transport_retries: 0, model: null, usage: {}, cost_status: null, stop_reason: null,
      result: {
        verification_id: "verify-1", proposal_id: "proposal-1", finding_id: finding.finding_id, iteration: 1,
        profile_version_id: profile.profile_version_id,
        proposal: { action: "move_element", element_id: "FURN-012", dx: 0, dy: 0.5, reason: "Clear the pinch point." },
        verification: {
          verification_id: "verify-1", status: "RESOLVED", target_finding_key: finding.finding_key, target_subject_id: "CORR-01",
          before_fail_keys: [finding.finding_key], after_fail_keys: [], new_fail_keys: [], before_indeterminate_keys: [],
          after_indeterminate_keys: [], relevant_indeterminate_keys: [], indeterminate_keys: [], working_copy_version_id: "working-copy-1",
          summary: "The target corridor check passes on the working copy.",
        },
        working_copy: { ...c03B, layout_version_id: "working-copy-1", version_label: "WORKING_COPY" },
        before_findings: [finding], after_findings: [], before_assessment: assessment([finding]), after_assessment: assessment([]),
      },
    } as never);
    render(<App />);
    await screen.findByRole("option", { name: "Corridor review" });
    fireEvent.click(screen.getByRole("button", { name: "Open sample in 3D" }));
    await screen.findByRole("heading", { name: "Plan review" });
    fireEvent.click(screen.getByRole("button", { name: /Corridor width/ }));
    fireEvent.click(screen.getByRole("button", { name: "Suggest and verify a fix" }));
    await screen.findByRole("heading", { name: "Suggested working copy" });
    expect(api.agnesRun).toHaveBeenCalledWith(expect.objectContaining({
      layout_version_id: "fixture-c03-b", target_finding_key: finding.finding_key,
      profile_version_id: profile.profile_version_id,
    }));
    expect(screen.getByText("RESOLVED")).toBeInTheDocument();
    expect(screen.getByText("Not applied to the saved plan")).toBeInTheDocument();
  });
});
