from __future__ import annotations

from io import BytesIO, StringIO
from pathlib import Path

import ezdxf
import pytest
from ezdxf import units
from fastapi import HTTPException, UploadFile

from backend.app import db
from backend.app.engine.rules import run_all_rules
from backend.app.routers.projects import (
    DxfImportRequest,
    ProjectCreate,
    create_project,
    get_project,
    import_dxf_upload,
    inspect_dxf_upload,
)


def make_room_and_corridor_dxf() -> bytes:
    document = ezdxf.new("R2013")
    document.units = units.M
    modelspace = document.modelspace()
    modelspace.add_lwpolyline(
        [(0, 0), (4, 0), (4, 4), (0, 4)],
        close=True,
        dxfattribs={"layer": "ROOMS"},
    )
    modelspace.add_lwpolyline(
        [(4, 1), (10, 1), (10, 3), (4, 3)],
        close=True,
        dxfattribs={"layer": "CORRIDORS"},
    )
    stream = StringIO()
    document.write(stream)
    return stream.getvalue().encode("utf-8")


def test_dxf_inspect_import_saves_layout_that_real_rules_can_read(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "dxf-api.sqlite3")
    db.init_db()
    project = create_project(ProjectCreate(name="DXF import test"))
    project_id = project["project_id"]
    content = make_room_and_corridor_dxf()

    inspection = inspect_dxf_upload(
        project_id,
        UploadFile(filename="sample.dxf", file=BytesIO(content)),
    )
    assert inspection["source_unit_name"] == "Meters"
    assert inspection["temp_file_id"]
    assert {layer["name"] for layer in inspection["layers"] if layer["requires_mapping"]} == {
        "ROOMS", "CORRIDORS"
    }

    imported = import_dxf_upload(
        project_id,
        DxfImportRequest.model_validate({
            "temp_file_id": inspection["temp_file_id"],
            "version_label": "B",
            "layer_map": {"ROOMS": "room", "CORRIDORS": "corridor"},
        }),
    )

    assert imported["version_label"] == "B"
    assert imported["layout"]["units"] == "m"
    assert imported["unit_scale_m_per_drawing_unit"] == pytest.approx(1.0)
    assert len(imported["layout"]["elements"]) == 2
    assert get_project(project_id)["layout_b_version_id"] == imported["layout_version_id"]
    from backend.app.models.layout import LayoutDocument
    from backend.tests.mocks import default_rule_config

    layout = LayoutDocument.model_validate(imported["layout"])
    findings = run_all_rules(layout, default_rule_config())
    assert {finding.rule_id for finding in findings} == {
        "CORRIDOR_CLEARANCE", "EXIT_REACHABILITY"
    }


def test_dxf_inspection_rejects_wrong_extension_and_empty_upload(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "dxf-errors.sqlite3")
    db.init_db()
    project = create_project(ProjectCreate(name="DXF error test"))

    with pytest.raises(HTTPException) as wrong_extension:
        inspect_dxf_upload(
            project["project_id"], UploadFile(filename="plan.pdf", file=BytesIO(b"not dxf"))
        )
    assert wrong_extension.value.status_code == 415

    with pytest.raises(HTTPException) as empty_file:
        inspect_dxf_upload(
            project["project_id"], UploadFile(filename="empty.dxf", file=BytesIO(b""))
        )
    assert empty_file.value.status_code == 422


def test_import_rejects_layer_mapping_that_cannot_make_any_elements(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "dxf-map-errors.sqlite3")
    db.init_db()
    project = create_project(ProjectCreate(name="DXF mapping test"))
    inspection = inspect_dxf_upload(
        project["project_id"],
        UploadFile(filename="sample.dxf", file=BytesIO(make_room_and_corridor_dxf())),
    )

    with pytest.raises(HTTPException) as invalid_import:
        import_dxf_upload(
            project["project_id"],
            DxfImportRequest.model_validate({
                "temp_file_id": inspection["temp_file_id"],
                "version_label": "A",
                "layer_map": {"ROOMS": "door"},
            }),
        )
    assert invalid_import.value.status_code == 422


def test_controlled_millimeter_sample_imports_into_the_real_rule_engine(tmp_path, monkeypatch):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "dxf-sample.sqlite3")
    db.init_db()
    project = create_project(ProjectCreate(name="Controlled DXF sample"))
    sample_path = Path(__file__).parents[2] / "fixtures" / "layouts" / "dxf_sample_mm.dxf"
    inspection = inspect_dxf_upload(
        project["project_id"],
        UploadFile(filename=sample_path.name, file=BytesIO(sample_path.read_bytes())),
    )
    assert inspection["source_unit_name"] == "Millimeters"

    imported = import_dxf_upload(
        project["project_id"],
        DxfImportRequest.model_validate({
            "temp_file_id": inspection["temp_file_id"],
            "version_label": "B",
            "layer_map": {
                "A-ROOMS": "room",
                "A-CORRIDOR": "corridor",
                "A-EXIT-ROUTE": "exit_route",
                "A-FURNITURE": "furniture",
            },
        }),
    )
    assert imported["unit_scale_m_per_drawing_unit"] == pytest.approx(0.001)
    assert len(imported["layout"]["elements"]) == 4
    assert all(element["geometry"]["coordinates"] for element in imported["layout"]["elements"])

    from backend.app.engine.profiles import SAFEREV_DEMO_ILLUSTRATIVE_V1
    from backend.app.routers.analysis import CheckRequest, check_project

    checked = check_project(
        project["project_id"],
        CheckRequest(
            layout_version_id=imported["layout_version_id"],
            profile_version_id=SAFEREV_DEMO_ILLUSTRATIVE_V1.profile_version_id,
        ),
    )
    assert checked["layout_version_id"] == imported["layout_version_id"]
    assert checked["findings"]
