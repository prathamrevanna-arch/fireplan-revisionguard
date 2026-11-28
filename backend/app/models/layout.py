from __future__ import annotations

from typing import Any, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

Point2D = tuple[float, float]
GeometryKind = Literal["point", "linestring", "polygon"]
ElementType = Literal[
    "wall", "room", "corridor", "door", "furniture", "equipment", "exit", "exit_route"
]
VersionLabel = Literal["A", "B", "WORKING_COPY"]
RuleFindingStatus = Literal["PASS", "FAIL", "INDETERMINATE", "NOT_APPLICABLE"]


class GeometrySpec(BaseModel):
    """One 2D shape in the project's meter-based coordinate system."""

    model_config = ConfigDict(extra="forbid")
    kind: GeometryKind
    coordinates: Any

    @field_validator("coordinates")
    @classmethod
    def coordinates_must_be_finite_numbers(cls, value: Any) -> Any:
        def walk(item: Any) -> None:
            if isinstance(item, (list, tuple)):
                for child in item:
                    walk(child)
                return
            if isinstance(item, bool) or not isinstance(item, (int, float)):
                raise TypeError("coordinates must contain only numeric x/y values")
            if not (-float("inf") < float(item) < float("inf")):
                raise ValueError("coordinates must be finite")

        walk(value)
        return value

    @model_validator(mode="after")
    def shape_matches_kind(self) -> GeometrySpec:
        coords = self.coordinates
        if self.kind == "point":
            if (
                not isinstance(coords, (list, tuple))
                or len(coords) != 2
                or any(isinstance(v, (list, tuple)) for v in coords)
            ):
                raise ValueError("point coordinates must be [x, y]")
        elif self.kind == "linestring":
            if not isinstance(coords, (list, tuple)) or len(coords) < 2:
                raise ValueError(
                    "linestring coordinates must contain at least two [x, y] points"
                )
            if any(not isinstance(p, (list, tuple)) or len(p) != 2 for p in coords):
                raise ValueError("each linestring point must be [x, y]")
        else:
            if not isinstance(coords, (list, tuple)) or not coords:
                raise ValueError("polygon coordinates must contain an exterior ring")
            for ring in coords:
                if not isinstance(ring, (list, tuple)) or len(ring) < 4:
                    raise ValueError(
                        "each polygon ring must contain at least four points"
                    )
                if any(not isinstance(p, (list, tuple)) or len(p) != 2 for p in ring):
                    raise ValueError("each polygon point must be [x, y]")
                if list(ring[0]) != list(ring[-1]):
                    raise ValueError(
                        "polygon rings must be closed (first point equals last point)"
                    )
        return self


class ElementProperties(BaseModel):
    model_config = ConfigDict(extra="allow")
    movable: bool | None = None
    thickness_m: float | None = Field(default=None, gt=0)
    width_m: float | None = Field(default=None, gt=0)
    connects: tuple[str, str] | None = None
    occupiable: bool | None = None
    spine: list[Point2D] | None = None

    @model_validator(mode="after")
    def check_spine(self) -> ElementProperties:
        if self.spine is not None and len(self.spine) < 2:
            raise ValueError("a corridor spine must have at least two points")
        return self


class SourceRef(BaseModel):
    model_config = ConfigDict(extra="allow")
    format: str = "json"
    layer: str | None = None
    handle: str | None = None
    confidence: float = Field(default=1.0, ge=0.0, le=1.0)


class LayoutElement(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(min_length=1)
    type: ElementType
    geometry: GeometrySpec
    properties: ElementProperties = Field(default_factory=ElementProperties)
    source_ref: SourceRef = Field(default_factory=SourceRef)

    @model_validator(mode="after")
    def default_room_occupiable(self) -> LayoutElement:
        if self.type == "room" and self.properties.occupiable is None:
            self.properties.occupiable = True
        return self


class RuleConfig(BaseModel):
    model_config = ConfigDict(extra="forbid")
    min_corridor_clearance_m: float = Field(default=1.2, gt=0)
    min_door_width_m: float = Field(default=0.85, gt=0)
    exit_route_buffer_m: float = Field(default=0.0, ge=0)


class RuleFinding(BaseModel):
    """One deterministic rule result attached to a specific layout version."""

    model_config = ConfigDict(extra="forbid")
    finding_id: UUID
    finding_key: str = Field(min_length=1)
    rule_id: str = Field(min_length=1)
    status: RuleFindingStatus
    severity: str = Field(min_length=1)
    affected_elements: list[str]
    measured_value: float | None = None
    required_value: float | None = None
    unit: Literal["m"] = "m"
    pinch_point: Point2D | None = None
    explanation: str = Field(min_length=1)
    layout_version_id: str = Field(min_length=1)


class LayoutDocument(BaseModel):
    model_config = ConfigDict(extra="forbid")
    layout_version_id: str = Field(min_length=1)
    version_label: VersionLabel
    units: Literal["m"] = "m"
    bounds: tuple[float, float, float, float]
    elements: list[LayoutElement]
    warnings: list[str] = Field(default_factory=list)

    @field_validator("bounds")
    @classmethod
    def bounds_are_ordered(
        cls, value: tuple[float, float, float, float]
    ) -> tuple[float, float, float, float]:
        min_x, min_y, max_x, max_y = value
        if not all(-float("inf") < v < float("inf") for v in value):
            raise ValueError("bounds must be finite")
        if min_x >= max_x or min_y >= max_y:
            raise ValueError(
                "bounds must be ordered as min_x, min_y, max_x, max_y with positive area"
            )
        return value

    @model_validator(mode="after")
    def element_ids_are_unique(self) -> LayoutDocument:
        ids = [element.id for element in self.elements]
        if len(ids) != len(set(ids)):
            raise ValueError("element IDs must be unique within a layout")
        return self

