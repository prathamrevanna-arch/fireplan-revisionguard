from __future__ import annotations

from backend.app.models.layout import GeometryConfig, ProfileVersion, RuleConfig

DEMO_ENABLED_RULE_IDS: tuple[str, ...] = ("R01", "R02", "R03", "R04", "R07")

SAFEREV_DEMO_ILLUSTRATIVE_V1 = ProfileVersion(
    profile_version_id="saferev-demo-illustrative-v1",
    name="SafeRev Demo Illustrative v1",
    version_number=1,
    rule_config_version="1.0.0",
    geometry_config_version="1.0.0",
    jurisdiction=None,
    code_edition=None,
    verification_status="ILLUSTRATIVE_UNVERIFIED",
    enabled_rule_ids=list(DEMO_ENABLED_RULE_IDS),
    rule_config=RuleConfig(
        min_plan_extent_m=1.0,
        max_plan_extent_m=100.0,
        min_corridor_clearance_m=1.20,
        critical_width_ratio=0.75,
        max_travel_distance_m=None,
        max_dead_end_m=None,
        min_door_width_m=None,
        outward_swing_occupancy_threshold=None,
        two_exit_min_occupancy=None,
        two_exit_min_area_m2=None,
        min_exit_remoteness_ratio=None,
        exit_route_buffer_m=0.0,
        max_equipment_access_distance_by_kind_m={},
        equipment_path_model_version=None,
    ),
    geometry_config=GeometryConfig(
        precision_m=0.001,
        revision_diff_epsilon_m=0.01,
        door_corridor_snap_tolerance_m=0.20,
        corridor_max_sample_step_m=0.25,
        junction_exclusion_radius_m=0.40,
        width_tolerance_m=0.01,
        distance_tolerance_m=0.01,
        min_polygon_area_m2=0.01,
        repair_area_tolerance_ratio=0.01,
    ),
)

_DEMO_PROFILES: tuple[ProfileVersion, ...] = (SAFEREV_DEMO_ILLUSTRATIVE_V1,)


def list_demo_profiles() -> list[ProfileVersion]:
    """Return deep copies of immutable demo profiles so callers cannot mutate them."""
    return [profile.model_copy(deep=True) for profile in _DEMO_PROFILES]


def get_demo_profile(profile_version_id: str) -> ProfileVersion | None:
    """Look up an immutable demo profile by its profile_version_id."""
    for profile in _DEMO_PROFILES:
        if profile.profile_version_id == profile_version_id:
            return profile.model_copy(deep=True)
    return None
