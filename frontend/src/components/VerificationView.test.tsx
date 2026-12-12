import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type VerifyResponse } from "../api/client";
import { VerificationView } from "./VerificationView";

const regressionVerification: VerifyResponse = {
  verification_id: "ver-123",
  proposal_id: "prop-123",
  finding_id: "find-123",
  iteration: 1,
  profile_version_id: "saferev-demo-illustrative-v1",
  proposal: {
    action: "move_element",
    element_id: "FURN-012",
    dx: -4,
    dy: 0,
    reason: "Move away from route",
  },
  verification: {
    verification_id: "ver-123",
    status: "REGRESSION",
    target_finding_key: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
    target_subject_id: "ROUTE-01:FURN-012",
    before_fail_keys: ["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"],
    after_fail_keys: ["EXIT_REACHABILITY:ROOM-01"],
    new_fail_keys: ["EXIT_REACHABILITY:ROOM-01"],
    before_indeterminate_keys: [],
    after_indeterminate_keys: [],
    relevant_indeterminate_keys: [],
    indeterminate_keys: [],
    working_copy_version_id: "wc-1",
    summary: "New failure introduced on ROOM-01.",
  },
  working_copy: {
    layout_version_id: "wc-1",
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
    bounds: [0, 0, 10, 10],
    elements: [],
    warnings: [],
  },
  before_findings: [],
  after_findings: [],
  before_assessment: null,
  after_assessment: null,
};

describe("VerificationView", () => {
  it("explains an error or stopped run without changing the saved plan", () => {
    render(
      <VerificationView
        activeVerification={null}
        attempts={[]}
        stopReason={null}
        approval={null}
        approveLoading={false}
        runLoading={false}
        runError={new ApiError(422, "INVALID_PROPOSAL: Element FURN-012 extends outside the declared layout bounds")}
        onRunAgnes={vi.fn()}
        onApproveDecision={vi.fn()}
        onRetryRun={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/put part of an item outside the floor plan/i);
    expect(screen.getByText(/Adjust the objective or revise the plan yourself/i)).toBeInTheDocument();
  });

  it("requires a reviewer note and shows override warning when status is not RESOLVED", () => {
    const onApproveDecision = vi.fn();
    render(
      <VerificationView
        activeVerification={regressionVerification}
        attempts={[
          {
            attempt_number: 1,
            status: "REGRESSION",
            proposal: regressionVerification.proposal,
            feedback: "New failure introduced on ROOM-01.",
            transport_retries: 2,
            after_assessment: null,
            verification: regressionVerification.verification,
          },
        ]}
        stopReason="REGRESSION: New failure introduced on ROOM-01."
        approval={null}
        approveLoading={false}
        runLoading={false}
        runError={null}
        onRunAgnes={vi.fn()}
        onApproveDecision={onApproveDecision}
        onRetryRun={vi.fn()}
      />
    );

    expect(screen.getByText(/This plan still has safety issues/i)).toBeInTheDocument();
    expect(screen.getByText(/Suggestion 1 of 3/i)).toBeInTheDocument();

    const approveBtn = screen.getByRole("button", { name: /Approve despite issues/i });
    expect(approveBtn).toBeDisabled();

    const noteInput = screen.getByPlaceholderText(/Explain why you are approving while issues remain/i);
    fireEvent.change(noteInput, { target: { value: "Temporary bypass approved" } });

    expect(approveBtn).not.toBeDisabled();
    fireEvent.click(approveBtn);
    expect(onApproveDecision).toHaveBeenCalledWith("APPROVED", "Temporary bypass approved");
  });

  it("displays override badge and warning instead of green pass after override approval", () => {
    render(
      <VerificationView
        activeVerification={regressionVerification}
        attempts={[]}
        stopReason={null}
        approval={{
          approval_id: "app-1",
          verification_id: "ver-123",
          decision: "APPROVED",
          reviewer_note: "Override justified",
          decided_at: "2026-11-29T12:00:00Z",
        }}
        approveLoading={false}
        runLoading={false}
        runError={null}
        onRunAgnes={vi.fn()}
        onApproveDecision={vi.fn()}
        onRetryRun={vi.fn()}
      />
    );

    expect(
      screen.getByText(/Approved with issues noted/i)
    ).toBeInTheDocument();
    expect(
      screen.getByText(/This decision does not clear the safety issues/i)
    ).toBeInTheDocument();
  });
});
