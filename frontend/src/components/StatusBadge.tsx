import type { DiffStatus, RuleFindingStatus, VerificationStatus } from "@shared/schema";

export type BadgeStatus =
  | RuleFindingStatus
  | VerificationStatus
  | DiffStatus
  | "AI_UNVERIFIED";

const LABELS: Record<BadgeStatus, { label: string; tone: string; symbol: string }> = {
  PASS: { label: "PASS", tone: "rg-badge-pass", symbol: "✓" },
  RESOLVED: { label: "RESOLVED", tone: "rg-badge-pass", symbol: "✓" },
  FAIL: { label: "FAIL", tone: "rg-badge-fail", symbol: "✕" },
  REGRESSION: { label: "REGRESSION", tone: "rg-badge-fail", symbol: "▲" },
  INVALID_PROPOSAL: { label: "INVALID PROPOSAL", tone: "rg-badge-fail", symbol: "✕" },
  PARTIALLY_RESOLVED: { label: "PARTIALLY RESOLVED", tone: "rg-badge-warn", symbol: "◐" },
  UNRESOLVED: { label: "UNRESOLVED", tone: "rg-badge-warn", symbol: "!" },
  INDETERMINATE: { label: "INDETERMINATE", tone: "rg-badge-neutral", symbol: "?" },
  NOT_APPLICABLE: { label: "N/A", tone: "rg-badge-neutral", symbol: "—" },
  AI_UNVERIFIED: {
    label: "AI Suggestion — Unverified",
    tone: "rg-badge-ai",
    symbol: "◇",
  },
  ADDED: { label: "ADDED", tone: "rg-badge-pass", symbol: "+" },
  REMOVED: { label: "REMOVED", tone: "rg-badge-fail", symbol: "−" },
  MODIFIED: { label: "MODIFIED", tone: "rg-badge-warn", symbol: "~" },
  RELOCATED: { label: "RELOCATED", tone: "rg-badge-info", symbol: "→" },
  UNCHANGED: { label: "UNCHANGED", tone: "rg-badge-neutral", symbol: "=" },
  UNCERTAIN: { label: "UNCERTAIN", tone: "rg-badge-neutral", symbol: "?" },
};

export function StatusBadge({ status }: { status: BadgeStatus }) {
  const meta = LABELS[status];
  return (
    <span className={`rg-badge ${meta.tone}`}>
      <span aria-hidden="true">{meta.symbol}</span>
      <span>{meta.label}</span>
    </span>
  );
}
