import type { ProjectReportResponse } from "../api/client";
import { StatusBadge } from "./StatusBadge";

export interface AuditReportModalProps {
  report: ProjectReportResponse | null;
  onClose: () => void;
}

export function AuditReportModal({ report, onClose }: AuditReportModalProps) {
  if (!report) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Project Audit Report"
      className="rg-modal-backdrop"
    >
      <div className="rg-modal rg-modal-wide">
        <div className="rg-modal-header">
          <div>
            <p className="eyebrow">Audit Trail</p>
            <h2>{report.name}</h2>
          </div>
          <button
            type="button"
            className="secondary-button"
            onClick={onClose}
            aria-label="Close audit report"
          >
            Close
          </button>
        </div>

        <div className="rg-modal-body">
          <div className="rg-subcard">
            <dl className="rg-kv-list">
              <div>
                <dt>Project ID</dt>
                <dd>{report.project_id}</dd>
              </div>
              <div>
                <dt>Versions</dt>
                <dd>
                  A: {report.layout_a_version_id ?? "—"} · B:{" "}
                  {report.layout_b_version_id ?? "—"}
                </dd>
              </div>
              <div>
                <dt>Demo Thresholds (Not Certified NBC/Fire NOC)</dt>
                <dd>
                  corridor ≥ {report.rule_config.min_corridor_clearance_m}m, door ≥{" "}
                  {report.rule_config.min_door_width_m}m, exit buffer &gt;{" "}
                  {report.rule_config.exit_route_buffer_m}m
                </dd>
              </div>
            </dl>
          </div>

          <div>
            <h3>Findings ({report.findings.length})</h3>
            <ul className="rg-history-list">
              {report.findings.map((finding) => (
                <li key={finding.finding_id} className="rg-history-item">
                  <span className="rg-mono-key">{finding.finding_key}</span>
                  <StatusBadge status={finding.status} />
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3>Verifications ({report.verifications.length})</h3>
            {report.verifications.length === 0 ? (
              <p className="rg-muted-note">No verifications recorded.</p>
            ) : (
              <ul className="rg-history-list">
                {report.verifications.map((ver) => (
                  <li key={ver.verification_id} className="rg-subcard">
                    <div className="rg-row-between">
                      <span className="rg-mono-key">
                        {ver.verification.target_finding_key}
                      </span>
                      <StatusBadge status={ver.verification.status} />
                    </div>
                    <p className="rg-body-copy">{ver.verification.summary}</p>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div>
            <h3>Human Approvals ({report.approvals.length})</h3>
            {report.approvals.length === 0 ? (
              <p className="rg-muted-note">No approvals recorded.</p>
            ) : (
              <ul className="rg-history-list">
                {report.approvals.map((approval) => {
                  const assocVer = report.verifications.find(
                    (v) => v.verification_id === approval.verification_id
                  );
                  const verStatus = assocVer?.verification.status;
                  const isOverride =
                    approval.decision === "APPROVED" &&
                    verStatus !== undefined &&
                    verStatus !== "RESOLVED";
                  return (
                    <li key={approval.approval_id} className="rg-history-item">
                      <span>
                        <strong style={isOverride ? { color: "#b45309" } : undefined}>
                          {isOverride
                            ? `APPROVED (OVERRIDE - findings ${verStatus})`
                            : approval.decision}
                        </strong>
                        {approval.reviewer_note ? ` — ${approval.reviewer_note}` : ""}
                      </span>
                      <span className="rg-mono-meta">{approval.decided_at}</span>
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
