# Kernel Nutritivo — Food traceability and impact reports for the Imbabura Food Bank

[![CI](../../actions/workflows/ci.yml/badge.svg)](../../actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/iceorsantiago/food-bank-imbabura)](../../releases/latest)

A web application that tracks recovered food from the donor to the community organization
that receives it, and generates a personalized impact report for each donor without anyone
assembling it by hand.

![Demo: a staff user signs in, uploads the simulated workbook, which passes validation and prepares one report per donor, traces lot LOT-00001 and confirms a QR checkpoint, then opens a generated donor impact report](docs/demo.gif)

> **Status: hackathon prototype.** Built in roughly three days (18–20 September 2026) for a
> challenge set by the Fundación Banco de Alimentos Imbabura (Ecuador). It runs end to end
> against PostgreSQL with **simulated data only**. It has not been piloted with the foundation
> or deployed to production. The user interface and most code comments are in Spanish.

## Download and run

Each [release](../../releases) has a small bundle (compose file, database schema and the
simulated workbook) that runs the published Docker images from GHCR. You need Docker with
Compose v2 and nothing else.

```bash
VERSION=0.1.1
curl -fLO https://github.com/iceorsantiago/food-bank-imbabura/releases/download/v$VERSION/kernel-nutritivo-$VERSION.tar.gz
curl -fLO https://github.com/iceorsantiago/food-bank-imbabura/releases/download/v$VERSION/SHA256SUMS
sha256sum -c SHA256SUMS
tar xzf kernel-nutritivo-$VERSION.tar.gz && cd kernel-nutritivo-$VERSION
docker compose up -d
```

Open <http://localhost:8080> (set `WEB_PORT` to use another port). Postgres starts, the
simulated workbook is imported, then the API and the web app come up. That takes about 15
seconds. On a fresh database, create the first staff account:

```bash
curl -X POST localhost:8080/api/usuarios -H 'Content-Type: application/json' \
  -d '{"correo":"operaciones@bancoalimentos.org","clave":"kernel-demo-2026","rol":"fundacion","nombre":"Operaciones"}'
```

Stop and delete everything, data included, with `docker compose down -v`.

> **Demo only.** The API runs Flask's development server and the database password is a
> local default. **On a fresh database anyone who can reach the app can create the first
> staff account**, so the compose file publishes only `127.0.0.1:8080`. Do not expose it to
> a network or use it with real data.

