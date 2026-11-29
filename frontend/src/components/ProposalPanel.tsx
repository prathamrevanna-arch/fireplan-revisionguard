import type { RuleFinding } from "@shared/schema";
import type { ApiError, ProposeResponse, VerifyResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { elementLabel, findingCopy, findingTitle, readableError } from "../utils/presentation";

export interface ProposalPanelProps {
  selectedFinding: RuleFinding | null;
  activeProposal: ProposeResponse | null;
  activeVerification: VerifyResponse | null;
  proposeLoading: boolean;
  verifyLoading: boolean;
  rejectedProposal: boolean;
  error: ApiError | null;
  onRequestProposal: () => void;
  onVerifyProposal: () => void;
  onClearError: () => void;
}

function formatActionParams(proposal: ProposeResponse["proposal"]): string {
  switch (proposal.action) {
    case "move_element":
      {
        const dx = proposal.dx ?? 0;
        const dy = proposal.dy ?? 0;
        const directions = [
          Math.abs(dx) > 1e-4 ? `${Math.abs(dx).toFixed(2)} m ${dx > 0 ? "right" : "left"}` : "",
          Math.abs(dy) > 1e-4 ? `${Math.abs(dy).toFixed(2)} m ${dy > 0 ? "up" : "down"}` : "",
        ].filter(Boolean);
        return `Move it ${directions.join(" and ") || "a small distance"}`;
      }
    case "rotate_element":
      return `Turn it ${(proposal.angle_deg ?? 0).toFixed(1)}°`;
    case "widen_opening":
      return `Set the opening to ${((proposal.target_width_m ?? 0)).toFixed(2)} m wide`;
    case "remove_element":
      return "Remove this movable item";
    case "flag_for_manual_redesign":
      return "Ask a designer to revise the plan";
  }
}

function actionLabel(action: ProposeResponse["proposal"]["action"]): string {
  const labels: Record<ProposeResponse["proposal"]["action"], string> = {
    move_element: "Move an item",
    rotate_element: "Turn an item",
    widen_opening: "Widen an opening",
    remove_element: "Remove an item",
    flag_for_manual_redesign: "Designer review needed",
  };
  return labels[action];
}

export function ProposalPanel({
  selectedFinding,
  activeProposal,
  activeVerification,
  proposeLoading,
  verifyLoading,
  rejectedProposal,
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
    activeProposal !== null && !isVerifiedForActive && !isManualRedesign && !rejectedProposal;
  const iterationLimitReached =
    (activeProposal !== null && activeProposal.iteration >= 3) ||
    (activeVerification !== null && activeVerification.iteration >= 3);

  return (
    <section className="rg-panel" aria-label="Suggested change">
      <div className="rg-panel-header">
        <div>
          <p className="eyebrow">AI-ASSISTED OPTION</p>
          <h2>Ask for a fix</h2>
        </div>
        {activeProposal && (
          <span className="rg-mono-meta">Suggestion {activeProposal.iteration} of 3</span>
        )}
      </div>

      <div className="rg-panel-body">
        {!selectedFinding ? (
          <p className="rg-muted-note">
            Choose a safety issue first. We’ll ask the AI for a possible change, then check it separately.
          </p>
        ) : (
          <>
            <div className="rg-subcard">
              <div className="rg-row-between">
                <strong className="selected-issue-title">{findingTitle(selectedFinding)}</strong>
                <StatusBadge status={selectedFinding.status} />
              </div>
              <p className="rg-body-copy">{findingCopy(selectedFinding)}</p>
            </div>

            {error && (
              <div role="alert" className="rg-alert rg-alert-error">
                <div className="rg-alert-title">
                  We couldn’t get a suggestion
                </div>
                <p>{readableError(error.detail)}</p>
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
                    Close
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
                ? "Three suggestions tried"
                : proposeLoading
                ? "Getting a suggestion…"
                : rejectedProposal
                ? "Ask for a safer suggestion"
                : proposalNeedsVerification
                ? "Verify this proposal before revising"
                : targetAlreadyResolved
                ? "Issue cleared"
                : activeProposal
                ? "Ask for another suggestion"
                : "Suggest a fix"}
            </button>

            {activeProposal && (
              <div className={isVerifiedForActive ? "rg-subcard" : "rg-ai-unverified"}>
                <div className="rg-row-between">
                  {!isVerifiedForActive ? (
                    <StatusBadge status="AI_UNVERIFIED" />
                  ) : (
                    <span className="rg-mono-meta">Checked against the rules</span>
                  )}
                  <span className="rg-mono-meta">
            AI suggestion · check before approval
                  </span>
                </div>

                <dl className="rg-kv-list">
                  <div>
                    <dt>Suggested change</dt>
                    <dd>{actionLabel(activeProposal.proposal.action)}</dd>
                  </div>
                  <div>
                    <dt>Plan item</dt>
                    <dd>{elementLabel(activeProposal.proposal.element_id)}</dd>
                  </div>
                  <div>
                    <dt>Parameters</dt>
                    <dd>{formatActionParams(activeProposal.proposal)}</dd>
                  </div>
                </dl>

                {activeProposal.proposal.reason && (
                  <p className="rg-body-copy">
                      <strong>Why this may help:</strong> {activeProposal.proposal.reason.replace(/\b(?:DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-\d+\b/gi, (id) => elementLabel(id))}
                  </p>
                )}

                {isManualRedesign && (
                  <div role="status" className="rg-alert rg-alert-warn">
                    <div className="rg-alert-title">This needs a designer</div>
                    <p>
                      The AI could not suggest a change the safety checks can apply. Ask again or update the plan yourself.
                    </p>
                  </div>
                )}

                {rejectedProposal && (
                  <p className="rg-muted-note">
                    This suggestion was rejected and was not applied. Request a safer one below.
                  </p>
                )}

                {!isVerifiedForActive && !isManualRedesign && !rejectedProposal && (
                  <button
                    type="button"
                    className="rg-verify-button rg-full-width"
                    disabled={verifyLoading || proposeLoading}
                    onClick={onVerifyProposal}
                  >
                      {verifyLoading
                      ? "Checking the change…"
                      : "Check this suggestion"}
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
