import { useState } from "react";
import type { AgnesRunAttempt, ApprovalDecision, ApprovalRecord } from "@shared/schema";
import type { ApiError, VerifyResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { findingKeyLabel, findingTitle, readableError, verificationCopy } from "../utils/presentation";

export interface VerificationViewProps {
  activeVerification: VerifyResponse | null;
  attempts: AgnesRunAttempt[];
  stopReason?: string | null;
  approval: ApprovalRecord | null;
  approveLoading: boolean;
  runLoading: boolean;
  runError: ApiError | null;
  onRunAgnes: () => void;
  onApproveDecision: (decision: ApprovalDecision, note: string) => void;
  onRetryRun: () => void;
}

export function VerificationView({
  activeVerification,
  attempts,
  stopReason,
  approval,
  approveLoading,
  runLoading,
  runError,
  onRunAgnes,
  onApproveDecision,
  onRetryRun,
}: VerificationViewProps) {
  const [reviewerNote, setReviewerNote] = useState("");

  const v = activeVerification?.verification ?? null;
  const isOverride = v !== null && v.status !== "RESOLVED";
  const canRevise =
    activeVerification !== null &&
    v !== null &&
    v.status !== "RESOLVED" &&
    activeVerification.iteration < 3;
  const beforeFindings =
    activeVerification?.before_assessment?.findings ?? activeVerification?.before_findings ?? [];
  const afterFindings =
    activeVerification?.after_assessment?.findings ?? activeVerification?.after_findings ?? [];
  const beforeByKey = new Map(beforeFindings.map((finding) => [finding.finding_key, finding]));
  const relevantIndeterminateKeys =
    v?.relevant_indeterminate_keys ?? v?.indeterminate_keys ?? [];
  const unrelatedIndeterminateKeys = (v?.after_indeterminate_keys ?? []).filter(
    (key) => !relevantIndeterminateKeys.includes(key)
  );
  const worsenedFindings = afterFindings.filter((after) => {
    if (after.status !== "FAIL" || after.measured_value === null) return false;
    if (!["R04", "CORRIDOR_CLEARANCE", "R07", "EXIT_OBSTRUCTION"].includes(after.rule_id)) return false;
    const before = beforeByKey.get(after.finding_key);
    return (
      before?.status === "FAIL" &&
      before.measured_value !== null &&
      after.measured_value < before.measured_value - 1e-9
    );
  });
  const readableStop = stopReason?.startsWith("MANUAL_REDESIGN_REQUIRED:")
    ? `A designer should review this plan. ${stopReason.slice("MANUAL_REDESIGN_REQUIRED:".length).trim()}`
    : stopReason ? readableError(stopReason) : null;

  function attemptStatusLabel(status: string): string {
    const labels: Record<string, string> = {
      MANUAL_REDESIGN_REQUIRED: "Designer review needed",
      INVALID_PROPOSAL: "Suggestion could not be used",
      PROVIDER_ERROR: "Agnes could not respond",
    };
    return labels[status] ?? "Needs another look";
  }

  return (
    <section className="rg-panel" aria-label="Check the suggested change and record a decision">
      <div className="rg-panel-header">
        <div>
          <p className="eyebrow">REVIEW THE RESULT</p>
          <h2>Check &amp; decide</h2>
        </div>
        {v && <StatusBadge status={v.status} />}
      </div>

      <div className="rg-panel-body">
        {runError && (
          <div role="alert" className="rg-alert rg-alert-error">
            <div className="rg-alert-title">
              We couldn’t complete the Agnes check
            </div>
            <p>{readableError(runError.detail)}</p>
            {runError.retryable && (
              <div className="rg-alert-actions">
                <button type="button" className="secondary-button" onClick={onRetryRun}>
                  Try again
                </button>
              </div>
            )}
          </div>
        )}

        {!activeVerification || !v ? (
          <p className="rg-muted-note">
            {stopReason
              ? `Agnes stopped: ${readableStop}`
              : runError
              ? "Adjust the objective or revise the plan yourself."
              : "Ask Agnes for a suggested change. SafeRev checks it against all five included safety checks."}
          </p>
        ) : (
          <>
            <div className="rg-subcard">
              <p className="rg-body-copy"><strong>{verificationCopy(v.status)}</strong></p>
              {v.working_copy_version_id && (
                  <p className="rg-muted-note">
                  Checked on a separate copy. The original plans are unchanged.
                </p>
              )}
            </div>

            {v.new_fail_keys.length > 0 && (
              <div role="alert" className="rg-alert rg-alert-error">
                <div className="rg-alert-title">
                  New safety issues ({v.new_fail_keys.length})
                </div>
                <ul className="rg-key-list">
                  {v.new_fail_keys.map((key) => (
                    <li key={key}>{findingKeyLabel(key)}</li>
                  ))}
                </ul>
              </div>
            )}

            {worsenedFindings.length > 0 && (
              <div role="status" className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">An existing issue became worse</div>
                <ul className="rg-key-list">
                  {worsenedFindings.map((finding) => {
                    const before = beforeByKey.get(finding.finding_key);
                    return (
                      <li key={finding.finding_key}>
                        {findingTitle(finding)}: {before?.measured_value?.toFixed(3)} {finding.unit} before, {finding.measured_value?.toFixed(3)} {finding.unit} after.
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {relevantIndeterminateKeys.length > 0 && (
              <div className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  Checks affecting this suggestion need another look ({relevantIndeterminateKeys.length})
                </div>
                <ul className="rg-key-list">
                  {relevantIndeterminateKeys.map((key) => (
                    <li key={key}>{findingKeyLabel(key)}</li>
                  ))}
                </ul>
              </div>
            )}

            {unrelatedIndeterminateKeys.length > 0 && (
              <div className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  Other checks still need review ({unrelatedIndeterminateKeys.length})
                </div>
                <ul className="rg-key-list">
                  {unrelatedIndeterminateKeys.map((key) => (
                    <li key={key}>{findingKeyLabel(key)}</li>
                  ))}
                </ul>
                <p>These checks remain visible, but they did not determine this suggestion’s result.</p>
              </div>
            )}

            <div className="rg-fail-grid">
              <div className="rg-subcard">
                <div className="rg-mono-meta">Before the suggestion ({v.before_fail_keys.length})</div>
                <ul className="rg-key-list">
                  {v.before_fail_keys.length === 0 ? (
                    <li className="rg-muted-note">None</li>
                  ) : (
                    v.before_fail_keys.map((key) => <li key={key}>{findingKeyLabel(key)}</li>)
                  )}
                </ul>
              </div>
              <div className="rg-subcard">
                <div className="rg-mono-meta">After the suggestion ({v.after_fail_keys.length})</div>
                <ul className="rg-key-list">
                  {v.after_fail_keys.length === 0 ? (
                    <li className="rg-pass-text">None</li>
                  ) : (
                    v.after_fail_keys.map((key) => <li key={key}>{findingKeyLabel(key)}</li>)
                  )}
                </ul>
              </div>
            </div>

            {canRevise && (
              <button
                type="button"
                className="rg-revise-button rg-full-width"
                disabled={runLoading}
                onClick={onRunAgnes}
              >
                {runLoading ? "Running Agnes…" : "Ask Agnes for another run"}
              </button>
            )}

            <div className="rg-signoff">
              <p className="eyebrow">REVIEW DECISION</p>
              {approval ? (
                <div
                  className={
                    approval.decision === "APPROVED"
                      ? isOverride
                        ? "rg-alert rg-alert-warn"
                        : "rg-alert rg-alert-pass"
                      : "rg-alert rg-alert-error"
                  }
                >
                  <div className="rg-alert-title">
                    {approval.decision === "APPROVED" ? "Approved" : "Returned for changes"}
                    {approval.decision === "APPROVED" && isOverride
                      ? " with issues noted"
                      : ""}
                  </div>
                  {approval.decision === "APPROVED" && isOverride && (
                    <p>
                      This decision does not clear the safety issues. They remain in the plan.
                    </p>
                  )}
                  {approval.reviewer_note && <p>Note: {approval.reviewer_note}</p>}
                      <p className="rg-mono-meta">{new Date(approval.decided_at).toLocaleString()}</p>
                </div>
              ) : (
                <div className="rg-signoff-form">
                  {isOverride && (
                    <div className="rg-alert rg-alert-warn">
                      <div className="rg-alert-title">This plan still has safety issues</div>
                      <p>
                        You can still approve, but the safety issues remain. Add a note explaining the decision before continuing.
                      </p>
                    </div>
                  )}
                  <label className="dxf-field">
                    <span>
                      Decision note {isOverride ? "(required)" : "(optional)"}
                    </span>
                    <textarea
                      rows={2}
                      value={reviewerNote}
                      onChange={(e) => setReviewerNote(e.target.value)}
                      placeholder={
                        isOverride
                          ? "Explain why you are approving while issues remain…"
                          : "Add a short note for the review record…"
                      }
                    />
                  </label>
                  <div className="rg-signoff-buttons">
                    <button
                      type="button"
                      className={isOverride ? "rg-revise-button" : "rg-verify-button"}
                      disabled={approveLoading || (isOverride && !reviewerNote.trim())}
                      onClick={() => onApproveDecision("APPROVED", reviewerNote)}
                    >
                      {isOverride ? "Approve despite issues" : "Approve"}
                    </button>
                    <button
                      type="button"
                      className="rg-reject-button"
                      disabled={approveLoading}
                      onClick={() => onApproveDecision("REJECTED", reviewerNote)}
                    >
                      Return for changes
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {attempts.length > 0 && (
          <div className="rg-history">
            <p className="eyebrow">Suggestion history</p>
            <ul className="rg-history-list">
              {attempts.map((item) => (
                <li key={item.attempt_number} className="rg-history-item">
                  <span className="rg-mono-key">
                    Suggestion {item.attempt_number} of 3
                  </span>
                  {item.verification ? (
                    <StatusBadge status={item.verification.status} />
                  ) : (
                    <span className="rg-mono-meta">{attemptStatusLabel(item.status)}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
