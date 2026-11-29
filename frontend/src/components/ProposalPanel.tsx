import type { RuleFinding } from "@shared/schema";
import type { ApiError, ProposeResponse, VerifyResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";

export interface ProposalPanelProps {
  selectedFinding: RuleFinding | null;
  activeProposal: ProposeResponse | null;
  activeVerification: VerifyResponse | null;
  proposeLoading: boolean;
  verifyLoading: boolean;
  error: ApiError | null;
  onRequestProposal: () => void;
  onVerifyProposal: () => void;
  onClearError: () => void;
}

function formatActionParams(proposal: ProposeResponse["proposal"]): string {
  switch (proposal.action) {
    case "move_element":
      return `dx = ${(proposal.dx ?? 0).toFixed(3)} m, dy = ${(proposal.dy ?? 0).toFixed(3)} m`;
    case "rotate_element":
      return `angle = ${(proposal.angle_deg ?? 0).toFixed(1)}°`;
    case "widen_opening":
      return `target_width = ${(proposal.target_width_m ?? 0).toFixed(3)} m`;
    case "remove_element":
      return "remove movable element";
    case "flag_for_manual_redesign":
      return "manual redesign required";
  }
}

export function ProposalPanel({
  selectedFinding,
  activeProposal,
  activeVerification,
  proposeLoading,
  verifyLoading,
  error,
  onRequestProposal,
  onVerifyProposal,
  onClearError,
}: ProposalPanelProps) {
  const isVerifiedForActive =
    activeProposal !== null &&
    activeVerification !== null &&
    activeVerification.proposal_id === activeProposal.proposal_id;
  const isManualRedesign =
    activeProposal?.proposal.action === "flag_for_manual_redesign";
  const targetAlreadyResolved =
    isVerifiedForActive && activeVerification?.verification.status === "RESOLVED";
  const proposalNeedsVerification =
    activeProposal !== null && !isVerifiedForActive && !isManualRedesign;
  const iterationLimitReached =
    (activeProposal !== null && activeProposal.iteration >= 3) ||
    (activeVerification !== null && activeVerification.iteration >= 3);

  return (
    <section className="rg-panel" aria-label="AI Proposal Generator">
      <div className="rg-panel-header">
        <div>
          <p className="eyebrow">Step 1 · Agnes 3.0 Flash</p>
          <h2>AI Proposal</h2>
        </div>
        {activeProposal && (
          <span className="rg-mono-meta">Iter {activeProposal.iteration}/3</span>
        )}
      </div>

      <div className="rg-panel-body">
        {!selectedFinding ? (
          <p className="rg-muted-note">
            Select a finding from the Rule Findings list below to request a fix proposal from Agnes.
          </p>
        ) : (
          <>
            <div className="rg-subcard">
              <div className="rg-row-between">
                <span className="rg-mono-key">{selectedFinding.finding_key}</span>
                <StatusBadge status={selectedFinding.status} />
              </div>
              <p className="rg-body-copy">{selectedFinding.explanation}</p>
            </div>

            {error && (
              <div role="alert" className="rg-alert rg-alert-error">
                <div className="rg-alert-title">
                  Request Failed (HTTP {error.status || "Network"})
                </div>
                <p>{error.detail}</p>
                <div className="rg-alert-actions">
                  {error.retryable && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        onClearError();
                        onRequestProposal();
                      }}
                    >
                      Retry
                    </button>
                  )}
                  <button type="button" className="rg-link-button" onClick={onClearError}>
                    Dismiss
                  </button>
                </div>
              </div>
            )}

            <button
              type="button"
              className="primary-button rg-full-width"
              disabled={
                proposeLoading ||
                verifyLoading ||
                iterationLimitReached ||
                proposalNeedsVerification ||
                targetAlreadyResolved
              }
              onClick={onRequestProposal}
            >
              {iterationLimitReached
                ? "Iteration limit reached (3/3)"
                : proposalNeedsVerification
                ? "Verify this proposal before revising"
                : targetAlreadyResolved
                ? "Finding resolved — no further proposal needed"
                : proposeLoading
                ? "Requesting Proposal from Agnes…"
                : activeProposal
                ? "Request Revised Proposal"
                : "Propose Fix with Agnes"}
            </button>

            {activeProposal && (
              <div className={isVerifiedForActive ? "rg-subcard" : "rg-ai-unverified"}>
                <div className="rg-row-between">
                  {!isVerifiedForActive ? (
                    <StatusBadge status="AI_UNVERIFIED" />
                  ) : (
                    <span className="rg-mono-meta">Proposal Evaluated</span>
                  )}
                  <span className="rg-mono-meta">
                    {activeProposal.model} · {activeProposal.cost_status}
                  </span>
                </div>

                <dl className="rg-kv-list">
                  <div>
                    <dt>Action</dt>
                    <dd>{activeProposal.proposal.action}</dd>
                  </div>
                  <div>
                    <dt>Target Element</dt>
                    <dd>{activeProposal.proposal.element_id}</dd>
                  </div>
                  <div>
                    <dt>Parameters</dt>
                    <dd>{formatActionParams(activeProposal.proposal)}</dd>
                  </div>
                </dl>

                {activeProposal.proposal.reason && (
                  <p className="rg-body-copy">
                    <strong>Rationale:</strong> {activeProposal.proposal.reason}
                  </p>
                )}

                {isManualRedesign && (
                  <div role="status" className="rg-alert rg-alert-warn">
                    <div className="rg-alert-title">Manual redesign required</div>
                    <p>
                      Agnes did not provide a geometric change. This action cannot be verified by the
                      deterministic engine. Request another proposal or revise the plan manually.
                    </p>
                  </div>
                )}

                {!isVerifiedForActive && !isManualRedesign && (
                  <button
                    type="button"
                    className="rg-verify-button rg-full-width"
                    disabled={verifyLoading || proposeLoading}
                    onClick={onVerifyProposal}
                  >
                    {verifyLoading
                      ? "Running Deterministic Verification…"
                      : "Verify with Deterministic Engine"}
                  </button>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
