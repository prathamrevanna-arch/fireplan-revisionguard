import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { LayoutDocument, LayoutElement, RevisionDiff, RuleFinding } from "@shared/schema";
import { FloorPlanViewer } from "./FloorPlanViewer";

const element = (id: string, x: number): LayoutElement => ({
  id,
  type: "furniture",
  geometry: {
    kind: "polygon",
    coordinates: [[[x, 1], [x + 1, 1], [x + 1, 2], [x, 2], [x, 1]]],
  },
  properties: { movable: true },
  source_ref: { format: "json", confidence: 1 },
});

const layout = (id: string, version: "A" | "B", item: LayoutElement): LayoutDocument => ({
  layout_version_id: id,
  version_label: version,
  units: "m",
  source_units: "m",
  unit_resolution_status: "DECLARED",
  transform: {
    scale_factor_to_m: 1.0,
    origin_offset_m: [0, 0],
    rotation_deg: 0,
    is_mirrored: false,
  },
  bounds: [0, 0, 8, 4],
  elements: [item],
  warnings: [],
});

const change: RevisionDiff["changes"][number] = {
  status: "MODIFIED",
  before_element_id: "CAB-1",
  after_element_id: "CAB-1",
  element_type: "furniture",
  confidence: 1,
  reason: "The cabinet moved.",
  candidate_ids: [],
};

const diff: RevisionDiff = { layout_a_version_id: "a", layout_b_version_id: "b", changes: [change] };

describe("FloorPlanViewer", () => {
  it("highlights the selected changed item and renders a distinct proposed overlay", () => {
    const before = element("CAB-1", 1);
    const after = element("CAB-1", 3);
    const proposal = element("CAB-1", 5);
    const { container } = render(
      <FloorPlanViewer
        layoutA={layout("a", "A", before)}
        layoutB={layout("b", "B", after)}
        diff={diff}
        selectedChange={change}
        proposedOverlay={[proposal]}
        onSelectChange={vi.fn()}
      />,
    );

    const currentPath = container.querySelector('[aria-label="Current plan"] path');
    const proposalPath = container.querySelector('[aria-label="Proposed overlay"] path');
    expect(currentPath).toHaveAttribute("stroke", "#946f4c");
    expect(proposalPath).toHaveAttribute("stroke", "#8a6987");
    expect(proposalPath).toHaveAttribute("stroke-dasharray", "0.18 0.11");
  });

  it("marks a failed finding's affected element and pinch point", () => {
    const item = element("CAB-1", 3);
    const finding: RuleFinding = {
      finding_id: "finding-1",
      finding_key: "EXIT_OBSTRUCTION:ROUTE-1:CAB-1",
      rule_id: "EXIT_OBSTRUCTION",
      status: "FAIL",
      severity: "high",
      affected_elements: ["CAB-1"],
      measured_value: 0,
      required_value: 0,
      unit: "m",
      pinch_point: [3.5, 1.5],
      evidence_geometry: [],
      evidence_metrics: {},
      explanation: "The item touches the route.",
      layout_version_id: "b",
    };
    const { container } = render(
      <FloorPlanViewer layoutA={layout("a", "A", item)} layoutB={layout("b", "B", item)} diff={diff} findings={[finding]} selectedChange={change} />,
    );

    const currentPaths = container.querySelectorAll('[aria-label="Current plan"] path');
    expect(currentPaths[0]).toHaveAttribute("stroke", "#946f4c");
    expect(currentPaths[1]).toHaveAttribute("stroke", "#a34f4b");
    expect(container.querySelector('[aria-label="Safety issue locations"] circle')).toBeInTheDocument();
  });

  it("renders single-plan mode without an earlier plan layer or legend", () => {
    const item = element("CAB-1", 3);
    const { container, queryByText, getAllByText } = render(
      <FloorPlanViewer layoutB={layout("b", "B", item)} />,
    );

    expect(container.querySelector('[aria-label="Earlier plan"]')).toBeNull();
    expect(container.querySelector('[aria-label="Current plan"] path')).toBeInTheDocument();
    expect(queryByText("Earlier plan")).toBeNull();
    expect(getAllByText("Current plan").length).toBeGreaterThanOrEqual(1);
  });
});
