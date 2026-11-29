import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError, type VerifyResponse } from "../api/client";
import { VerificationView } from "./VerificationView";

const regressionVerification: VerifyResponse = {
  verification_id: "ver-123",
  proposal_id: "prop-123",
  finding_id: "find-123",
  iteration: 1,
  verification: {
    status: "REGRESSION",
    target_finding_key: "EXIT_OBSTRUCTION:ROUTE-01:FURN-012",
    before_fail_keys: ["EXIT_OBSTRUCTION:ROUTE-01:FURN-012"],
    after_fail_keys: ["EXIT_REACHABILITY:ROOM-01"],
    new_fail_keys: ["EXIT_REACHABILITY:ROOM-01"],
    indeterminate_keys: [],
    working_copy_version_id: "wc-1",
    summary: "New failure introduced on ROOM-01.",
  },
  working_copy: {
    layout_version_id: "wc-1",
    version_label: "WORKING_COPY",
    units: "m",
    bounds: [0, 0, 10, 10],
    elements: [],
    warnings: [],
  } as VerifyResponse["working_copy"],
  before_findings: [],
  after_findings: [],
};

describe("VerificationView", () => {
  it("explains that an out-of-bounds suggestion was rejected without changing the saved plan", () => {
    render(
      <VerificationView
        activeVerification={null}
        history={[]}
        approval={null}
        approveLoading={false}
        proposeLoading={false}
        verifyError={new ApiError(422, "INVALID_PROPOSAL: Element FURN-012 extends outside the declared layout bounds")}
        onReviseWithAgnes={vi.fn()}
        onApproveDecision={vi.fn()}
        onRetryVerify={vi.fn()}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(/put part of an item outside the floor plan/i);
    expect(screen.getByText(/Request another suggestion or revise the plan yourself/i)).toBeInTheDocument();
  });

  it("requires a reviewer note and shows override warning when status is not RESOLVED", () => {
    const onApproveDecision = vi.fn();
    render(
      <VerificationView
        activeVerification={regressionVerification}
        history={[]}
        approval={null}
        approveLoading={false}
        proposeLoading={false}
        verifyError={null}
        onReviseWithAgnes={vi.fn()}
        onApproveDecision={onApproveDecision}
        onRetryVerify={vi.fn()}
      />
    );

    expect(screen.getByText(/This plan still has safety issues/i)).toBeInTheDocument();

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
        history={[]}
        approval={{
          approval_id: "app-1",
          verification_id: "ver-123",
          decision: "APPROVED",
          reviewer_note: "Override justified",
          decided_at: "2026-11-29T12:00:00Z",
        }}
        approveLoading={false}
        proposeLoading={false}
        verifyError={null}
        onReviseWithAgnes={vi.fn()}
        onApproveDecision={vi.fn()}
        onRetryVerify={vi.fn()}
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
