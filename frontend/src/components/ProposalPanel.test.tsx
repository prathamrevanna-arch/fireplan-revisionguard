import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { AgnesRunResponse, RuleFinding } from "@shared/schema";
import { ApiError } from "../api/client";
import { ProposalPanel } from "./ProposalPanel";

const finding: RuleFinding = {
  finding_id: "finding-1",
  finding_key: "CORRIDOR_CLEARANCE:CORR-01",
  rule_id: "CORRIDOR_CLEARANCE",
  status: "FAIL",
  severity: "HIGH",
  affected_elements: ["CORR-01", "FURN-012"],
  measured_value: 0,
  required_value: 1.2,
  unit: "m",
  pinch_point: null,
  evidence_geometry: [],
  evidence_metrics: {},
  explanation: "Corridor clearance is below the minimum.",
  layout_version_id: "layout-b",
};

function makeRun(overrides: Partial<AgnesRunResponse> = {}): AgnesRunResponse {
  return {
    run_id: "run-1",
    profile_version_id: "saferev-demo-illustrative-v1",
    objective: "Clear the corridor",
    total_transport_retries: 1,
    model: "agnes-3.0-flash",
    usage: { total_tokens: 120 },
    cost_status: "free_hackathon_quota",
    stop_reason: null,
    attempts: [
      {
        attempt_number: 1,
        status: "INVALID_PROPOSAL",
        proposal: {
          action: "move_element",
          element_id: "FURN-012",
          dx: 50,
          dy: 0,
          reason: "Move out of corridor",
        },
        feedback: "Element moves outside layout bounds.",
        transport_retries: 1,
        after_assessment: null,
        verification: null,
      },
      {
        attempt_number: 2,
        status: "RESOLVED",
        proposal: {
          action: "move_element",
          element_id: "FURN-012",
          dx: 0,
          dy: -1.5,
          reason: "Move into Room 2",
        },
        feedback: "Target finding resolved across all 5 enabled rules.",
        transport_retries: 0,
        after_assessment: {
          layout_version_id: "wc-2",
          profile_version_id: "saferev-demo-illustrative-v1",
          outcome: "NO_VIOLATIONS_IN_EVALUATED_CHECKS",
          rule_evaluations: [],
          findings: [],
          warnings: [],
        },
        verification: {
          verification_id: "ver-2",
          status: "RESOLVED",
          target_finding_key: finding.finding_key,
          target_subject_id: "CORR-01",
          before_fail_keys: [finding.finding_key],
          after_fail_keys: [],
          new_fail_keys: [],
          before_indeterminate_keys: [],
          after_indeterminate_keys: [],
          relevant_indeterminate_keys: [],
          indeterminate_keys: [],
          working_copy_version_id: "wc-2",
          summary: "Target finding resolved across all 5 enabled rules.",
        },
      },
    ],
    result: {
      verification_id: "ver-2",
      proposal_id: "prop-2",
      finding_id: finding.finding_id,
      iteration: 2,
      profile_version_id: "saferev-demo-illustrative-v1",
      proposal: {
        action: "move_element",
        element_id: "FURN-012",
        dx: 0,
        dy: -1.5,
        reason: "Move into Room 2",
      },
      verification: {
        verification_id: "ver-2",
        status: "RESOLVED",
        target_finding_key: finding.finding_key,
        target_subject_id: "CORR-01",
        before_fail_keys: [finding.finding_key],
        after_fail_keys: [],
        new_fail_keys: [],
        before_indeterminate_keys: [],
        after_indeterminate_keys: [],
        relevant_indeterminate_keys: [],
        indeterminate_keys: [],
        working_copy_version_id: "wc-2",
        summary: "Target finding resolved across all 5 enabled rules.",
      },
      working_copy: {
        layout_version_id: "wc-2",
        version_label: "WORKING_COPY",
        units: "m",
        source_units: "m",
        unit_resolution_status: "DECLARED",
        transform: {
          scale_factor_to_m: 1.0,
          origin_offset_m: [0, 0],
          rotation_deg: 0,
          is_mirrored: false,
        },
        bounds: [0, 0, 14, 4],
        elements: [],
        warnings: [],
      },
      before_findings: [],
      after_findings: [],
      before_assessment: null,
      after_assessment: null,
    },
    ...overrides,
  };
}

