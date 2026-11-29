import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { LayoutDocument } from "@shared/schema";
import { DxfImportPanel } from "./DxfImportPanel";

const sampleLayout: LayoutDocument = {
  layout_version_id: "dxf-test-layout",
  version_label: "B",
  units: "m",
  bounds: [0, 0, 4, 4],
  elements: [{
    id: "DXF-1",
    type: "room",
    geometry: { kind: "polygon", coordinates: [[[0, 0], [4, 0], [4, 4], [0, 4], [0, 0]]] },
    properties: { occupiable: true },
    source_ref: { format: "dxf", layer: "ROOMS", handle: "1", confidence: 1 },
  }],
  warnings: [],
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

describe("DXF import flow", () => {
  it("inspects layers, lets the user map them, and displays the imported plan", async () => {
    const onImported = vi.fn();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ project_id: "project-1" }))
      .mockResolvedValueOnce(jsonResponse({
        filename: "plan.dxf",
        size_bytes: 120,
        source_unit_name: "Meters",
        meters_per_unit: 1,
        layers: [
          { name: "ROOMS", entity_counts: { LWPOLYLINE: 1 }, supported_entity_count: 1, requires_mapping: true },
        ],
        warnings: [],
        temp_file_id: "staged-1",
        expires_at: "2026-11-29T12:15:00Z",
      }))
      .mockResolvedValueOnce(jsonResponse({ layout_version_id: "dxf-test-layout", layout: sampleLayout, warnings: [] }))
      .mockResolvedValueOnce(jsonResponse({ findings: [], warnings: [] }));
    vi.stubGlobal("fetch", fetchMock);
    const user = userEvent.setup();
    render(<DxfImportPanel onImported={onImported} />);

    await user.upload(screen.getByLabelText("Choose a .dxf file"), new File(["drawing"], "plan.dxf"));
    await user.click(screen.getByRole("button", { name: "Read drawing layers" }));
    expect(await screen.findByText("ROOMS")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Map layer ROOMS"), "room");
    await user.click(screen.getByRole("button", { name: "Import and run checks" }));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("project-1", sampleLayout, [], []));
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
