import type {
  AgnesRunAttempt,
  AgnesRunResponse,
  ApprovalDecision,
  ApprovalRecord,
  AssessmentOutcome,
  AssessmentResult,
  DemoScenario,
  DemoScenarioDetail,
  DiffEntry,
  LayoutDocument,
  ProfileVersion,
  ProposalAction,
  ProposalVerificationResponse,
  RevisionImpactTrace,
  RevisionDiff,
  RuleConfig,
  RuleEvaluation,
  RuleFinding,
  VerificationResult,
} from "@shared/schema";

export type {
  AgnesRunAttempt,
  AgnesRunResponse,
  DemoScenario,
  DemoScenarioDetail,
  ProposalVerificationResponse,
};

export class ApiError extends Error {
  readonly status: number;
  readonly detail: string;
  readonly retryable: boolean;

  constructor(status: number, detail: string, retryable = false) {
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.retryable = retryable;
  }
}

export interface ProjectSummary {
  project_id: string;
  name: string;
  profile_version_id?: string | null;
  rule_config: RuleConfig | null;
  created_at?: string;
  layout_a_version_id?: string | null;
  layout_b_version_id?: string | null;
}

export interface LayoutUploadResponse {
  layout_version_id: string;
  version_label: "A" | "B";
  warnings: string[];
}

export interface CompareResponse extends RevisionDiff {
  diff_id: string;
  impact_trace: RevisionImpactTrace;
  assessment: AnalysisRunResponse;
}

export interface CheckResponse {
  run_id?: string;
  status: "COMPLETE" | "INDETERMINATE";
  layout_version_id: string;
  profile_version_id?: string;
  outcome?: AssessmentOutcome;
  rule_evaluations?: RuleEvaluation[];
  findings: RuleFinding[];
  warnings: string[];
}

export interface AnalysisRunResponse extends AssessmentResult {
  run_id: string;
  status?: "COMPLETE" | "INDETERMINATE";
  enabled_rule_ids: string[];
  deferred_rule_ids: string[];
}

export interface FindingsResponse {
  project_id: string;
  findings: RuleFinding[];
}

export type VerifyResponse = ProposalVerificationResponse;

export interface AgnesRunRequest {
  layoutVersionId: string;
  targetFindingKey: string;
  objective: string;
  profileVersionId: string;
  demoSeed?: "scn-10-regression";
}

export interface ProjectReportResponse {
  project_id: string;
  name: string;
  profile_version_id?: string | null;
  rule_config: RuleConfig | null;
  layout_a_version_id: string | null;
  layout_b_version_id: string | null;
  findings: RuleFinding[];
  revision_comparisons: Array<{
    diff_id: string;
    layout_a_version_id: string;
    layout_b_version_id: string;
    changes: DiffEntry[];
    impact_trace: RevisionImpactTrace;
    created_at: string;
  }>;
  proposals: Array<{
    proposal_id: string;
    finding_id: string;
    proposal: ProposalAction;
    created_at: string;
  }>;
  verifications: Array<{
    verification_id: string;
    proposal_id: string;
    verification: VerificationResult;
    working_copy: LayoutDocument;
    before_findings: RuleFinding[];
    after_findings: RuleFinding[];
    created_at: string;
  }>;
  approvals: ApprovalRecord[];
}

const API_BASE = "/api/v1";

async function requestJson<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, {
      ...init,
      headers: {
        "Content-Type": "application/json",
        ...(init?.headers ?? {}),
      },
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Network request failed";
    throw new ApiError(0, `Backend unreachable: ${msg}`, true);
  }

  const rawText = await response.text();
  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = rawText;
    }
  }

  if (!response.ok) {
    let detail = `HTTP ${response.status}`;
    if (parsed && typeof parsed === "object" && "detail" in parsed) {
      const d = (parsed as { detail: unknown }).detail;
      detail = typeof d === "string" ? d : JSON.stringify(d);
    } else if (typeof parsed === "string" && parsed.trim()) {
      detail = parsed;
    }
    const retryable =
      response.status === 504 ||
      response.status === 503 ||
      response.status === 429 ||
      response.status === 502;
    throw new ApiError(response.status, detail, retryable);
  }

  return parsed as T;
}

