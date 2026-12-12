import { describe, expect, it } from "vitest";
import type { LayoutDocument, RuleFinding } from "@shared/schema";
import c03Current from "../../fixtures/layouts/c03_vB.json";
import { diffElementIds, findingElementIds, toSceneModel } from "./sceneGeometry";

const layout = c03Current as unknown as LayoutDocument;

describe("3D plan mapping", () => {
  it("preserves the source meter bounds and element locations", () => {
    const model = toSceneModel(layout);
    expect(model.bounds).toEqual([0, 0, 14, 4]);
    expect(model.elements.find((item) => item.id === "ROOM-01")?.shape).toMatchObject({
      kind: "polygon", rings: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]],
    });
  });

  it("marks inferred vertical dimensions as illustrative and scales only display heights", () => {
    const normal = toSceneModel(layout);
    const taller = toSceneModel(layout, 1.2);
    const cabinet = normal.elements.find((item) => item.id === "FURN-012");
    expect(cabinet?.heightIsIllustrative).toBe(true);
    expect(taller.elements.find((item) => item.id === "FURN-012")?.heightM).toBeCloseTo((cabinet?.heightM ?? 0) * 1.2);
    expect(normal.elements.find((item) => item.id === "DOOR-01")?.heightM).toBe(0);

    const withWall = { ...layout, elements: [...layout.elements, {
      id: "WALL-1", type: "wall", geometry: { kind: "linestring", coordinates: [[0, 0], [4, 0]] },
      properties: {}, source_ref: { format: "fixture", confidence: 1 },
    }] } as unknown as LayoutDocument;
    const wall = toSceneModel(withWall).elements.find((item) => item.id === "WALL-1");
    expect(wall?.heightM).toBe(2.8);
    expect(wall?.heightIsIllustrative).toBe(true);
    expect(wall?.thicknessM).toBe(0.15);
  });

  it("keeps the earlier and current IDs in separate comparison layers", () => {
    expect(diffElementIds({ before_element_id: "FURN-012", after_element_id: "FURN-012" }))
      .toEqual({ earlier: ["FURN-012"], current: ["FURN-012"] });
    expect(diffElementIds({ before_element_id: null, after_element_id: "NEW-1" }))
      .toEqual({ earlier: [], current: ["NEW-1"] });
  });

  it("highlights IDs attached to findings and supporting evidence", () => {
    const finding = {
      affected_elements: ["CORR-01", "FURN-012"],
      evidence_geometry: [{ role: "pinch", geometry: { kind: "point", coordinates: [8, 2] }, element_ids: ["FURN-012", "ROUTE-01"] }],
    } as RuleFinding;
    expect(findingElementIds(finding)).toEqual(["CORR-01", "FURN-012", "ROUTE-01"]);
  });
});
