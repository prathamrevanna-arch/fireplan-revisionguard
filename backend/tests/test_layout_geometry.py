import json
from pathlib import Path

import pytest

from backend.app.engine.geometry import (
    GeometryValidationError,
    from_shapely,
    to_shapely,
    validate_geometry,
)
from backend.app.models.layout import GeometrySpec, LayoutDocument

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / "fixtures" / "layouts"


def test_both_c03_layouts_load_with_the_shared_model():
    version_a = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vA.json").read_text(encoding="utf-8-sig")
    )
    version_b = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )
    assert version_a.version_label == "A"
    assert version_b.version_label == "B"
    assert version_a.units == version_b.units == "m"
    assert (
        next(
            element for element in version_a.elements if element.type == "room"
        ).properties.occupiable
        is True
    )
    assert (
        next(
            element for element in version_b.elements if element.id == "FURN-012"
        ).properties.movable
        is True
    )


def test_polygon_conversion_round_trips_without_changing_coordinates():
    spec = GeometrySpec(
        kind="polygon", coordinates=[[[0, 0], [3, 0], [3, 2], [0, 2], [0, 0]]]
    )
    converted = to_shapely(spec)
    returned = from_shapely(converted)
    assert returned.kind == "polygon"
    assert returned.coordinates == spec.coordinates


def test_layout_validation_returns_a_copy_and_does_not_change_source():
    source = LayoutDocument.model_validate_json(
        (FIXTURES / "c03_vB.json").read_text(encoding="utf-8-sig")
    )
    validated, warnings = validate_geometry(source)
    assert validated is not source
    assert validated.elements[0] is not source.elements[0]
    assert warnings == []
    assert source.warnings == []


def test_multi_piece_bow_tie_repair_is_rejected():
    raw = {
        "layout_version_id": "invalid-layout",
        "version_label": "B",
        "units": "m",
        "bounds": [0, 0, 3, 3],
        "elements": [
            {
                "id": "BAD-POLY",
                "type": "room",
                "geometry": {
                    "kind": "polygon",
                    "coordinates": [[[0, 0], [2, 2], [0, 2], [2, 0], [0, 0]]],
                },
            }
        ],
    }
    layout = LayoutDocument.model_validate(raw)
    with pytest.raises(
        GeometryValidationError, match="cannot be repaired as one valid Polygon"
    ):
        validate_geometry(layout)


def test_geometry_kind_is_restricted_to_the_agreed_lowercase_values():
    with pytest.raises(ValueError):
        GeometrySpec.model_validate(
            {"kind": "line_string", "coordinates": [[0, 0], [1, 1]]}
        )


def test_duplicate_element_ids_are_rejected():
    raw = json.loads((FIXTURES / "c03_vA.json").read_text(encoding="utf-8-sig"))
    raw["elements"].append(raw["elements"][0])
    with pytest.raises(ValueError, match="unique"):
        LayoutDocument.model_validate(raw)


from fastapi import HTTPException

from backend.app import db
from backend.app.routers.projects import (
    LayoutUpload,
    ProjectCreate,
    create_project,
    upload_layout,
)


def test_layout_upload_returns_422_for_repair_that_splits_geometry(
    tmp_path, monkeypatch
):
    monkeypatch.setattr(db, "DB_PATH", tmp_path / "test.sqlite3")
    db.init_db()
    project = create_project(ProjectCreate(name="geometry-test"))
    layout = LayoutDocument.model_validate(
        {
            "layout_version_id": "bad-vb",
            "version_label": "B",
            "units": "m",
            "bounds": [0, 0, 3, 3],
            "elements": [
                {
                    "id": "bowtie",
                    "type": "room",
                    "geometry": {
                        "kind": "polygon",
                        "coordinates": [[[0, 0], [2, 2], [0, 2], [2, 0], [0, 0]]],
                    },
                }
            ],
        }
    )
    with pytest.raises(HTTPException) as error:
        upload_layout(project["project_id"], LayoutUpload(layout=layout))
    assert error.value.status_code == 422


def test_project_response_uses_layout_version_id_names(tmp_path, monkeypatch):
    from backend.app import db
    from backend.app.routers.projects import ProjectCreate, create_project, get_project

    monkeypatch.setattr(db, "DB_PATH", tmp_path / "project-response.sqlite3")
    db.init_db()
    created = create_project(ProjectCreate(name="response-test"))
    result = get_project(created["project_id"])
    assert result["layout_a_version_id"] is None
    assert result["layout_b_version_id"] is None
    assert "layout_a_id" not in result
    assert "layout_b_id" not in result

