import type { LayoutDocument, LayoutElement, Point2D, RuleFinding } from "@shared/schema";

export type PlanShape =
  | { kind: "polygon"; rings: Point2D[][] }
  | { kind: "line"; points: Point2D[] }
  | { kind: "point"; point: Point2D };

export interface SceneElement {
  id: string;
  type: LayoutElement["type"];
  name: string;
  shape: PlanShape;
  heightM: number;
  thicknessM: number;
  heightIsIllustrative: boolean;
}

export interface SceneModel {
  layoutVersionId: string;
  bounds: [number, number, number, number];
  elements: SceneElement[];
  illustrativeHeightM: number;
}

const VISIBLE_HEIGHTS: Partial<Record<LayoutElement["type"], number>> = {
  wall: 2.8,
  furniture: 0.85,
  equipment: 1.15,
};

function shapeFrom(element: LayoutElement): PlanShape {
  const geometry = element.geometry;
  if (geometry.kind === "point") return { kind: "point", point: geometry.coordinates };
  if (geometry.kind === "linestring") return { kind: "line", points: geometry.coordinates };
  return { kind: "polygon", rings: geometry.coordinates };
}

/** Maps canonical meter coordinates directly to the 3D world's XY ground plane; Z is height. */
export function toSceneModel(layout: LayoutDocument, heightScale = 1): SceneModel {
  const elements = layout.elements.map((element): SceneElement => {
    const configuredHeight = element.properties.height_m;
    const hasMeasuredHeight = typeof configuredHeight === "number" && Number.isFinite(configuredHeight) && configuredHeight > 0;
    const defaultHeight = VISIBLE_HEIGHTS[element.type] ?? 0;
    return {
      id: element.id,
      type: element.type,
      name: typeof element.properties.name === "string" ? element.properties.name : element.id,
      shape: shapeFrom(element),
      heightM: (hasMeasuredHeight ? configuredHeight : defaultHeight) * heightScale,
      thicknessM: typeof element.properties.thickness_m === "number" && element.properties.thickness_m > 0
        ? element.properties.thickness_m : 0.15,
      heightIsIllustrative: !hasMeasuredHeight && defaultHeight > 0,
    };
  });
  return {
    layoutVersionId: layout.layout_version_id,
    bounds: layout.bounds,
    elements,
    illustrativeHeightM: Math.max(0, ...elements.filter((item) => item.heightIsIllustrative).map((item) => item.heightM)),
  };
}

export function diffElementIds(entry: { before_element_id: string | null; after_element_id: string | null }): {
  earlier: string[]; current: string[];
} {
  return {
    earlier: entry.before_element_id ? [entry.before_element_id] : [],
    current: entry.after_element_id ? [entry.after_element_id] : [],
  };
}

export function findingElementIds(finding: RuleFinding): string[] {
  return [...new Set([
    ...finding.affected_elements,
    ...finding.evidence_geometry.flatMap((item) => item.element_ids),
  ])];
}
