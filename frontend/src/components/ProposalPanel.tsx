import type { AgnesRunResponse, ProposalAction, RuleFinding } from "@shared/schema";
import type { ApiError } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { elementLabel, findingCopy, findingTitle, readableError } from "../utils/presentation";

export interface ProposalPanelProps {
  selectedFinding: RuleFinding | null;
  objective: string;
  activeRun: AgnesRunResponse | null;
  runLoading: boolean;
  error: ApiError | null;
  onObjectiveChange: (value: string) => void;
  onRunAgnes: () => void;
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

export function ProposalPanel({
  selectedFinding,
  objective,
  activeRun,
  runLoading,
  error,
  onObjectiveChange,
  onRunAgnes,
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
          <p className="eyebrow">AI-ASSISTED OPTION</p>
          <h2>Ask Agnes for a verified fix</h2>
        </div>
        {activeRun && (
          <span className="rg-mono-meta">
            Proposal attempts: {activeRun.attempts.length} of 3 · Transport retries: {activeRun.total_transport_retries}
          </span>
        )}
      </div>

      <div className="rg-panel-body">
        {!selectedFinding ? (
          <p className="rg-muted-note">
            Choose a safety issue first. Agnes proposes a bounded edit and the server verifies all five enabled rules automatically.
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
                placeholder="Describe the change goal for Agnes…"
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
              disabled={runLoading || targetAlreadyResolved || !objective.trim()}
              onClick={onRunAgnes}
            >
              {runLoading
                ? "Running Agnes & 5-rule verification…"
                : targetAlreadyResolved
                ? "Issue cleared"
                : !objective.trim()
                ? "Enter an objective to run Agnes"
                : activeRun
                ? "Run Agnes again"
                : "Suggest & verify fix"}
            </button>

            {activeRun?.stop_reason && !bestCandidate && (
              <div role="status" className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  {isManualRedesign ? "This needs a designer" : "Agnes stopped without a candidate"}
                </div>
                <p>{activeRun.stop_reason}</p>
              </div>
            )}

            {bestCandidate && bestProposal && (
              <div className="rg-subcard">
                <div className="rg-row-between">
                  <StatusBadge status={bestCandidate.verification.status} />
                  <span className="rg-mono-meta">
                    Best candidate · profile {bestCandidate.profile_version_id}
                  </span>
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
                <p className="eyebrow">
                  SERVER ATTEMPTS · {activeRun.attempts.length} · TRANSPORT RETRIES · {activeRun.total_transport_retries}
                </p>
                <ul className="rg-history-list">
                  {activeRun.attempts.map((attempt) => (
                    <li key={attempt.attempt_number} className="rg-subcard">
                      <div className="rg-row-between">
                        <span className="rg-mono-key">Attempt {attempt.attempt_number} of 3</span>
                        <span className="rg-mono-meta">
                          {attempt.status} · transport retries: {attempt.transport_retries}
                        </span>
                      </div>
                      {attempt.feedback && <p className="rg-body-copy">{attempt.feedback}</p>}
                      {attempt.after_assessment === null && (
                        <p className="rg-muted-note">No after-assessment created for invalid or non-geometric attempt.</p>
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
