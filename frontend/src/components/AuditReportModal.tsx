import type { ProjectReportResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";
import { findingCopy, findingKeyLabel, findingTitle, formatMeters, verificationCopy } from "../utils/presentation";

export interface AuditReportModalProps {
  report: ProjectReportResponse | null;
  onClose: () => void;
}

function decisionLabel(decision: string, isOverride: boolean): string {
  if (decision === "APPROVED") return isOverride ? "Approved while issues remained" : "Approved";
  if (decision === "REJECTED") return "Returned for changes";
  return "Decision recorded";
}

function readableDate(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.valueOf()) ? value : date.toLocaleString();
}

export function AuditReportModal({ report, onClose }: AuditReportModalProps) {
  if (!report) return null;

  return (
    <div role="dialog" aria-modal="true" aria-label="Review history" className="rg-modal-backdrop">
      <div className="rg-modal rg-modal-wide">
        <div className="rg-modal-header">
          <div>
            <p className="eyebrow">REVIEW RECORD</p>
            <h2>{report.name}</h2>
          </div>
          <button type="button" className="secondary-button" onClick={onClose} aria-label="Close review history">Close</button>
        </div>

        <div className="rg-modal-body">
          <div className="rg-subcard">
            <dl className="rg-kv-list">
              <div><dt>Plans compared</dt><dd>{report.layout_a_version_id ? "Earlier plan" : "Earlier plan not available"} · {report.layout_b_version_id ? "Current plan" : "Current plan not available"}</dd></div>
              {report.profile_version_id && (
                <div><dt>Assessment profile</dt><dd>{report.profile_version_id}</dd></div>
              )}
              {report.rule_config && (
                <div>
                  <dt>Profile thresholds</dt>
                  <dd>
                    Plan extent {formatMeters(report.rule_config.min_plan_extent_m)}–{formatMeters(report.rule_config.max_plan_extent_m)} m; corridors need {formatMeters(report.rule_config.min_corridor_clearance_m)} m clear width; keep more than {formatMeters(report.rule_config.exit_route_buffer_m)} m clear around exit routes.
                  </dd>
                </div>
              )}
              <div><dt>Compliance note</dt><dd>These example settings do not certify code compliance.</dd></div>
            </dl>
          </div>

          <div>
            <h3>Safety checks ({report.findings.length})</h3>
            {report.findings.length === 0 ? <p className="rg-muted-note">No safety checks are recorded yet.</p> : (
              <ul className="rg-history-list">
                {report.findings.map((finding) => (
                  <li key={finding.finding_id} className="rg-history-item">
                    <span><strong>{findingTitle(finding)}</strong><br />{findingCopy(finding)}</span>
                    <StatusBadge status={finding.status} />
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>Suggested changes checked ({report.verifications.length})</h3>
            {report.verifications.length === 0 ? <p className="rg-muted-note">No suggestions have been checked yet.</p> : (
              <ul className="rg-history-list">
                {report.verifications.map((ver) => (
                  <li key={ver.verification_id} className="rg-subcard">
                    <div className="rg-row-between">
                      <span className="rg-mono-key">{findingKeyLabel(ver.verification.target_finding_key)}</span>
                      <StatusBadge status={ver.verification.status} />
                    </div>
                    <p className="rg-body-copy">{verificationCopy(ver.verification.status)}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>Review decisions ({report.approvals.length})</h3>
            {report.approvals.length === 0 ? <p className="rg-muted-note">No decisions recorded.</p> : (
              <ul className="rg-history-list">
                {report.approvals.map((approval) => {
                  const assocVer = report.verifications.find((v) => v.verification_id === approval.verification_id);
                  const isOverride = approval.decision === "APPROVED" && assocVer?.verification.status !== "RESOLVED";
                  return (
                    <li key={approval.approval_id} className="rg-history-item">
                      <span>
                        <strong>{decisionLabel(approval.decision, isOverride)}</strong>
                        {approval.reviewer_note && <><br />{approval.reviewer_note}</>}
                      </span>
                      <time className="rg-mono-meta" dateTime={approval.decided_at}>{readableDate(approval.decided_at)}</time>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
