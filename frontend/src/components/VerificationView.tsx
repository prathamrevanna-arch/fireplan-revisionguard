import { useState } from "react";
import type { AgnesRunAttempt, ApprovalDecision, ApprovalRecord } from "@shared/schema";
import type { ApiError, VerifyResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { findingKeyLabel, readableError, verificationCopy } from "../utils/presentation";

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
              ? `Run stopped: ${stopReason}`
              : runError
              ? "Adjust the objective or revise the plan yourself."
              : "Run Agnes above to propose a change and check all five enabled rules automatically."}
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

            {v.indeterminate_keys.length > 0 && (
              <div className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  Checks needing another look ({v.indeterminate_keys.length})
                </div>
                <ul className="rg-key-list">
                  {v.indeterminate_keys.map((key) => (
                    <li key={key}>{findingKeyLabel(key)}</li>
                  ))}
                </ul>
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
            <p className="eyebrow">PROPOSAL ATTEMPTS · {attempts.length}</p>
            <ul className="rg-history-list">
              {attempts.map((item) => (
                <li key={item.attempt_number} className="rg-history-item">
                  <span className="rg-mono-key">
                    Attempt {item.attempt_number} (retries: {item.transport_retries})
                  </span>
                  {item.verification ? (
                    <StatusBadge status={item.verification.status} />
                  ) : (
                    <span className="rg-mono-meta">{item.status}</span>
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
