import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ProjectSetupModal } from "./ProjectSetupModal";

const validPlan = {
  layout_version_id: "single-plan-v1",
  version_label: "A",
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

describe("ProjectSetupModal", () => {
  it("submits a single JSON plan with version_label B", async () => {
    const onCreateAndUpload = vi.fn();
    render(
      <ProjectSetupModal
        open={true}
        loading={false}
        onClose={vi.fn()}
        onCreateAndUpload={onCreateAndUpload}
      />
    );

    const fileInput = screen.getByLabelText(/Choose floor plan/i);
    const file = new File([JSON.stringify(validPlan)], "plan.json", {
      type: "application/json",
    });
    fireEvent.change(fileInput, { target: { files: [file] } });

    await waitFor(() => {
      expect(screen.getByText(/Current plan ready \(single-plan-v1\)/i)).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    expect(onCreateAndUpload).toHaveBeenCalledTimes(1);
    const [, , submittedA, submittedB] = onCreateAndUpload.mock.calls[0];
    expect(submittedA).toBeNull();
    expect(submittedB).toMatchObject({
      layout_version_id: "single-plan-v1",
      version_label: "B",
      units: "m",
    });
  });

  it("rejects unreadable JSON and incomplete LayoutDocument data without converting units", async () => {
    const onCreateAndUpload = vi.fn();
    render(
      <ProjectSetupModal
        open={true}
        loading={false}
        onClose={vi.fn()}
        onCreateAndUpload={onCreateAndUpload}
      />
    );

    const fileInput = screen.getByLabelText(/Choose floor plan/i);

    const badJsonFile = new File(["{not json"], "broken.json", {
      type: "application/json",
    });
    fireEvent.change(fileInput, { target: { files: [badJsonFile] } });
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/broken\.json as JSON/i);
    });

    const incompleteFile = new File(
      [JSON.stringify({ layout_version_id: "partial-1", elements: [] })],
      "incomplete.json",
      { type: "application/json" }
    );
    fireEvent.change(fileInput, { target: { files: [incompleteFile] } });
    await waitFor(() => {
      expect(screen.getByRole("alert")).toHaveTextContent(/missing or invalid units, bounds/i);
    });

    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));
    expect(onCreateAndUpload).not.toHaveBeenCalled();
  });

  it("preserves the two-plan A/B comparison flow", async () => {
    const onCreateAndUpload = vi.fn();
    render(
      <ProjectSetupModal
        open={true}
        loading={false}
        onClose={vi.fn()}
        onCreateAndUpload={onCreateAndUpload}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: /Compare two plans/i }));

    const fileA = new File(
      [JSON.stringify({ ...validPlan, layout_version_id: "plan-a", version_label: "A" })],
      "a.json",
      { type: "application/json" }
    );
    const fileB = new File(
      [JSON.stringify({ ...validPlan, layout_version_id: "plan-b", version_label: "B" })],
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
    expect(onCreateAndUpload).toHaveBeenCalledTimes(1);
    const [, , submittedA, submittedB] = onCreateAndUpload.mock.calls[0];
    expect(submittedA.layout_version_id).toBe("plan-a");
    expect(submittedA.version_label).toBe("A");
    expect(submittedB.layout_version_id).toBe("plan-b");
    expect(submittedB.version_label).toBe("B");
  });
});
