import type { DiffEntry, RevisionDiff, RevisionImpactTrace } from "@shared/schema";
import { elementLabel } from "../utils/presentation";

export interface DiffListProps {
  diff: RevisionDiff;
  impactTrace?: RevisionImpactTrace;
  selectedChange?: DiffEntry | null;
  onSelectChange?: (change: DiffEntry) => void;
  className?: string;
}

const STATUS_LABEL: Record<string, string> = {
  ADDED: "Added",
  REMOVED: "Removed",
  MODIFIED: "Changed",
  RELOCATED: "Moved",
  UNCHANGED: "No change",
  UNCERTAIN: "Needs review",
};

const RULE_LABEL: Record<string, string> = {
  R01: "Units and plan bounds",
  R02: "Plan geometry",
  R03: "Exit reachability",
  R04: "Corridor clearance",
  R07: "Exit-route obstruction",
};

function countLabel(status: string, count: number): string {
  const labels: Record<string, string> = {
    ADDED: "added", REMOVED: "removed", MODIFIED: "changed", RELOCATED: "moved",
    UNCHANGED: "unchanged", UNCERTAIN: count === 1 ? "needs review" : "need review",
  };
  return `${count} ${labels[status] ?? "changes"}`;
}

function changeKey(change: DiffEntry): string {
  return [change.status, change.before_element_id ?? "", change.after_element_id ?? "", ...change.candidate_ids].join(":");
}

function endpoints(change: DiffEntry): string {
  const before = elementLabel(change.before_element_id, "Earlier plan item");
  const after = elementLabel(change.after_element_id, "Current plan item");
  if (change.status === "ADDED") return after;
  if (change.status === "REMOVED") return before;
  if (change.status === "UNCERTAIN") return before;
  return before === after ? after : `${before} → ${after}`;
}

function changeExplanation(change: DiffEntry): string {
  switch (change.status) {
    case "ADDED": return "New in the current plan.";
    case "REMOVED": return "Missing from the current plan.";
    case "MODIFIED": return "Its shape or details changed.";
    case "RELOCATED": return "Its position changed.";
    case "UNCHANGED": return "No meaningful change detected.";
    case "UNCERTAIN": return "Please review this possible match.";
  }
}

export function DiffList({ diff, impactTrace, selectedChange = null, onSelectChange, className }: DiffListProps) {
  const selectedKey = selectedChange ? changeKey(selectedChange) : null;
  const counts = diff.changes.reduce<Record<string, number>>((result, change) => {
    result[change.status] = (result[change.status] ?? 0) + 1;
    return result;
  }, {});

  return (
    <section className={className ? `diff-list ${className}` : "diff-list"} aria-label="Plan changes">
      <header className="diff-list-header">
        <p className="eyebrow">Revision comparison</p>
        <h2>What changed</h2>
        <div className="diff-list-counts" aria-label="Change counts">
          {Object.entries(counts).map(([status, count]) => <span className="diff-list-count" key={status}>{countLabel(status, count)}</span>)}
          {diff.changes.length === 0 && <span className="diff-list-count">No changes found</span>}
        </div>
      </header>
      {impactTrace && (
        <section className="diff-impact" aria-label="Checks that may be affected">
          <p className="diff-impact-title">Checks that may be affected</p>
          {impactTrace.potentially_affected_rules.length === 0 ? (
            <p className="diff-impact-empty">No enabled checks were linked to these changes.</p>
          ) : (
            <ul className="diff-impact-list">
              {impactTrace.potentially_affected_rules.map((impact) => (
                <li key={impact.rule_id}>
                  <strong>{RULE_LABEL[impact.rule_id] ?? impact.rule_id}</strong>
                  <span>{impact.reasons.join(" ")}</span>
                </li>
              ))}
            </ul>
          )}
          <p className="diff-impact-note">SafeRev checks the whole current plan, even when only part of it changed.</p>
        </section>
      )}
      {diff.changes.length === 0 ? (
        <p className="diff-list-empty">No differences were found between these versions.</p>
      ) : (
        <ul className="diff-list-items">
          {diff.changes.map((change) => {
            const key = changeKey(change);
            const selected = key === selectedKey;
            return (
              <li key={key}>
                <button type="button" className="diff-list-row" aria-pressed={selected}
                  onClick={() => onSelectChange?.(change)}>
                  <span className="diff-list-topline">
                    <span className={`diff-list-status status-${change.status.toLowerCase()}`}>{STATUS_LABEL[change.status] ?? "Updated"}</span>
                    {change.status === "UNCERTAIN" && <span className="diff-list-confidence">Possible match</span>}
                  </span>
                  <span className="diff-list-ids">{endpoints(change)}</span>
                  {change.status === "UNCERTAIN" && <span className="diff-list-candidates">Possible matches: {change.candidate_ids.length ? change.candidate_ids.map((id) => elementLabel(id)).join(", ") : "another plan item"} · {Math.round(change.confidence * 100)}% likely</span>}
                  <span className="diff-list-reason">{changeExplanation(change)}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export default DiffList;
