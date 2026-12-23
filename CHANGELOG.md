# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses
[Semantic Versioning](https://semver.org/spec/v2.0.0.html). While the major version is 0
the project is a prototype, and any minor release may change the API or the database schema.

## [Unreleased]

## [0.1.1] - 2026-12-23

First published release. The `v0.1.0` tag exists, but its release workflow stopped before
publishing anything, so 0.1.1 is the first version with images and a download bundle.

### Fixed

- Release workflow: `docker push` progress no longer leaks into the step outputs and the
  release notes.

## [0.1.0] - 2026-12-22

First tagged release of the prototype built by **Red Bytes** at the Hackathon de Innovación
Aplicada (Yachay Tech, 18–20 September 2026), where it won 2nd place, for the Fundación
Banco de Alimentos Imbabura challenge *"Automatización de trazabilidad y reportes"*.

Team: iceorsantiago, William Garzon ([@RecHashhh](https://github.com/RecHashhh)),
Ariel Pincay ([@arielpincayy](https://github.com/arielpincayy)) and Carlos. See the
README's Team / Credits section for who built what.

### Added

- Accounts with three roles (food bank staff, donor/partner, receiving organization),
  hashed passwords and server-side sessions, with data scoped by role on the server and
  in the browser.
- Workbook ingestion (`.xlsx`/`.xlsm`) checked by 19 validation rules before it is saved
  to PostgreSQL. An invalid upload keeps the last valid dataset.
- Forms for incoming donations and deliveries, with stock and date checks in one
  transaction.
- 10-step traceability chain per lot, receipt or delivery note, with each step marked as
  evidenced, derived or without evidence.
- Printable QR labels and QR checkpoints, recording who confirmed each step and when.
- Automatic per-donor impact reports with a folio and a reproducible SHA-256 fingerprint.
- Exports: styled Excel report, Power BI-ready workbook, CSV, JSON and a printable
  document.
- Donor portal and "my impact" views for donors and receiving organizations.
- Document_LLM, a separate CLI that extracts lot/product records from heterogeneous donor
  files and learns reusable mapping rules.
- Release packaging: `food-bank-imbabura-api` and `food-bank-imbabura-web` images on
  GHCR, and a compose bundle (`kernel-nutritivo-0.1.0.tar.gz` with `SHA256SUMS`) that
  starts the whole stack with `docker compose up -d`.
- Simulated, anonymized dataset (24 donors, 721 lots, 934 delivery lines).

### Known limitations

- **Demo only.** The API runs Flask's development server, the bundled database password
  is a local default, and on a fresh database anyone who can reach the app can create the
  first staff account. The release compose file binds only to 127.0.0.1.
- Not piloted with the foundation and not deployed to production. Only simulated data.
- PDF output is the browser's print-to-PDF.
- The main JavaScript bundle is about 1 MB (no code splitting yet).
- Document_LLM output is not yet wired into the web app.

[Unreleased]: https://github.com/iceorsantiago/food-bank-imbabura/compare/v0.1.1...HEAD
[0.1.1]: https://github.com/iceorsantiago/food-bank-imbabura/releases/tag/v0.1.1
[0.1.0]: https://github.com/iceorsantiago/food-bank-imbabura/releases/tag/v0.1.0
