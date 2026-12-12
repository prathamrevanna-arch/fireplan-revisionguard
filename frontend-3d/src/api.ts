import type {
  AssessmentResult,
  AgnesRunResponse,
  DemoScenario,
  DemoScenarioDetail,
  LayoutDocument,
  ProfileVersion,
  RevisionDiff,
  RevisionImpactTrace,
} from "@shared/schema";

const API = "/api/v1";

export class ApiError extends Error {
  constructor(message: string, readonly status = 0) { super(message); this.name = "ApiError"; }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API}${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) },
    });
  } catch (error) {
    throw new ApiError(`Could not reach SafeRev's backend. ${error instanceof Error ? error.message : "Check that the backend is running."}`);
  }
  const text = await response.text();
  let body: unknown;
  try { body = text ? JSON.parse(text) : null; } catch { body = text; }
  if (!response.ok) {
    const detail = typeof body === "object" && body && "detail" in body
      ? String((body as { detail: unknown }).detail)
      : `The server returned HTTP ${response.status}.`;
    throw new ApiError(detail, response.status);
  }
  return body as T;
}

export interface CreatedProject { project_id: string; name: string; profile_version_id: string; }
export interface SavedLayout { layout_version_id: string; version_label: "A" | "B"; warnings: string[]; }
export interface ReviewAssessment extends AssessmentResult {
  run_id?: string; status?: "COMPLETE" | "INDETERMINATE";
  enabled_rule_ids?: string[]; deferred_rule_ids?: string[];
}
export interface CompareReview extends RevisionDiff {
  diff_id: string; impact_trace: RevisionImpactTrace; assessment: ReviewAssessment;
}

function newVersionId(): string {
  if (globalThis.crypto?.randomUUID) return globalThis.crypto.randomUUID();
  return `saferev-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

export const api = {
  profiles: () => request<ProfileVersion[]>("/profiles"),
  scenarios: () => request<DemoScenario[]>("/demo/scenarios"),
  scenario: (id: string) => request<DemoScenarioDetail>(`/demo/scenarios/${encodeURIComponent(id)}`),
  createProject: (name: string, profile_version_id: string) => request<CreatedProject>("/projects", {
    method: "POST", body: JSON.stringify({ name, profile_version_id }),
  }),
  upload: (project: string, version_label: "A" | "B", layout_document: LayoutDocument) =>
    request<SavedLayout>(`/projects/${encodeURIComponent(project)}/layouts`, {
      method: "POST", body: JSON.stringify({
        version_label,
        // Samples and repeated file uploads can carry an ID already present in the DB.
        // A saved version gets a fresh ID; stable element IDs remain untouched for diffing.
        layout_document: { ...layout_document, layout_version_id: newVersionId(), version_label },
      }),
    }),
  check: (project: string, layout_version_id: string, profile_version_id: string) =>
    request<ReviewAssessment>(`/projects/${encodeURIComponent(project)}/check`, {
      method: "POST", body: JSON.stringify({ layout_version_id, profile_version_id }),
    }),
  compare: (project: string, layout_a_version_id: string, layout_b_version_id: string, profile_version_id: string) =>
    request<CompareReview>(`/projects/${encodeURIComponent(project)}/compare`, {
      method: "POST", body: JSON.stringify({ layout_a_version_id, layout_b_version_id, profile_version_id }),
    }),
  agnesRun: (payload: { layout_version_id: string; target_finding_key: string; objective: string; profile_version_id: string }) =>
    request<AgnesRunResponse>("/agnes/runs", { method: "POST", body: JSON.stringify(payload) }),
};

export async function readLayout(file: File, label: "A" | "B"): Promise<LayoutDocument> {
  let value: unknown;
  try { value = JSON.parse(await file.text()); }
  catch { throw new ApiError(`${file.name} is not valid JSON. Choose a SafeRev plan JSON file.`); }
  if (!value || typeof value !== "object" || !("layout_version_id" in value) || !("elements" in value)) {
    throw new ApiError(`${file.name} does not look like a SafeRev plan. Choose a LayoutDocument JSON file.`);
  }
  // The backend validates the canonical LayoutDocument. Only the selected A/B label is set here.
  return { ...(value as LayoutDocument), version_label: label };
}
