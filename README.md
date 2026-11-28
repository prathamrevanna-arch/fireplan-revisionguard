# fireplan-revisionguard
Revision-aware fire safety floor plan review with deterministic geometry checks, AI-assisted correction proposals, and regression verification.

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