To work on the code instead, see [Running it locally](#running-it-locally) and
[CONTRIBUTING.md](CONTRIBUTING.md).

## The problem

A food bank receives donations every day, splits them into lots, and delivers them to soup
kitchens, shelters and community centers. Donors want to know what happened to their
contribution. In the challenge brief, that information sat in separate records, and every donor
report had to be put together manually: slow, error-prone, and dependent on one person.

The challenge's key requirement: *once the data is loaded, the system should produce the
final report without a person building it manually.*

## Features

All of these exist in the code and were exercised locally (see [Verification](#verification)):

- **Accounts and role-based scope.** Login with hashed passwords (Werkzeug) and opaque session
  tokens stored in Postgres. Three roles (food bank staff, donor/partner, receiving
  organization). The server trims `/api/datos` by role, and the frontend uses the same scope
  policy (`src/lib/scope/policy.js`) to guard routes and exports. A donor typing another
  donor's URL is redirected.
- **Workbook ingestion with validation.** Upload an `.xlsx`/`.xlsm`. It is parsed in the
  browser (SheetJS) and checked by 19 rules (structure, referential integrity, kilogram
  balances, date order) before it is saved to Postgres through `POST /api/carga`. An invalid
  upload keeps the last valid dataset.
- **Forms for daily operations.** Register incoming donations (`POST /api/ingresos`) and
  deliveries (`POST /api/entregas`). The server checks stock and chronology in a single
  transaction.
- **10-step traceability chain** for any lot, receipt or delivery note (donor → donation →
  reception → quality control → lot → storage → allocation → dispatch → delivery →
  beneficiary). Each step is marked *evidenced*, *derived* or *no evidence*, so gaps are
  visible.
- **QR checkpoints.** Printable QR labels per lot. Scan with a camera (jsQR) or type the code
  to confirm a checkpoint. The server records who confirmed it and when (`POST /api/checkpoints`).
- **Automatic donor reports.** After a valid load, one report per donor is prepared for that
  donor's agreed period. Each report has a folio and a reproducible SHA-256 fingerprint
  (same data, same hash).
- **Exports:** styled Excel report (ExcelJS), a Power BI-ready workbook with named fact and
  dimension tables, CSV, JSON, and a printable document (browser print to PDF).
- **Donor portal** and "my impact" views for donors and receiving organizations.
- **Document_LLM (separate CLI module, not wired into the web app).** It extracts the
  18-field lot/product record from heterogeneous donor files (CSV, Excel, PDF, DOCX). It
  resolves what it can locally (column mappings, product catalog, fuzzy matching) and asks
  an OpenAI-compatible LLM (Groq) only about unknown columns or products. Then it saves the
  answer as a reusable rule, so the next run of the same format costs zero tokens.
  `--rondas 0` runs it fully offline.

## Architecture

```
 React + Vite SPA  ──HTTP/JSON──►  Flask API  ──psycopg2──►  PostgreSQL 16
 (parsing, validation,             (auth, role scope,        (schema, constraints,
  model, reports, exports)          transactions)             SQL views)
                                         ▲
             data/*.xlsm ──► Python ETL ─┘  (one-shot, idempotent seed)

 backend/etl/Document_LLM   standalone CLI: heterogeneous documents → 18-field JSON
```

- `src/lib/` is the engine (ingest, validate, model, trace, metrics, scope, report, export)
  and does not import React.
- `backend/api/` is the Flask API, `backend/db/schema.sql` is the schema, and
  `backend/etl/import_from_excel.py` seeds the database from the workbook.
- `backend/docker-compose.yml` starts Postgres, then runs the ETL, then starts the API. The
  API starts only if the import succeeds.

## Tech stack

| Layer | Tools |
|---|---|
| Frontend | React 19, Vite 8, React Router 7, SheetJS, ExcelJS, qrcode, jsQR, hand-written SVG charts |
| Backend | Python 3.12, Flask 3, psycopg2, pandas, openpyxl |
| Database | PostgreSQL 16 |
| AI module | OpenAI-compatible client (Groq), pdfplumber, OpenCV |
| Tooling | oxlint, `node:test`, pytest, puppeteer-core (browser checks), Docker Compose, GitHub Actions, gitleaks |

## Running it locally

Requirements: Node 24, Docker. Python 3.12+ is needed only for the tests.

```bash
# 1. Backend: Postgres + schema + seed from data/ + API on :8000
cd backend
docker compose up --build -d
curl localhost:8000/api/salud            # {"ok":true}

# 2. Create the first (staff) account. Only the very first account can be created without a session.
curl -X POST localhost:8000/api/usuarios -H 'Content-Type: application/json' \
  -d '{"correo":"operaciones@bancoalimentos.org","clave":"kernel-demo-2026","rol":"fundacion","nombre":"Operaciones"}'

# 3. Frontend on :5173 (talks to http://localhost:8000 by default; see .env.example)
cd ..
npm ci
npm run dev
```

Sign in with that account. Donor and organization accounts can then be created from
*Administración y ayuda → Cuentas y roles* (for example a `benefactor` with `sujeto_id`
`DON-021`, or an `organizacion` with `ORG-006`). The password above is a local demo value. Do
not reuse it anywhere real. To stop and wipe everything, run `docker compose down -v`.

`backend/.env` is optional. Without it, Compose uses the local development connection
string. See `backend/.env.example` and `backend/README.md` for running without Docker.

## Verification

| What | Command | Result (local run) |
|---|---|---|
| Lint | `npm run lint` | 0 errors (style warnings only) |
| Frontend unit tests | `npm test` | 28 passed |
| Production build | `npm run build` | builds (one large-chunk warning) |
| API tests (Flask, fake DB) | `python -m pytest tests/backend -q` | 74 passed |
| Document_LLM tests | `cd backend/etl/Document_LLM && python -m pytest tests -q` | 107 passed |
| Backend image + stack | `docker compose up --build` | ETL seeded 24 donors, 721 lots, 934 delivery lines, 0 drift; API healthy |

With the stack running and demo accounts created, there are also browser and end-to-end
checks. They need a Chrome/Chromium/Edge binary (set `CHROME_PATH` if it is not found
automatically):

| Command | Checks |
|---|---|
| `npm run verificar:datos` | Postgres → validation → model → report → Excel, plus role scoping |
| `npm run verificar:acceso` | Login, module selection, and blocked routes for each role |
| `npm run verificar` | Opens all 26 routes headless and fails on console or page errors |
| `npm run verificar:flujo` | Upload valid and invalid workbooks, automatic reports, search, Excel download, traceability, mobile menu |

The four browser and end-to-end checks above passed locally. CI runs lint, unit tests,
build, both pytest suites, both Docker images, a smoke test of the release bundle and a
gitleaks secret scan. Tags `v*` publish a release (see [CONTRIBUTING.md](CONTRIBUTING.md#releases)).

## Screenshots

Taken from the app running on the simulated dataset.

| Sign-in | Operations overview |
|---|---|
| ![Sign-in](capturas/presentacion/01-acceso.png) | ![Overview](capturas/presentacion/03-panel-fundacion.png) |

| Lot traceability with QR checkpoint | Generated donor report |
|---|---|
| ![Traceability](capturas/presentacion/09-qr-confirmado-evidencia.png) | ![Report](capturas/presentacion/11-informe-documento.png) |

| Role visibility matrix | Donor portal |
|---|---|
| ![Scope](capturas/presentacion/12-matriz-de-alcance.png) | ![Portal](capturas/presentacion/15-portal-del-benefactor.png) |

## Data

`data/base_banco_alimentos_imbabura.xlsm` and `data/recovered_food_simulated.csv` are
**simulated, anonymized datasets**: 24 donors, 240 donations, 721 lots, 934 delivery lines
and 20 receiving organizations. Email addresses use `example.org`, and the people responsible
for each step are generic teams ("Equipo operativo A"). The `Document_LLM/Datasets` files are
synthetic too. The two synthetic PDF fixtures can be regenerated with `generar_documentos.py`.
Nothing in this repository describes real people or real organizations' operations.

## Known limitations

- Prototype: no pilot, no deployment, no load or security testing beyond the automated tests.
- PDF output is the browser's print-to-PDF. The API returns JSON, not files.
- Excel coordinates are tracked while a workbook is parsed but are not persisted after import.
- Document_LLM is a CLI. Feeding its output into `/api/ingresos` is not implemented.
- The main JS bundle is about 1 MB (no code splitting yet).
- More detail, in Spanish: [docs/README.es.md](docs/README.es.md) (the team's original
  README) and [docs/auditoria-ui-trazabilidad.md](docs/auditoria-ui-trazabilidad.md).

## Project context

Built at the **Hackathon de Innovación Aplicada** at Yachay Tech (Urcuquí, Ecuador),
18–20 September 2026, by **Red Bytes**, a team of four. **The project won 2nd place.** The team responded to the challenge
*"Automatización de trazabilidad y reportes"* from the Fundación Banco de Alimentos Imbabura.

## Team / Credits

Red Bytes:

- **iceorsantiago** ([@iceorsantiago](https://github.com/iceorsantiago)): repository setup, initial frontend scaffold, simulated dataset, PostgreSQL schema and ETL
- **William Garzon** ([@RecHashhh](https://github.com/RecHashhh)): most of the frontend (pages, report engine, styles), login and modules, QR checkpoints, screenshots
- **Ariel Pincay** ([@arielpincayy](https://github.com/arielpincayy)): Flask API, form–database integration, Docker setup, role-based accounts
- **Carlos**: Document_LLM extraction module


## License

[MIT](LICENSE) © 2026 iceorsantiago and the Red Bytes team.
