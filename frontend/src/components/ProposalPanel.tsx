import type { AgnesRunResponse, ProposalAction, RuleFinding } from "@shared/schema";
import type { ApiError } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { elementLabel, findingCopy, findingKeyLabel, findingTitle, readableError } from "../utils/presentation";

export interface ProposalPanelProps {
  selectedFinding: RuleFinding | null;
  objective: string;
  activeRun: AgnesRunResponse | null;
  runLoading: boolean;
  error: ApiError | null;
  onObjectiveChange: (value: string) => void;
  onRunAgnes: () => void;
  onRunSeededDemo?: () => void;
  showSeededRegressionDemo?: boolean;
  onClearError: () => void;
}

function formatActionParams(proposal: ProposalAction): string {
  switch (proposal.action) {
    case "move_element": {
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
    case "remove_element":
      return "Remove this movable item";
    case "flag_for_manual_redesign":
      return "Ask a designer to revise the plan";
  }
}

function actionLabel(action: ProposalAction["action"]): string {
  const labels: Record<ProposalAction["action"], string> = {
    move_element: "Move an item",
    rotate_element: "Turn an item",
    remove_element: "Remove an item",
    flag_for_manual_redesign: "Designer review needed",
  };
  return labels[action];
}

function attemptStatusLabel(status: string): string {
  const labels: Record<string, string> = {
    RESOLVED: "Issue cleared",
    PARTIALLY_RESOLVED: "Improved, but still needs attention",
    UNRESOLVED: "Issue remains",
    REGRESSION: "Created a new issue",
    INDETERMINATE: "Could not confirm the result",
    INVALID_PROPOSAL: "Suggestion could not be used",
    MANUAL_REDESIGN_REQUIRED: "Designer review needed",
    PROVIDER_ERROR: "Agnes could not respond",
  };
  return labels[status] ?? "Needs review";
}

function readableAttemptFeedback(feedback: string): string {
  const prefix = "New failing finding(s) introduced:";
  if (feedback.startsWith(prefix)) {
    return `This suggestion introduced a new issue: ${findingKeyLabel(feedback.slice(prefix.length).trim())}.`;
  }
  return readableError(feedback);
}

function readableStopReason(reason: string): string {
  const prefix = "MANUAL_REDESIGN_REQUIRED:";
  if (reason.startsWith(prefix)) {
    return `A designer should review this plan. ${reason.slice(prefix.length).trim()}`;
  }
  return readableError(reason);
}

export function ProposalPanel({
  selectedFinding,
  objective,
  activeRun,
  runLoading,
  error,
  onObjectiveChange,
  onRunAgnes,
  onRunSeededDemo,
  showSeededRegressionDemo = false,
  onClearError,
}: ProposalPanelProps) {
  const bestCandidate = activeRun?.result ?? null;
  const bestProposal = bestCandidate?.proposal ?? null;
  const lastProposal =
    bestProposal ??
    [...(activeRun?.attempts ?? [])].reverse().find((a) => a.proposal !== null)?.proposal ??
    null;
  const isManualRedesign =
    activeRun?.stop_reason?.includes("MANUAL_REDESIGN_REQUIRED") ||
    lastProposal?.action === "flag_for_manual_redesign";
  const targetAlreadyResolved = bestCandidate?.verification.status === "RESOLVED";

  return (
    <section className="rg-panel" aria-label="Suggested change">
      <div className="rg-panel-header">
        <div>
          <p className="eyebrow">AGNES SUGGESTION</p>
          <h2>Ask Agnes for a verified fix</h2>
        </div>
        {activeRun && (
          <span className="rg-mono-meta">
            Suggestions tried: {activeRun.attempts.length} of 3
          </span>
        )}
      </div>

      <div className="rg-panel-body">
        {!selectedFinding ? (
          <p className="rg-muted-note">
            Select a safety issue. Agnes suggests a change, then SafeRev checks whether it helps without creating another issue.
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

            <label className="dxf-field">
              <span>Review objective</span>
              <input
                type="text"
                aria-label="Review objective"
                value={objective}
                onChange={(e) => onObjectiveChange(e.target.value)}
                placeholder="What would you like Agnes to change?"
              />
            </label>

            {error && (
              <div role="alert" className="rg-alert rg-alert-error">
                <div className="rg-alert-title">We couldn’t run Agnes</div>
                <p>{readableError(error.detail)}</p>
                <div className="rg-alert-actions">
                  {error.retryable && (
                    <button
                      type="button"
                      className="secondary-button"
                      onClick={() => {
                        onClearError();
                        onRunAgnes();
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
              disabled={runLoading || targetAlreadyResolved || selectedFinding.status !== "FAIL" || !objective.trim()}
              onClick={onRunAgnes}
            >
              {runLoading
                ? "Asking Agnes and checking the plan…"
                : targetAlreadyResolved
                ? "Issue cleared"
                : selectedFinding.status !== "FAIL"
                ? "Choose an issue that needs attention"
                : !objective.trim()
                ? "Describe the change you want"
                : activeRun
                ? "Run Agnes again"
                : "Ask Agnes and check the suggestion"}
            </button>

            {showSeededRegressionDemo &&
              selectedFinding.finding_key === "CORRIDOR_CLEARANCE:CORR-A" && (
                <button
                  type="button"
                  className="secondary-button rg-full-width"
                  disabled={runLoading}
                  onClick={onRunSeededDemo}
                >
                  See how one fix can create another issue
                </button>
              )}

            {activeRun?.stop_reason && !bestCandidate && (
              <div role="status" className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  {isManualRedesign ? "This needs a designer" : "Agnes couldn’t suggest a suitable change"}
                </div>
                <p>{readableStopReason(activeRun.stop_reason)}</p>
              </div>
            )}

            {bestCandidate && bestProposal && (
              <div className="rg-subcard">
                {activeRun?.seeded_demo && (
                  <p className="rg-muted-note"><strong>Prepared example:</strong> this shows how one change can fix an issue but create another. It is not a live Agnes suggestion.</p>
                )}
                <div className="rg-row-between">
                  <StatusBadge status={bestCandidate.verification.status} />
                </div>

                <dl className="rg-kv-list">
                  <div>
                    <dt>Suggested change</dt>
                    <dd>{actionLabel(bestProposal.action)}</dd>
                  </div>
                  <div>
                    <dt>Plan item</dt>
                    <dd>{elementLabel(bestProposal.element_id)}</dd>
                  </div>
                  <div>
                    <dt>Parameters</dt>
                    <dd>{formatActionParams(bestProposal)}</dd>
                  </div>
                </dl>

                {bestProposal.reason && (
                  <p className="rg-body-copy">
                    <strong>Why this may help:</strong>{" "}
                    {bestProposal.reason.replace(/\b(?:DOOR|CORR|ROOM|EXIT|ROUTE|FURN|EQUIP|WALL)-\d+\b/gi, (id) =>
                      elementLabel(id)
                    )}
                  </p>
                )}
              </div>
            )}

            {activeRun && activeRun.attempts.length > 0 && (
              <div className="rg-history">
                <p className="eyebrow">Suggestion history</p>
                <ul className="rg-history-list">
                  {activeRun.attempts.map((attempt) => (
                    <li key={attempt.attempt_number} className="rg-subcard">
                      <div className="rg-row-between">
                        <span className="rg-mono-key">Suggestion {attempt.attempt_number} of 3</span>
                        <span className="rg-mono-meta">{attemptStatusLabel(attempt.status)}</span>
                      </div>
                      {attempt.feedback && <p className="rg-body-copy">{readableAttemptFeedback(attempt.feedback)}</p>}
                      {attempt.after_assessment === null && (
                        <p className="rg-muted-note">SafeRev could not check this suggestion. Your original plan was not changed.</p>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </>
        )}
      </div>
    </section>
  );
}