describe("ProposalPanel server-owned Agnes run flow", () => {
  it("explains how to configure Agnes when the API key is missing and supports retry on transient error", () => {
    const onRunAgnes = vi.fn();
    const onClearError = vi.fn();
    render(
      <ProposalPanel
        selectedFinding={finding}
        objective="Clear the corridor"
        activeRun={null}
        runLoading={false}
        error={new ApiError(504, "AGNES_API_KEY is not configured; cannot call Agnes 3.0 Flash.", true)}
        onObjectiveChange={vi.fn()}
        onRunAgnes={onRunAgnes}
        onClearError={onClearError}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/Add your Agnes API key to the repository's \.env file/i);
    fireEvent.click(screen.getByRole("button", { name: /^Retry$/i }));
    expect(onClearError).toHaveBeenCalledTimes(1);
    expect(onRunAgnes).toHaveBeenCalledTimes(1);
  });

  it("uses a single Agnes run trigger without any separate manual verify button", () => {
    const onRunAgnes = vi.fn();
    render(
      <ProposalPanel
        selectedFinding={finding}
        objective="Clear the corridor"
        activeRun={null}
        runLoading={false}
        error={null}
        onObjectiveChange={vi.fn()}
        onRunAgnes={onRunAgnes}
        onClearError={vi.fn()}
      />
    );

    expect(screen.queryByRole("button", { name: /Check this suggestion/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Ask Agnes and check the suggestion/i }));
    expect(onRunAgnes).toHaveBeenCalledTimes(1);
  });

  it("disables running Agnes when the review objective is blank", () => {
    render(
      <ProposalPanel
        selectedFinding={finding}
        objective="   "
        activeRun={null}
        runLoading={false}
        error={null}
        onObjectiveChange={vi.fn()}
        onRunAgnes={vi.fn()}
        onClearError={vi.fn()}
      />
    );

    expect(screen.getByRole("button", { name: /Describe the change you want/i })).toBeDisabled();
  });

  it("displays the suggestion, outcome, and human-readable feedback", () => {
    render(
      <ProposalPanel
        selectedFinding={finding}
        objective="Clear the corridor"
        activeRun={makeRun()}
        runLoading={false}
        error={null}
        onObjectiveChange={vi.fn()}
        onRunAgnes={vi.fn()}
        onClearError={vi.fn()}
      />
    );

    expect(screen.getByText(/Suggestions tried: 2 of 3/i)).toBeInTheDocument();
    expect(screen.getByText("Move it 1.50 m down")).toBeInTheDocument();
    expect(screen.getByText(/Element moves outside layout bounds\./i)).toBeInTheDocument();
    expect(screen.getByText(/SafeRev could not check this suggestion\. Your original plan was not changed\./i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Issue cleared/i })).toBeDisabled();
  });

  it("shows stop reason when Agnes stops for manual redesign without a candidate", () => {
    render(
      <ProposalPanel
        selectedFinding={finding}
        objective="Clear the corridor"
        activeRun={makeRun({
          result: null,
          total_transport_retries: 0,
          stop_reason: "MANUAL_REDESIGN_REQUIRED: Corridor cannot accommodate relocation.",
          attempts: [
            {
              attempt_number: 1,
              status: "MANUAL_REDESIGN_REQUIRED",
              proposal: {
                action: "flag_for_manual_redesign",
                element_id: "FURN-012",
                reason: "Corridor cannot accommodate relocation.",
              },
              feedback: "Corridor cannot accommodate relocation.",
              transport_retries: 0,
              after_assessment: null,
              verification: null,
            },
          ],
        })}
        runLoading={false}
        error={null}
        onObjectiveChange={vi.fn()}
        onRunAgnes={vi.fn()}
        onClearError={vi.fn()}
      />
    );

    expect(screen.getByRole("status")).toHaveTextContent(/This needs a designer/i);
    expect(screen.getByRole("status")).toHaveTextContent(/A designer should review this plan/i);
    expect(screen.queryByRole("button", { name: /Check this suggestion/i })).not.toBeInTheDocument();
  });
});
