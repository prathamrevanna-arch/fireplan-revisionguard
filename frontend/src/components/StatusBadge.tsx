import type { DiffStatus, RuleFindingStatus, VerificationStatus } from "@shared/schema";

export type BadgeStatus =
  | RuleFindingStatus
  | VerificationStatus
  | DiffStatus
  | "AI_UNVERIFIED";

const LABELS: Record<BadgeStatus, { label: string; tone: string; symbol: string }> = {
  PASS: { label: "Clear", tone: "rg-badge-pass", symbol: "✓" },
  RESOLVED: { label: "Issue cleared", tone: "rg-badge-pass", symbol: "✓" },
  FAIL: { label: "Needs attention", tone: "rg-badge-fail", symbol: "✕" },
  REGRESSION: { label: "New issue found", tone: "rg-badge-fail", symbol: "▲" },
  INVALID_PROPOSAL: { label: "Could not apply", tone: "rg-badge-fail", symbol: "✕" },
  PARTIALLY_RESOLVED: { label: "Improved, still needs work", tone: "rg-badge-warn", symbol: "◐" },
  UNRESOLVED: { label: "Still needs attention", tone: "rg-badge-warn", symbol: "!" },
  INDETERMINATE: { label: "Could not confirm", tone: "rg-badge-neutral", symbol: "?" },
  NOT_APPLICABLE: { label: "Not checked", tone: "rg-badge-neutral", symbol: "—" },
  AI_UNVERIFIED: {
    label: "Suggestion · not checked",
    tone: "rg-badge-ai",
    symbol: "◇",
  },
  ADDED: { label: "Added", tone: "rg-badge-pass", symbol: "+" },
  REMOVED: { label: "Removed", tone: "rg-badge-fail", symbol: "−" },
  MODIFIED: { label: "Changed", tone: "rg-badge-warn", symbol: "~" },
  RELOCATED: { label: "Moved", tone: "rg-badge-info", symbol: "→" },
  UNCHANGED: { label: "No change", tone: "rg-badge-neutral", symbol: "=" },
  UNCERTAIN: { label: "Needs review", tone: "rg-badge-neutral", symbol: "?" },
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
