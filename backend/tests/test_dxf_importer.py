from __future__ import annotations

from io import StringIO

import ezdxf
import pytest
from ezdxf import units

from backend.app.importers import dxf_importer
from backend.app.importers.dxf_importer import (
    DxfImportError,
    StagedDxfExpired,
    import_staged_dxf,
    inspect_dxf,
    stage_dxf,
)


def make_dxf(*, unit_code: int = units.MM) -> bytes:
    document = ezdxf.new("R2013")
    document.units = unit_code
    modelspace = document.modelspace()
    modelspace.add_line((0, 0), (1000, 0), dxfattribs={"layer": "A-WALL"})
    modelspace.add_lwpolyline(
        [(0, 0), (1000, 0), (1000, 500), (0, 500)],
        close=True,
        dxfattribs={"layer": "A-ROOM"},
    )
    modelspace.add_lwpolyline(
        [(0, 1000, 0, 0, 0.25), (1000, 1000)],
        dxfattribs={"layer": "A-BULGE"},
    )
    modelspace.add_polyline2d(
        [(1200, 0), (1500, 0), (1500, 300)],
        close=False,
        dxfattribs={"layer": "A-POLYLINE"},
    )
    modelspace.add_arc((0, 2000), radius=250, start_angle=0, end_angle=90, dxfattribs={"layer": "A-ARC"})
    modelspace.add_circle((1500, 500), radius=50, dxfattribs={"layer": "A-EQUIP"})
    block = document.blocks.new("SAMPLE_CABINET")
    block.add_lwpolyline([(0, 0), (200, 0), (200, 100), (0, 100)], close=True)
    modelspace.add_blockref("SAMPLE_CABINET", (2000, 0), dxfattribs={"layer": "A-FURN"})
    modelspace.add_text("annotation", dxfattribs={"layer": "A-NOTES"})
    stream = StringIO()
    document.write(stream)
    return stream.getvalue().encode("utf-8")


def default_layer_map() -> dict[str, str]:
    return {
        "A-WALL": "wall",
        "A-ROOM": "room",
        "A-BULGE": "wall",
        "A-POLYLINE": "wall",
        "A-ARC": "wall",
        "A-EQUIP": "equipment",
        "A-FURN": "furniture",
    }


def test_inspection_reports_units_layers_supported_and_unsupported_entities():
    result = inspect_dxf(make_dxf())

    assert result["source_unit_name"] == "Millimeters"
    assert result["meters_per_unit"] == pytest.approx(0.001)
    assert result["supported_entity_counts"]["LINE"] == 1
    assert result["supported_entity_counts"]["LWPOLYLINE"] == 3
    assert result["supported_entity_counts"]["POLYLINE"] == 1
    assert result["supported_entity_counts"]["ARC"] == 1
    assert result["supported_entity_counts"]["CIRCLE"] == 1
    assert result["supported_entity_counts"]["INSERT"] == 1
    assert result["unsupported_entity_counts"]["TEXT"] == 1
    assert any("A-ROOM" == layer["name"] and layer["requires_mapping"] for layer in result["layers"])
    assert any("unsupported TEXT" in warning for warning in result["warnings"])


def test_import_flattens_supported_entities_expands_insert_and_converts_to_meters():
    content = make_dxf()
    temp_id, inspection, _ = stage_dxf("project-1", "sample.dxf", content)
    staged = dxf_importer.get_staged_dxf(temp_id, "project-1")
    original_content = staged.content

    layout, warnings, scale = import_staged_dxf(
        staged,
        version_label="B",
        unit_scale=None,
        layer_map=default_layer_map(),
    )

    assert scale == pytest.approx(0.001)
    assert layout.version_label == "B"
    assert layout.units == "m"
    assert staged.content == original_content == content
    assert inspection["filename"] == "sample.dxf"
    wall = next(e for e in layout.elements if e.source_ref.layer == "A-WALL")
    assert wall.geometry.kind == "linestring"
    assert wall.geometry.coordinates == [(0.0, 0.0), (1.0, 0.0)]
    room = next(e for e in layout.elements if e.source_ref.layer == "A-ROOM")
    assert room.geometry.kind == "polygon"
    assert max(point[0] for point in room.geometry.coordinates[0]) == pytest.approx(1.0)
    cabinet = next(e for e in layout.elements if e.source_ref.layer == "A-FURN")
    assert cabinet.geometry.kind == "polygon"
    assert min(point[0] for point in cabinet.geometry.coordinates[0]) == pytest.approx(2.0)
    assert any("unsupported TEXT" in warning for warning in warnings)


def test_unitless_drawing_requires_explicit_scale():
    content = make_dxf(unit_code=0)
    temp_id, _, _ = stage_dxf("project-2", "unitless.dxf", content)
    staged = dxf_importer.get_staged_dxf(temp_id, "project-2")
    assert dxf_importer.inspect_dxf(content)["meters_per_unit"] is None

    with pytest.raises(DxfImportError, match="provide unit_scale"):
        import_staged_dxf(staged, version_label="A", unit_scale=None, layer_map=default_layer_map())

    layout, warnings, scale = import_staged_dxf(
        staged,
        version_label="A",
        unit_scale=0.001,
        layer_map=default_layer_map(),
    )
    assert layout.version_label == "A"
    assert scale == pytest.approx(0.001)
    assert any("no recognized unit setting" in warning for warning in warnings)


def test_unmapped_layers_are_skipped_and_reported():
    content = make_dxf()
    temp_id, _, _ = stage_dxf("project-3", "sample.dxf", content)
    staged = dxf_importer.get_staged_dxf(temp_id, "project-3")

    layout, warnings, _ = import_staged_dxf(
        staged,
        version_label="A",
        unit_scale=None,
        layer_map={"A-WALL": "wall"},
    )

    assert {element.source_ref.layer for element in layout.elements} == {"A-WALL"}
    assert any("unmapped layer 'A-ROOM'" in warning for warning in warnings)


def test_staging_is_project_scoped_expires_and_has_a_size_limit(monkeypatch):
    content = make_dxf()
    temp_id, _, _ = stage_dxf("project-4", "sample.dxf", content)
    with pytest.raises(dxf_importer.StagedDxfProjectMismatch):
        dxf_importer.get_staged_dxf(temp_id, "other-project")

    monkeypatch.setattr(dxf_importer, "STAGING_TTL", dxf_importer.timedelta(seconds=-1))
    expired_id, _, _ = stage_dxf("project-4", "expired.dxf", content)
    with pytest.raises(StagedDxfExpired):
        dxf_importer.get_staged_dxf(expired_id, "project-4")

    with pytest.raises(DxfImportError, match="upload limit"):
        inspect_dxf(b"0" * (dxf_importer.MAX_DXF_BYTES + 1))
