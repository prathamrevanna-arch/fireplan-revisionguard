import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { RevisionDiff } from "@shared/schema";
import { DiffList } from "./DiffList";

const diff: RevisionDiff = {
  layout_a_version_id: "fixture-c03-a",
  layout_b_version_id: "fixture-c03-b",
  changes: [
    {
      status: "MODIFIED",
      before_element_id: "FURN-012",
      after_element_id: "FURN-012",
      element_type: "furniture",
      confidence: 1,
      reason: "Matched by stable ID; geometry changed materially.",
      candidate_ids: [],
    },
    {
      status: "UNCERTAIN",
      before_element_id: "OLD-DOOR",
      after_element_id: null,
      element_type: "door",
      confidence: 0.61,
      reason: "Spatial similarity is below the automatic-match threshold.",
      candidate_ids: ["DOOR-01", "DOOR-02"],
    },
  ],
};

describe("DiffList", () => {
  it("shows change details and sends the selected change to the viewer callback", () => {
    const onSelectChange = vi.fn();
    render(<DiffList diff={diff} onSelectChange={onSelectChange} />);

    fireEvent.click(screen.getByRole("button", { name: /Changed.*Furniture 12/i }));

    expect(onSelectChange).toHaveBeenCalledWith(diff.changes[0]);
    expect(screen.getByText("Its shape or details changed.")).toBeInTheDocument();
  });

  it("shows the candidate IDs for an uncertain match", () => {
    const { container } = render(<DiffList diff={diff} />);

    expect(container.querySelector(".diff-list-candidates")).toHaveTextContent("Possible matches: Door 1, Door 2 · 61% likely");
    expect(screen.getByText("Possible match")).toBeInTheDocument();
  });
});
