# Contributing

Thanks for helping with Kernel Nutritivo. It started as the Red Bytes team's hackathon
prototype (see the README's Team / Credits section), so please keep those credits, the
LICENSE and the Spanish README in `docs/` as they are when you change other things.

## Set up

You need Node 24, Docker with Compose v2 and, for the Python tests, Python 3.12 or newer.

```bash
cd backend && docker compose up --build -d && cd ..   # Postgres + seed + API on :8000
npm ci
npm run dev                                           # web app on :5173
```

Create the first staff account as shown in the README, then sign in. The dataset in
`data/` is simulated. **Never commit real names, emails, donor records or any `.env`
file**: only the `.env.example` files belong in git.

## Before you open a pull request

Run what CI runs:

```bash
npm run lint
npm test
npm run build
python -m pytest tests/backend -q
(cd backend/etl/Document_LLM && python -m pytest tests -q)
```

With the dev stack running, the browser checks need Chrome, Chromium or Edge (set
`CHROME_PATH` if it is not found):

```bash
npm run verificar:datos
npm run verificar:acceso
npm run verificar
npm run verificar:flujo
```

To check the release path, build both images and run `scripts/smoke-release.mjs` against
the release bundle. The `docker` job in `.github/workflows/ci.yml` shows the exact steps.

## Commits and pull requests

- Branch from `main` and open a pull request. Do not push to `main` directly.
- Use [Conventional Commits](https://www.conventionalcommits.org/): `feat:`, `fix:`,
  `docs:`, `test:`, `build:`, `ci:`, `chore:`, with an optional scope such as `fix(ui):`.
- Keep each commit small and passing the tests, and keep a pull request to one topic.
- Add a line under `## [Unreleased]` in `CHANGELOG.md` for anything a user would notice.
- Do not commit build output (`dist/`, `salida/`), generated screenshots or large binaries.

## Releases

Versions follow [Semantic Versioning](https://semver.org/). While the major version is 0,
a minor release may change the API or the schema.

1. In a pull request, set the version with `npm version X.Y.Z --no-git-tag-version` and
   move the `Unreleased` notes in `CHANGELOG.md` under a new `## [X.Y.Z] - YYYY-MM-DD`
   heading. Merge it.
2. Tag the merge commit on `main` and push the tag: `git tag vX.Y.Z && git push origin vX.Y.Z`.
3. `.github/workflows/release.yml` checks that the tag matches `package.json` and the
   changelog, reruns CI, pushes `food-bank-imbabura-api` and `food-bank-imbabura-web` to
   GHCR, builds the compose bundle and `SHA256SUMS`, smoke-tests the pushed images from an
   empty directory and publishes the GitHub Release.

The workflow uses only the built-in `GITHUB_TOKEN`. If a future step needs a secret, store
it in the repository's GitHub Secrets and never in the code.

To refresh `docs/demo.gif`, start the release bundle, run `node scripts/grabar-demo.mjs`,
then `docker compose down -v`.