export const apiClient = {
  getProfiles(): Promise<ProfileVersion[]> {
    return requestJson<ProfileVersion[]>("/profiles");
  },

  getScenarios(): Promise<DemoScenario[]> {
    return requestJson<DemoScenario[]>("/demo/scenarios");
  },

  getScenario(scenarioId: string): Promise<DemoScenarioDetail> {
    return requestJson<DemoScenarioDetail>(
      `/demo/scenarios/${encodeURIComponent(scenarioId)}`
    );
  },

  createProject(name: string, profileVersionId: string): Promise<ProjectSummary> {
    return requestJson<ProjectSummary>("/projects", {
      method: "POST",
      body: JSON.stringify({ name, profile_version_id: profileVersionId }),
    });
  },

  getProject(projectId: string): Promise<ProjectSummary> {
    return requestJson<ProjectSummary>(`/projects/${encodeURIComponent(projectId)}`);
  },

  uploadLayout(
    projectId: string,
    layoutDocument: LayoutDocument,
    versionLabel?: "A" | "B"
  ): Promise<LayoutUploadResponse> {
    const label = versionLabel ?? (layoutDocument.version_label === "A" ? "A" : "B");
    return requestJson<LayoutUploadResponse>(
      `/projects/${encodeURIComponent(projectId)}/layouts`,
      {
        method: "POST",
        body: JSON.stringify({
          version_label: label,
          layout_document: layoutDocument,
        }),
      }
    );
  },

  compareProject(
    projectId: string,
    layoutAVersionId?: string | null,
    layoutBVersionId?: string | null,
    profileVersionId?: string | null
  ): Promise<CompareResponse> {
    return requestJson<CompareResponse>(
      `/projects/${encodeURIComponent(projectId)}/compare`,
      {
        method: "POST",
        body: JSON.stringify({
          layout_a_version_id: layoutAVersionId ?? null,
          layout_b_version_id: layoutBVersionId ?? null,
          profile_version_id: profileVersionId ?? null,
        }),
      }
    );
  },

  checkProject(
    projectId: string,
    layoutVersionId: string | null | undefined,
    profileVersionId: string
  ): Promise<CheckResponse> {
    return requestJson<CheckResponse>(
      `/projects/${encodeURIComponent(projectId)}/check`,
      {
        method: "POST",
        body: JSON.stringify({
          layout_version_id: layoutVersionId ?? null,
          profile_version_id: profileVersionId,
        }),
      }
    );
  },

  runAnalysis(
    layoutVersionId: string,
    profileVersionId: string
  ): Promise<AnalysisRunResponse> {
    return requestJson<AnalysisRunResponse>(
      `/layouts/${encodeURIComponent(layoutVersionId)}/analysis-runs`,
      {
        method: "POST",
        body: JSON.stringify({ profile_version_id: profileVersionId }),
      }
    );
  },

  getFindings(
    projectId: string,
    layoutVersionId?: string | null
  ): Promise<FindingsResponse> {
    const query = layoutVersionId
      ? `?layout_version_id=${encodeURIComponent(layoutVersionId)}`
      : "";
    return requestJson<FindingsResponse>(
      `/projects/${encodeURIComponent(projectId)}/findings${query}`
    );
  },

  runAgnes(request: AgnesRunRequest): Promise<AgnesRunResponse> {
    return requestJson<AgnesRunResponse>("/agnes/runs", {
      method: "POST",
      body: JSON.stringify({
        layout_version_id: request.layoutVersionId,
        target_finding_key: request.targetFindingKey,
        objective: request.objective,
        profile_version_id: request.profileVersionId,
        ...(request.demoSeed ? { demo_seed: request.demoSeed } : {}),
      }),
    });
  },

  approveVerification(
    verificationId: string,
    decision: ApprovalDecision,
    reviewerNote: string
  ): Promise<ApprovalRecord> {
    return requestJson<ApprovalRecord>(
      `/verifications/${encodeURIComponent(verificationId)}/approve`,
      {
        method: "POST",
        body: JSON.stringify({ decision, reviewer_note: reviewerNote }),
      }
    );
  },

  getReport(projectId: string): Promise<ProjectReportResponse> {
    return requestJson<ProjectReportResponse>(
      `/projects/${encodeURIComponent(projectId)}/report`
    );
  },
};
