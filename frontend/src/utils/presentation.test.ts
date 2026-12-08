import { describe, expect, it } from "vitest";
import { elementLabel, findingCopy, findingKeyLabel, readableError } from "./presentation";

describe("readableError", () => {
  it("explains how to configure the missing Agnes key without exposing setup jargon", () => {
    expect(readableError("AGNES_API_KEY is not configured; cannot call Agnes 3.0 Flash."))
      .toBe("AI suggestions are not set up yet. Add your Agnes API key to the repository's .env file, then restart the app server. Keep the key out of GitHub.");
  });

  it("explains that an out-of-bounds suggestion was rejected safely", () => {
    expect(readableError("INVALID_PROPOSAL: Element FURN-012 extends outside the declared layout bounds"))
      .toMatch(/rejected before the safety check, so your saved plan is unchanged/i);
  });
});

describe("generalized element and finding presentation", () => {
  it("preserves custom non-sample element IDs instead of collapsing them to Plan item", () => {
    expect(elementLabel("FURN-012")).toBe("Furniture 12");
    expect(elementLabel("HALL-ALPHA")).toBe("HALL-ALPHA");
    expect(elementLabel("PRINTER-Z")).toBe("PRINTER-Z");
    expect(elementLabel(null, "This area")).toBe("This area");
  });

  it("retains non-sample element IDs inside findingKeyLabel and findingCopy", () => {
    expect(findingKeyLabel("CORRIDOR_CLEARANCE:HALL-ALPHA")).toBe("Corridor clearance · HALL-ALPHA");
    expect(findingKeyLabel("EXIT_OBSTRUCTION:EGRESS-LEFT:PRINTER-Z")).toBe(
      "Exit route obstruction · EGRESS-LEFT, PRINTER-Z"
    );
    expect(findingKeyLabel("UNITS_VALIDATION:INVALID_SCALE_FACTOR")).toBe("Units and plan bounds");

    expect(
      findingCopy({
        finding_id: "f-indet",
        finding_key: "CORRIDOR_CLEARANCE:L-GALLERY",
        rule_id: "CORRIDOR_CLEARANCE",
        status: "INDETERMINATE",
        severity: "warning",
        affected_elements: ["L-GALLERY"],
        pinch_point: null,
        measured_value: null,
        required_value: 1.2,
        unit: "m",
        explanation: "Corridor shape needs an explicit spine to measure clearance.",
        evidence_geometry: [],
        evidence_metrics: {},
        layout_version_id: "layout-1",
      })
    ).toBe("Corridor shape needs an explicit spine to measure clearance.");

    expect(
      findingCopy({
        finding_id: "f-r01",
        finding_key: "UNITS_VALIDATION:UNRESOLVED_SOURCE_UNITS",
        rule_id: "R01",
        status: "INDETERMINATE",
        severity: "warning",
        affected_elements: ["UNKNOWN"],
        pinch_point: null,
        measured_value: null,
        required_value: null,
        unit: "count",
        explanation: "Source units are UNKNOWN or UNRESOLVED.",
        evidence_geometry: [],
        evidence_metrics: {},
        layout_version_id: "layout-1",
      })
    ).toBe("Source units are UNKNOWN or UNRESOLVED.");
  });
});
