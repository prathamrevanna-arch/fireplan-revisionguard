import { useState } from "react";
import type { ApprovalDecision, ApprovalRecord } from "@shared/schema";
import type { ApiError, VerifyResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";

export interface VerificationAttempt {
  iteration: number;
  actionSummary: string;
  verification: VerifyResponse["verification"];
  verificationId: string;
}

export interface VerificationViewProps {
  activeVerification: VerifyResponse | null;
  history: VerificationAttempt[];
  approval: ApprovalRecord | null;
  approveLoading: boolean;
  proposeLoading: boolean;
  verifyError: ApiError | null;
  onReviseWithAgnes: () => void;
  onApproveDecision: (decision: ApprovalDecision, note: string) => void;
  onRetryVerify: () => void;
}

export function VerificationView({
  activeVerification,
  history,
  approval,
  approveLoading,
  proposeLoading,
  verifyError,
  onReviseWithAgnes,
  onApproveDecision,
  onRetryVerify,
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
    <section className="rg-panel" aria-label="Deterministic Verification and Human Sign-Off">
      <div className="rg-panel-header">
        <div>
          <p className="eyebrow">Step 2 · Deterministic Engine</p>
          <h2>Verification &amp; Sign-Off</h2>
        </div>
        {v && <StatusBadge status={v.status} />}
      </div>

      <div className="rg-panel-body">
        {verifyError && (
          <div role="alert" className="rg-alert rg-alert-error">
            <div className="rg-alert-title">
              Verification Error (HTTP {verifyError.status || "Network"})
            </div>
            <p>{verifyError.detail}</p>
            {verifyError.retryable && (
              <div className="rg-alert-actions">
                <button type="button" className="secondary-button" onClick={onRetryVerify}>
                  Retry Verification
                </button>
              </div>
            )}
          </div>
        )}

        {!activeVerification || !v ? (
          <p className="rg-muted-note">
            No verification run yet. Request a proposal, then run deterministic verification before human approval.
          </p>
        ) : (
          <>
            <div className="rg-subcard">
              <p className="rg-body-copy"><strong>{v.summary}</strong></p>
              {v.working_copy_version_id && (
                <p className="rg-mono-meta">
                  Working copy: {v.working_copy_version_id} (Version A &amp; B unchanged)
                </p>
              )}
            </div>

            {v.new_fail_keys.length > 0 && (
              <div role="alert" className="rg-alert rg-alert-error">
                <div className="rg-alert-title">
                  New Regressions Introduced ({v.new_fail_keys.length})
                </div>
                <ul className="rg-key-list">
                  {v.new_fail_keys.map((key) => (
                    <li key={key}>{key}</li>
                  ))}
                </ul>
              </div>
            )}

            {v.indeterminate_keys.length > 0 && (
              <div className="rg-alert rg-alert-warn">
                <div className="rg-alert-title">
                  Indeterminate Findings ({v.indeterminate_keys.length})
                </div>
                <ul className="rg-key-list">
                  {v.indeterminate_keys.map((key) => (
                    <li key={key}>{key}</li>
                  ))}
                </ul>
              </div>
            )}

            <div className="rg-fail-grid">
              <div className="rg-subcard">
                <div className="rg-mono-meta">Before Fails ({v.before_fail_keys.length})</div>
                <ul className="rg-key-list">
                  {v.before_fail_keys.length === 0 ? (
                    <li className="rg-muted-note">None</li>
                  ) : (
                    v.before_fail_keys.map((key) => <li key={key}>{key}</li>)
                  )}
                </ul>
              </div>
              <div className="rg-subcard">
                <div className="rg-mono-meta">After Fails ({v.after_fail_keys.length})</div>
                <ul className="rg-key-list">
                  {v.after_fail_keys.length === 0 ? (
                    <li className="rg-pass-text">None</li>
                  ) : (
                    v.after_fail_keys.map((key) => <li key={key}>{key}</li>)
                  )}
                </ul>
              </div>
            </div>

            {canRevise && (
              <button
                type="button"
                className="rg-revise-button rg-full-width"
                disabled={proposeLoading}
                onClick={onReviseWithAgnes}
              >
                {proposeLoading
                  ? "Revising with Agnes…"
                  : `Revise with Agnes (Attempt ${activeVerification.iteration + 1}/3)`}
              </button>
            )}

            <div className="rg-signoff">
              <p className="eyebrow">Step 3 · Human Sign-Off</p>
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
                    Decision Recorded: {approval.decision}
                    {approval.decision === "APPROVED" && isOverride
                      ? ` (OVERRIDE — Findings ${v.status})`
                      : ""}
                  </div>
                  {approval.decision === "APPROVED" && isOverride && (
                    <p>
                      Administrative override recorded. Deterministic rule violations remain unresolved.
                    </p>
                  )}
                  {approval.reviewer_note && <p>Note: {approval.reviewer_note}</p>}
                  <p className="rg-mono-meta">{approval.decided_at}</p>
                </div>
              ) : (
                <div className="rg-signoff-form">
                  {isOverride && (
                    <div className="rg-alert rg-alert-warn">
                      <div className="rg-alert-title">
                        Administrative Override Required ({v.status})
                      </div>
                      <p>
                        Rule violations remain unresolved. Approving will record an engineering override
                        and requires a non-empty reviewer note.
                      </p>
                    </div>
                  )}
                  <label className="dxf-field">
                    <span>
                      Reviewer Note {isOverride ? "(Required for Override)" : "(Optional)"}
                    </span>
                    <textarea
                      rows={2}
                      value={reviewerNote}
                      onChange={(e) => setReviewerNote(e.target.value)}
                      placeholder={
                        isOverride
                          ? "Required: document engineering rationale for override…"
                          : "Document engineering rationale for approval or rejection…"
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
                      {isOverride ? `Approve as Override (${v.status})` : "Approve"}
                    </button>
                    <button
                      type="button"
                      className="rg-reject-button"
                      disabled={approveLoading}
                      onClick={() => onApproveDecision("REJECTED", reviewerNote)}
                    >
                      Reject
                    </button>
                  </div>
                </div>
              )}
            </div>
          </>
        )}

        {history.length > 0 && (
          <div className="rg-history">
            <p className="eyebrow">Attempt History ({history.length}/3)</p>
            <ul className="rg-history-list">
              {history.map((item) => (
                <li key={item.verificationId} className="rg-history-item">
                  <span className="rg-mono-key">
                    #{item.iteration} · {item.actionSummary}
                  </span>
                  <StatusBadge status={item.verification.status} />
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </section>
  );
}
