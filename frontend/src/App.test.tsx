import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { DemoScenario, DemoScenarioDetail, LayoutDocument } from "@shared/schema";
import App from "./App";
import { apiClient } from "./api/client";

vi.mock("./api/client", async () => {
  const actual = await vi.importActual<typeof import("./api/client")>("./api/client");
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      getProfiles: vi.fn(),
      getScenarios: vi.fn(),
      getScenario: vi.fn(),
      createProject: vi.fn(),
      uploadLayout: vi.fn(),
      compareProject: vi.fn(),
      checkProject: vi.fn(),
      runAnalysis: vi.fn(),
      runAgnes: vi.fn(),
      approveVerification: vi.fn(),
    },
  };
});

const singlePlan: LayoutDocument = {
  layout_version_id: "single-v1",
  version_label: "B",
  units: "m",
  source_units: "m",
  unit_resolution_status: "DECLARED",
  transform: {
    scale_factor_to_m: 1.0,
    origin_offset_m: [0, 0],
    rotation_deg: 0,
    is_mirrored: false,
  },
  bounds: [0, 0, 10, 6],
  elements: [
    {
      id: "CORR-01",
      type: "corridor",
      geometry: {
        kind: "polygon",
        coordinates: [[[0, 0], [10, 0], [10, 2], [0, 2], [0, 0]]],
      },
      properties: {},
      source_ref: { format: "json", confidence: 1 },
    },
  ],
  warnings: [],
};

const scenarioCatalog: DemoScenario[] = [
  {
    scenario_id: "c03-single-plan",
    title: "Single-plan baseline review",
    description: "Check one current floor plan.",
    purpose: "Demonstrate single-plan checks.",
    supported_flow: "single_plan",
    profile_version_id: "saferev-demo-illustrative-v1",
    enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
    deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
    layout_a_version_id: null,
    layout_b_version_id: "fixture-c03-b",
    plan_labels: ["B"],
    limitations: "Synthetic plan only; R05, R06, R08, R09, R10 and DXF import are deferred.",
    fixture_files: ["fixtures/layouts/c03_vB.json"],
  },
  {
    scenario_id: "c03-ab-revision",
    title: "A/B revision comparison review",
    description: "Compare earlier plan A against proposed plan B.",
    purpose: "Demonstrate A/B revision comparison.",
    supported_flow: "ab_revision",
    profile_version_id: "saferev-demo-illustrative-v1",
    enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
    deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
    layout_a_version_id: "fixture-c03-a",
    layout_b_version_id: "fixture-c03-b",
    plan_labels: ["A", "B"],
    limitations: "Synthetic pair only; R05, R06, R08, R09, R10 and DXF import are deferred.",
    fixture_files: ["fixtures/layouts/c03_vA.json", "fixtures/layouts/c03_vB.json"],
  },
  {
    scenario_id: "scn-10-regression",
    title: "Corridor fix creates an exit route issue",
    description: "A prepared example of a fix that introduces a new issue.",
    purpose: "Demonstrate regression checking.",
    supported_flow: "single_plan",
    profile_version_id: "saferev-demo-illustrative-v1",
    enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
    deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
    layout_a_version_id: null,
    layout_b_version_id: "fixture-scn10-b",
    plan_labels: ["B"],
    limitations: "Prepared synthetic example only.",
    fixture_files: ["fixtures/layouts/scn10_regression_b.json"],
  },
];

