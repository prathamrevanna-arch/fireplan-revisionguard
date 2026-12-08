import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import type { LayoutDocument, ProfileVersion } from "@shared/schema";
import { DxfImportPanel } from "./DxfImportPanel";

const demoProfile: ProfileVersion = {
  profile_version_id: "saferev-demo-illustrative-v1",
  name: "SafeRev Demo Illustrative v1",
  version_number: 1,
  rule_config_version: "1.0.0",
  geometry_config_version: "1.0.0",
  jurisdiction: null,
  code_edition: null,
  verification_status: "ILLUSTRATIVE_UNVERIFIED",
  enabled_rule_ids: ["R01", "R02", "R03", "R04", "R07"],
  rule_config: {
    min_plan_extent_m: 1,
    max_plan_extent_m: 100,
    min_corridor_clearance_m: 1.2,
    critical_width_ratio: 0.75,
    max_travel_distance_m: null,
    max_dead_end_m: null,
    min_door_width_m: null,
    outward_swing_occupancy_threshold: null,
    two_exit_min_occupancy: null,
    two_exit_min_area_m2: null,
    min_exit_remoteness_ratio: null,
    exit_route_buffer_m: 0,
    max_equipment_access_distance_by_kind_m: {},
    equipment_path_model_version: null,
  },
  geometry_config: {
    precision_m: 0.001,
    revision_diff_epsilon_m: 0.01,
    door_corridor_snap_tolerance_m: 0.2,
    corridor_max_sample_step_m: 0.25,
    junction_exclusion_radius_m: 0.4,
    width_tolerance_m: 0.01,
    distance_tolerance_m: 0.01,
    min_polygon_area_m2: 0.01,
    repair_area_tolerance_ratio: 0.01,
  },
};

const sampleLayout: LayoutDocument = {
  layout_version_id: "dxf-test-layout",
  version_label: "B",
  units: "m",
  source_units: "m",
  unit_resolution_status: "DECLARED",
  transform: {
    scale_factor_to_m: 1.0,
    origin_offset_m: [0, 0],
    rotation_deg: 0,
    is_mirrored: false,
  },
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
    render(<DxfImportPanel profiles={[demoProfile]} onImported={onImported} />);

    await user.upload(screen.getByLabelText("Choose a .dxf file"), new File(["drawing"], "plan.dxf"));
    await user.click(screen.getByRole("button", { name: "Read drawing layers" }));
    expect(await screen.findByText("ROOMS")).toBeInTheDocument();
    await user.selectOptions(screen.getByLabelText("Assessment profile"), "saferev-demo-illustrative-v1");
    await user.selectOptions(screen.getByLabelText("Map layer ROOMS"), "room");
    await user.click(screen.getByRole("button", { name: "Import and run checks" }));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("project-1", sampleLayout, [], [], "saferev-demo-illustrative-v1"));
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });
});
