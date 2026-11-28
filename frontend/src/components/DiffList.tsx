import type { DiffEntry, RevisionDiff } from "@shared/schema";

export interface DiffListProps {
  diff: RevisionDiff;
  selectedChange?: DiffEntry | null;
  onSelectChange?: (change: DiffEntry) => void;
  className?: string;
}

const STATUS_COLOR: Record<string, string> = {
  ADDED: "#15803d",
  REMOVED: "#b91c1c",
  MODIFIED: "#b45309",
  RELOCATED: "#1d4ed8",
  UNCHANGED: "#475569",
  UNCERTAIN: "#7e22ce",
};

function changeKey(change: DiffEntry): string {
  return [change.status, change.before_element_id ?? "", change.after_element_id ?? "", ...change.candidate_ids].join(":");
}

function endpoints(change: DiffEntry): string {
  if (change.status === "ADDED") return `New: ${change.after_element_id ?? "unknown item"}`;
  if (change.status === "REMOVED") return `Removed: ${change.before_element_id ?? "unknown item"}`;
  if (change.status === "UNCERTAIN") {
    return `${change.before_element_id ?? "Unmatched item"} may match ${change.candidate_ids.length ? change.candidate_ids.join(", ") : "no clear candidate"}`;
  }
  return `${change.before_element_id ?? "?"} → ${change.after_element_id ?? "?"}`;
}

export function DiffList({ diff, selectedChange = null, onSelectChange, className }: DiffListProps) {
  const selectedKey = selectedChange ? changeKey(selectedChange) : null;
  const counts = diff.changes.reduce<Record<string, number>>((result, change) => {
    result[change.status] = (result[change.status] ?? 0) + 1;
    return result;
  }, {});

  return (
    <section className={className ? `diff-list ${className}` : "diff-list"} aria-label="Plan changes">
      <style>{`
        .diff-list { color:#172033; font:14px/1.45 system-ui,sans-serif; border:1px solid #cbd5e1; border-radius:12px; overflow:hidden; background:#fff; }
        .diff-list-header { padding:12px 14px; border-bottom:1px solid #e2e8f0; }
        .diff-list-header h2 { margin:0; font-size:16px; }
        .diff-list-header p { margin:4px 0 0; color:#64748b; font-size:12px; }
        .diff-list-items { list-style:none; padding:0; margin:0; max-height:520px; overflow:auto; }
        .diff-list-row { display:block; width:100%; box-sizing:border-box; border:0; border-bottom:1px solid #e2e8f0; padding:11px 14px; text-align:left; background:#fff; color:inherit; cursor:pointer; }
        .diff-list-row:hover { background:#f8fafc; }
        .diff-list-row[aria-pressed="true"] { background:#eff6ff; box-shadow:inset 3px 0 #2563eb; }
        .diff-list-row:focus-visible { outline:3px solid #93c5fd; outline-offset:-3px; }
        .diff-list-row:last-child { border-bottom:0; }
        .diff-list-topline { display:flex; justify-content:space-between; gap:12px; align-items:center; }
        .diff-list-status { font-size:11px; font-weight:750; letter-spacing:.035em; }
        .diff-list-confidence { color:#64748b; font-size:12px; white-space:nowrap; }
        .diff-list-ids { display:block; margin-top:4px; font-weight:650; overflow-wrap:anywhere; }
        .diff-list-reason { display:block; margin-top:4px; color:#475569; font-size:12px; }
        .diff-list-candidates { display:block; margin-top:5px; color:#7e22ce; font-size:12px; }
        .diff-list-empty { padding:20px 14px; color:#64748b; }
        .diff-list-counts { display:flex; flex-wrap:wrap; gap:6px; margin-top:8px; }
        .diff-list-count { border-radius:999px; padding:2px 7px; background:#f1f5f9; color:#475569; font-size:11px; }
      `}</style>
      <header className="diff-list-header">
        <h2>Plan changes</h2>
        <p>{diff.layout_a_version_id} → {diff.layout_b_version_id}</p>
        <div className="diff-list-counts" aria-label="Change counts">
          {Object.entries(counts).map(([status, count]) => <span className="diff-list-count" key={status}>{status}: {count}</span>)}
          {diff.changes.length === 0 && <span className="diff-list-count">No changes</span>}
        </div>
      </header>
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
                    <span className="diff-list-status" style={{ color: STATUS_COLOR[change.status] ?? "#475569" }}>{change.status.replace(/_/g, " ")}</span>
                    <span className="diff-list-confidence">{Math.round(change.confidence * 100)}% confidence</span>
                  </span>
                  <span className="diff-list-ids">{endpoints(change)}</span>
                  <span className="diff-list-reason">{change.element_type} · {change.reason}</span>
                  {change.status === "UNCERTAIN" && change.candidate_ids.length > 0 && (
                    <span className="diff-list-candidates">Possible matches: {change.candidate_ids.join(", ")}</span>
                  )}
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
