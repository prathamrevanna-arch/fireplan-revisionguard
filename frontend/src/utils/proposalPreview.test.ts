import { describe, expect, it } from "vitest";
import type { LayoutDocument, ProposalAction } from "@shared/schema";
import { buildProposedOverlay } from "./proposalPreview";

describe("buildProposedOverlay", () => {
  it("does not show an unchanged element as geometry for a manual-redesign result", () => {
    const source = {
      elements: [{ id: "FURN-012" }],
    } as unknown as LayoutDocument;
    const action: ProposalAction = {
      action: "flag_for_manual_redesign",
      element_id: "FURN-012",
      reason: "No safe automatic change found.",
    };

    expect(buildProposedOverlay(source, action, source)).toEqual([]);
  });
});
