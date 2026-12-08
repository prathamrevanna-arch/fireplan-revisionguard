import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { apiClient } from "./api/client";

vi.mock("./api/client", async () => {
  const actual = await vi.importActual<typeof import("./api/client")>("./api/client");
  return {
    ...actual,
    apiClient: {
      ...actual.apiClient,
      createProject: vi.fn(),
      uploadLayout: vi.fn(),
      compareProject: vi.fn(),
      checkProject: vi.fn(),
    },
  };
});

const singlePlan = {
  layout_version_id: "single-v1",
  version_label: "B",
  units: "m",
  bounds: [0, 0, 10, 6],
  elements: [
    {
      id: "CORR-01",
      type: "corridor",
      geometry: {
        kind: "polygon",
        coordinates: [[[0, 0], [10, 0], [10, 2], [0, 2], [0, 0]]],
      },
      properties: {},
      source_ref: { format: "json", confidence: 1 },
    },
  ],
  warnings: [],
};

describe("App conditional page intro", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(apiClient.createProject).mockResolvedValue({
      project_id: "proj-1",
      name: "Floor plan review",
      rule_config: {
        min_corridor_clearance_m: 1.2,
        min_door_width_m: 0.85,
        exit_route_buffer_m: 0.0,
      },
    });
    vi.mocked(apiClient.uploadLayout).mockResolvedValue({
      layout_version_id: "single-v1",
      version_label: "B",
      warnings: [],
    });
    vi.mocked(apiClient.checkProject).mockResolvedValue({
      status: "COMPLETE",
      layout_version_id: "single-v1",
      findings: [],
      warnings: [],
    });
    vi.mocked(apiClient.compareProject).mockResolvedValue({
      diff_id: "diff-1",
      layout_a_version_id: "fixture-c03-a",
      layout_b_version_id: "fixture-c03-b",
      changes: [],
    });
  });

  it("shows single-plan intro copy instead of 'Compare two floor plans' when one plan is loaded", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    fireEvent.click(screen.getByRole("button", { name: /Create project/i }));

    const file = new File([JSON.stringify(singlePlan)], "single.json", {
      type: "application/json",
    });
    fireEvent.change(screen.getByLabelText(/Choose floor plan/i), {
      target: { files: [file] },
    });

    await waitFor(() => {
      expect(screen.getByText(/Current plan ready \(single-v1\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    await waitFor(() => {
      expect(
        screen.getByText(/Inspect one floor plan, review safety checks, and evaluate suggested fixes in one place\./i)
      ).toBeInTheDocument();
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/Inspect your plan\./i);
    expect(screen.queryByText(/See what changed\./i)).toBeNull();
    expect(screen.queryByText(/Compare two floor plans/i)).toBeNull();
  });

  it("keeps 'Compare two floor plans' for the A/B comparison flow", async () => {
    render(<App />);

    fireEvent.click(screen.getByRole("button", { name: /Get started/i }));
    fireEvent.click(screen.getByRole("button", { name: /Create project/i }));
    fireEvent.click(screen.getByRole("button", { name: /Compare two plans/i }));

    const fileA = new File(
      [JSON.stringify({ ...singlePlan, layout_version_id: "plan-a", version_label: "A" })],
      "a.json",
      { type: "application/json" }
    );
    const fileB = new File(
      [JSON.stringify({ ...singlePlan, layout_version_id: "plan-b", version_label: "B" })],
      "b.json",
      { type: "application/json" }
    );
    fireEvent.change(screen.getByLabelText(/Choose earlier plan/i), {
      target: { files: [fileA] },
    });
    fireEvent.change(screen.getByLabelText(/Choose current plan/i), {
      target: { files: [fileB] },
    });

    await waitFor(() => {
      expect(screen.getByText(/Earlier plan ready/i)).toBeInTheDocument();
      expect(screen.getByText(/Current plan ready/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    await waitFor(() => {
      expect(apiClient.compareProject).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent(/See what changed\./i);
    expect(
      screen.getByText(/Compare two floor plans, inspect safety checks, and review suggested fixes in one place\./i)
    ).toBeInTheDocument();
  });
});