describe("App conditional page intro", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.getScenarios).mockResolvedValue(scenarioCatalog);
    vi.mocked(apiClient.getScenario).mockImplementation(async (scenarioId: string): Promise<DemoScenarioDetail> => {
      const base = scenarioCatalog.find((s) => s.scenario_id === scenarioId);
      if (!base) throw new Error(`Unknown scenario ${scenarioId}`);
      return {
        ...base,
        layout_a:
          base.supported_flow === "ab_revision"
            ? { ...singlePlan, layout_version_id: "fixture-c03-a", version_label: "A" }
            : null,
        layout_b: { ...singlePlan, layout_version_id: "fixture-c03-b", version_label: "B" },
      };
    });
    vi.mocked(apiClient.createProject).mockResolvedValue({
      project_id: "proj-1",
      name: "Floor plan review",
      rule_config: {
        min_plan_extent_m: 1.0,
        max_plan_extent_m: 100.0,
        min_corridor_clearance_m: 1.2,
        critical_width_ratio: 0.75,
        max_travel_distance_m: null,
        max_dead_end_m: null,
        min_door_width_m: null,
        outward_swing_occupancy_threshold: null,
        two_exit_min_occupancy: null,
        two_exit_min_area_m2: null,
        min_exit_remoteness_ratio: null,
        exit_route_buffer_m: 0.0,
        max_equipment_access_distance_by_kind_m: {},
        equipment_path_model_version: null,
      },
    });
    vi.mocked(apiClient.uploadLayout).mockResolvedValue({
      layout_version_id: "single-v1",
      version_label: "B",
      warnings: [],
    });
    vi.mocked(apiClient.getProfiles).mockResolvedValue([
      {
        profile_version_id: "saferev-demo-illustrative-v1",
        name: "SafeRev Demo Illustrative v1",
        version_number: 1,
        rule_config_version: "1.0.0",
        geometry_config_version: "1.0.0",
        jurisdiction: null,
        code_edition: null,
        verification_status: "ILLUSTRATIVE_UNVERIFIED",
        enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
        rule_config: {
          min_plan_extent_m: 1.0,
          max_plan_extent_m: 100.0,
          min_corridor_clearance_m: 1.2,
          critical_width_ratio: 0.75,
          max_travel_distance_m: null,
          max_dead_end_m: null,
          min_door_width_m: null,
          outward_swing_occupancy_threshold: null,
          two_exit_min_occupancy: null,
          two_exit_min_area_m2: null,
          min_exit_remoteness_ratio: null,
          exit_route_buffer_m: 0.0,
          max_equipment_access_distance_by_kind_m: {},
          equipment_path_model_version: null,
        },
        geometry_config: {
          precision_m: 0.001,
          revision_diff_epsilon_m: 0.01,
          door_corridor_snap_tolerance_m: 0.2,
          corridor_max_sample_step_m: 0.25,
          junction_exclusion_radius_m: 0.4,
          width_tolerance_m: 0.01,
          distance_tolerance_m: 0.01,
          min_polygon_area_m2: 0.01,
          repair_area_tolerance_ratio: 0.01,
        },
      },
    ]);
    vi.mocked(apiClient.checkProject).mockResolvedValue({
      status: "COMPLETE",
      layout_version_id: "single-v1",
      findings: [],
      warnings: [],
    });
    vi.mocked(apiClient.runAnalysis).mockResolvedValue({
      run_id: "run-1",
      layout_version_id: "single-v1",
      profile_version_id: "saferev-demo-illustrative-v1",
      outcome: "NO_VIOLATIONS_IN_EVALUATED_CHECKS",
      rule_evaluations: [],
      findings: [],
      warnings: [],
      enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
      deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
    });
    vi.mocked(apiClient.compareProject).mockResolvedValue({
      diff_id: "diff-1",
      layout_a_version_id: "fixture-c03-a",
      layout_b_version_id: "fixture-c03-b",
      changes: [],
      impact_trace: {
        changed_element_ids: [],
        potentially_affected_rules: [],
        full_evaluation_note: "All enabled checks ran on the complete current plan.",
      },
      assessment: {
        run_id: "run-compare-1",
        status: "COMPLETE",
        layout_version_id: "fixture-c03-b",
        profile_version_id: "saferev-demo-illustrative-v1",
        outcome: "NO_VIOLATIONS_IN_EVALUATED_CHECKS",
        rule_evaluations: [],
        findings: [],
        warnings: [],
        enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
        deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
      },
    });
    vi.mocked(apiClient.approveVerification).mockResolvedValue({
      approval_id: "app-1",
      verification_id: "ver-2",
      decision: "APPROVED",
      reviewer_note: "",
      decided_at: "2026-12-08T12:00:00Z",
    });
  });

  it("shows single-plan intro copy instead of 'Compare two floor plans' when one plan is loaded", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    expect(screen.queryByRole("button", { name: /Import plans/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import a DXF drawing/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Inspect and import a DXF/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /New review/i }));

    await waitFor(() => {
      expect(screen.getByRole("option", { name: /SafeRev demonstration settings/i })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Safety check settings/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });

    const file = new File([JSON.stringify(singlePlan)], "single.json", {
      type: "application/json",
    });
    fireEvent.change(screen.getByLabelText(/Choose plan file/i), {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(screen.getByText(/Current plan ready/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Inspect one floor plan, review safety checks, and evaluate suggested fixes in one place\./i)
      ).toBeInTheDocument();
    });
    expect(screen.getByText(/Current plan checked · \d+ checks completed/i)).toBeInTheDocument();
    expect(apiClient.runAnalysis).toHaveBeenCalledWith("single-v1", "saferev-demo-illustrative-v1");
    expect(apiClient.compareProject).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Inspect your plan\./i);
    expect(screen.queryByText(/See what changed\./i)).toBeNull();
    expect(screen.queryByText(/Compare two floor plans/i)).toBeNull();
  });

  it("keeps 'Compare two floor plans' for the A/B comparison flow", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    expect(screen.queryByRole("button", { name: /Import plans/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Import a DXF drawing/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/Inspect and import a DXF/i)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /New review/i }));
    await waitFor(() => {
      expect(screen.getByRole("option", { name: /SafeRev demonstration settings/i })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Safety check settings/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Compare earlier and current plans" }));

    const fileA = new File(
      [JSON.stringify({ ...singlePlan, layout_version_id: "plan-a", version_label: "A" })],
      "a.json",
      { type: "application/json" }
    );
    const fileB = new File(
      [JSON.stringify({ ...singlePlan, layout_version_id: "plan-b", version_label: "B" })],
      "b.json",
      { type: "application/json" }
    );
    fireEvent.change(screen.getByLabelText(/Choose earlier plan/i), {
      target: { files: [fileA] },
    });
    fireEvent.change(screen.getByLabelText(/Choose current plan/i), {
      target: { files: [fileB] },
    });

    await waitFor(() => {
      expect(screen.getByText(/Earlier plan ready/i)).toBeInTheDocument();
      expect(screen.getByText(/Current plan ready/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    await waitFor(() => {
      expect(apiClient.compareProject).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/See what changed\./i);
    expect(
      screen.getByText(/Compare two floor plans, inspect safety checks, and review suggested fixes in one place\./i)
    ).toBeInTheDocument();
  });

  it("calls POST /agnes/runs (not separate propose/verify) with explicit profile and separates human approval", async () => {
    vi.mocked(apiClient.runAnalysis).mockResolvedValueOnce({
      run_id: "analysis-1",
      layout_version_id: "single-v1",
      profile_version_id: "saferev-demo-illustrative-v1",
      outcome: "CRITICAL_EGRESS_VIOLATION",
      rule_evaluations: [],
      findings: [
        {
          finding_id: "f-obst",
          finding_key: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
          rule_id: "R07",
          status: "FAIL",
          severity: "critical",
          affected_elements: ["ROUTE-01", "FURN-012"],
          measured_value: 0,
          required_value: 0,
          unit: "m",
          pinch_point: null,
          evidence_geometry: [],
          evidence_metrics: {},
          explanation: "Obstruction on ROUTE-01.",
          layout_version_id: "single-v1",
        },
      ],
      warnings: [],
      enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
      deferred_rule_ids: ["R05", "R06", "R08", "R09", "R10"],
    });
    vi.mocked(apiClient.runAgnes).mockResolvedValueOnce({
      run_id: "agnes-run-1",
      profile_version_id: "saferev-demo-illustrative-v1",
      objective: "Move cabinet into Room 2",
      total_transport_retries: 2,
      model: "agnes-3.0-flash",
      usage: { total_tokens: 90 },
      cost_status: "free_hackathon_quota",
      stop_reason: null,
      attempts: [
        {
          attempt_number: 1,
          status: "INVALID_PROPOSAL",
          proposal: {
            action: "move_element",
            element_id: "FURN-012",
            dx: 99,
            dy: 0,
            reason: "Out of bounds",
          },
          feedback: "Element leaves layout bounds.",
          transport_retries: 2,
          after_assessment: null,
          verification: null,
        },
        {
          attempt_number: 2,
          status: "RESOLVED",
          proposal: {
            action: "move_element",
            element_id: "FURN-012",
            dx: 3,
            dy: 0,
            reason: "Move cabinet into Room 2",
          },
          feedback: "Resolved EXIT_OBSTRUCTION:ROUTE-01:FURN-012.",
          transport_retries: 0,
          after_assessment: null,
          verification: {
            verification_id: "ver-2",
            status: "RESOLVED",
            target_finding_key: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
            target_subject_id: "ROUTE-01:FURN-012",
            before_fail_keys: ["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"],
            after_fail_keys: [],
            new_fail_keys: [],
            before_indeterminate_keys: [],
            after_indeterminate_keys: [],
            relevant_indeterminate_keys: [],
            indeterminate_keys: [],
            working_copy_version_id: "wc-agnes-2",
            summary: "Resolved EXIT_OBSTRUCTION:ROUTE-01:FURN-012.",
          },
        },
      ],
      result: {
        verification_id: "ver-2",
        proposal_id: "prop-2",
        finding_id: "f-obst",
        iteration: 2,
        profile_version_id: "saferev-demo-illustrative-v1",
        proposal: {
          action: "move_element",
          element_id: "FURN-012",
          dx: 3,
          dy: 0,
          reason: "Move cabinet into Room 2",
        },
        verification: {
          verification_id: "ver-2",
          status: "RESOLVED",
          target_finding_key: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
          target_subject_id: "ROUTE-01:FURN-012",
          before_fail_keys: ["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"],
          after_fail_keys: [],
          new_fail_keys: [],
          before_indeterminate_keys: [],
          after_indeterminate_keys: [],
          relevant_indeterminate_keys: [],
          indeterminate_keys: [],
          working_copy_version_id: "wc-agnes-2",
          summary: "Resolved EXIT_OBSTRUCTION:ROUTE-01:FURN-012.",
        },
        working_copy: {
          ...singlePlan,
          layout_version_id: "wc-agnes-2",
          version_label: "WORKING_COPY",
        },
        before_findings: [],
        after_findings: [],
        before_assessment: null,
        after_assessment: null,
      },
    });

    const fetchSpy = vi.spyOn(globalThis, "fetch");

    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    fireEvent.click(screen.getByRole("button", { name: /New review/i }));
    await waitFor(() => {
      expect(screen.getByRole("option", { name: /SafeRev demonstration settings/i })).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Safety check settings/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });
    const file = new File([JSON.stringify(singlePlan)], "single.json", {
      type: "application/json",
    });
    fireEvent.change(screen.getByLabelText(/Choose plan file/i), {
      target: { files: [file] },
    });
    await waitFor(() => {
      expect(screen.getByText(/Current plan ready/i)).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    await waitFor(() => {
      expect(screen.getByLabelText(/Review objective/i)).toBeInTheDocument();
    });
    fireEvent.change(screen.getByLabelText(/Review objective/i), {
      target: { value: "Move cabinet into Room 2" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Ask Agnes and check the suggestion/i }));

    await waitFor(() => {
      expect(apiClient.runAgnes).toHaveBeenCalledWith({
        layoutVersionId: "single-v1",
        targetFindingKey: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
        objective: "Move cabinet into Room 2",
        profileVersionId: "saferev-demo-illustrative-v1",
      });
    });

    // No separate propose or verify endpoints called; approval stays separate until clicked.
    expect(fetchSpy).not.toHaveBeenCalledWith(expect.stringMatching(/\/propose|\/verify/));
    expect(apiClient.approveVerification).not.toHaveBeenCalled();
    expect(screen.getByText(/Suggestions tried: 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText(/Element leaves layout bounds\./i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /^Approve$/i }));
    await waitFor(() => {
      expect(apiClient.approveVerification).toHaveBeenCalledWith("ver-2", "APPROVED", "");
    });
  });

  it("loads curated scenarios from endpoint and preserves single-plan vs A/B flows", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));

    await waitFor(() => {
      expect(apiClient.getScenarios).toHaveBeenCalledTimes(1);
      expect(screen.getByRole("button", { name: /Open Check a sample plan/i })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: /Open Compare earlier and current plans/i })).toBeInTheDocument();
    });

    // Single-plan scenario must not call compareProject
    fireEvent.click(screen.getByRole("button", { name: /Open Check a sample plan/i }));
    await waitFor(() => {
      expect(apiClient.getScenario).toHaveBeenCalledWith("c03-single-plan");
      expect(apiClient.runAnalysis).toHaveBeenCalledWith(
        expect.any(String),
        "saferev-demo-illustrative-v1"
      );
    });
    expect(apiClient.compareProject).not.toHaveBeenCalled();
    expect(apiClient.createProject).toHaveBeenCalledWith(
      "Single-plan baseline review",
      "saferev-demo-illustrative-v1"
    );

    // Return to scenario chooser and run A/B revision scenario
    vi.clearAllMocks();
    fireEvent.click(screen.getByRole("button", { name: /Sample plans/i }));
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /Open Compare earlier and current plans/i })).toBeInTheDocument();
    });
    fireEvent.click(screen.getByRole("button", { name: /Open Compare earlier and current plans/i }));
    await waitFor(() => {
      expect(apiClient.getScenario).toHaveBeenCalledWith("c03-ab-revision");
      expect(apiClient.compareProject).toHaveBeenCalledTimes(1);
      expect(apiClient.checkProject).not.toHaveBeenCalled();
    });
  });

  it("opens the prepared regression example from inside the single-plan review", async () => {
    render(<App />);
    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Open Check a sample plan/i })).toBeInTheDocument());
    fireEvent.click(screen.getByRole("button", { name: /Open Check a sample plan/i }));

    await waitFor(() => expect(screen.getByRole("button", { name: /Open the prepared example/i })).toBeInTheDocument());
    expect(screen.getByText(/This is a prepared example, not a live Agnes suggestion/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Open the prepared example/i }));
    await waitFor(() => {
      expect(apiClient.getScenario).toHaveBeenLastCalledWith("scn-10-regression");
      expect(screen.getByText("See how a move can create a new issue", { exact: true })).toBeInTheDocument();
    });
  });
});
