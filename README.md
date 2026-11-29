# SafeRev
Compare building plan revisions, understand safety checks, and review suggested changes in one clear workspace.

## First run

From the repository root, create a private local environment file:

```powershell
Copy-Item .env.example .env
notepad .env
```

Set `AGNES_API_KEY` in `.env` to the key issued for your account if you want to use AI suggestions. Keep that file local; Git ignores it. The workspace, C03 sample, comparisons, and deterministic safety checks run without an Agnes key, but requesting an AI suggestion needs a valid key.

## Run the C03 viewer locally

From the repository root, install the backend requirements and start the API:

```powershell
python -m pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --reload
```

In a second terminal, start the frontend:

```powershell
cd frontend
npm ci
npm run dev
```

Open the local address printed by Vite and choose **Load and check C03**. The preview uploads both fixtures to a local project, then uses the API's real compare and rule results. Frontend checks run with `npm test` and the production TypeScript/build check runs with `npm run build`.

## Inspect and import a DXF drawing

In the preview, choose a `.dxf` file and select **Inspect drawing**. The app reports the drawing units, layers, and supported or unsupported entities. Choose what each useful layer represents, confirm the conversion to meters, then select **Import and check plan**. The imported, saved plan appears in the floor-plan viewer with the backend's rule findings.

The controlled millimeter sample is `fixtures/layouts/dxf_sample_mm.dxf`. The MVP reads `LINE`, `LWPOLYLINE`, `POLYLINE`, `ARC`, `CIRCLE`, and `INSERT`; inserted blocks are expanded and curves are approximated within 5 mm. Other entity types are skipped with warnings. The upload limit is 20 MiB. Inspected files are held temporarily in memory for 15 minutes and are removed after a successful import; the original drawing is never changed. Drawings with no recognized `$INSUNITS` value need a meters-per-drawing-unit value before import.

The two API stages are `POST /api/v1/projects/{id}/layouts/dxf/inspect` (multipart field `file`) and `POST /api/v1/projects/{id}/layouts/dxf/import` (JSON fields `temp_file_id`, `version_label`, optional `unit_scale`, and `layer_map`).
