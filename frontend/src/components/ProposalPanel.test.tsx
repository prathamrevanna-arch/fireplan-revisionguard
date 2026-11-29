import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { RuleFinding } from "@shared/schema";
import type { ProposeResponse } from "../api/client";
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
  explanation: "Corridor clearance is below the minimum.",
  layout_version_id: "layout-b",
};

function proposal(action: ProposeResponse["proposal"]["action"]): ProposeResponse {
  return {
    proposal_id: "proposal-1",
    finding_id: finding.finding_id,
    iteration: 1,
    proposal: {
      action,
      element_id: "FURN-012",
      dx: action === "move_element" ? 0.5 : null,
      dy: action === "move_element" ? 0 : null,
      reason: "Test proposal",
    },
    model: "agnes-3.0-flash",
    usage: {},
    cost_status: "free_hackathon_quota",
  };
}

function renderPanel(activeProposal: ProposeResponse) {
  return render(
    <ProposalPanel
      selectedFinding={finding}
      activeProposal={activeProposal}
      activeVerification={null}
      proposeLoading={false}
      verifyLoading={false}
      error={null}
      onRequestProposal={vi.fn()}
      onVerifyProposal={vi.fn()}
      onClearError={vi.fn()}
    />
  );
}

describe("ProposalPanel iteration flow", () => {
  it("requires verification before requesting a replacement for a geometric proposal", () => {
    renderPanel(proposal("move_element"));

    expect(screen.getByRole("button", { name: /Verify with Deterministic Engine/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Verify this proposal before revising/i })).toBeDisabled();
  });

  it("shows manual redesign guidance and does not offer meaningless verification", () => {
    renderPanel(proposal("flag_for_manual_redesign"));

    expect(screen.getByRole("status")).toHaveTextContent(/Manual redesign required/i);
    expect(screen.queryByRole("button", { name: /Verify with Deterministic Engine/i })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Request Revised Proposal/i })).toBeEnabled();
  });

  it("stops proposal requests after the third attempted iteration", () => {
    const third = proposal("move_element");
    third.iteration = 3;
    renderPanel(third);

    expect(screen.getByRole("button", { name: /Iteration limit reached \(3\/3\)/i })).toBeDisabled();
  });
});
