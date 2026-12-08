import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import type { ProfileVersion } from "@shared/schema";
import { ProjectSetupModal } from "./ProjectSetupModal";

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

const validPlan = {
  layout_version_id: "single-plan-v1",
  version_label: "A",
  units: "m",
  source_units: "m",
  unit_resolution_status: "DECLARED",
  transform: {
    scale_factor_to_m: 1.0,
    origin_offset_m: [0, 0],
    rotation_deg: 0,
    is_mirrored: false,
  },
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
  it("requires explicit profile selection and submits a single JSON plan with version_label B", async () => {
    const onCreateAndUpload = vi.fn();
    render(
      <ProjectSetupModal
        open={true}
        loading={false}
        profiles={[demoProfile]}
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

    // Submitting without explicit profile selection fails cleanly
    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));
    expect(onCreateAndUpload).not.toHaveBeenCalled();
    expect(screen.getByRole("alert")).toHaveTextContent(/Select an assessment profile/i);

    fireEvent.change(screen.getByLabelText(/Assessment profile/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });
    expect(screen.queryByLabelText(/Minimum door width/i)).not.toBeInTheDocument();
    expect(screen.getByLabelText(/Active profile thresholds/i)).toHaveTextContent(/1\.2\s*m/i);
    fireEvent.click(screen.getByRole("button", { name: /Create review/i }));

    expect(onCreateAndUpload).toHaveBeenCalledTimes(1);
    const [, submittedA, submittedB, submittedProfileId] = onCreateAndUpload.mock.calls[0];
    expect(submittedA).toBeNull();
    expect(submittedB).toMatchObject({
      layout_version_id: "single-plan-v1",
      version_label: "B",
      units: "m",
    });
    expect(submittedProfileId).toBe("saferev-demo-illustrative-v1");
  });

  it("rejects unreadable JSON and incomplete LayoutDocument data without converting units", async () => {
    const onCreateAndUpload = vi.fn();
    render(
      <ProjectSetupModal
        open={true}
        loading={false}
        profiles={[demoProfile]}
        onClose={vi.fn()}
        onCreateAndUpload={onCreateAndUpload}
      />
    );

    fireEvent.change(screen.getByLabelText(/Assessment profile/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });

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
        profiles={[demoProfile]}
        onClose={vi.fn()}
        onCreateAndUpload={onCreateAndUpload}
      />
    );

    fireEvent.change(screen.getByLabelText(/Assessment profile/i), {
      target: { value: "saferev-demo-illustrative-v1" },
    });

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
    const [, submittedA, submittedB, submittedProfileId] = onCreateAndUpload.mock.calls[0];
    expect(submittedProfileId).toBe("saferev-demo-illustrative-v1");
    expect(submittedA.layout_version_id).toBe("plan-a");
    expect(submittedA.version_label).toBe("A");
    expect(submittedB.layout_version_id).toBe("plan-b");
    expect(submittedB.version_label).toBe("B");
  });
});
