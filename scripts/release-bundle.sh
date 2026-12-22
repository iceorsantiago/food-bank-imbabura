#!/usr/bin/env bash
# Builds the release bundle: compose file, database schema and the simulated workbook,
# packed as kernel-nutritivo-<version>.tar.gz, plus SHA256SUMS.
# Usage: scripts/release-bundle.sh <version without "v"> <output dir>
set -euo pipefail

version="${1:?usage: release-bundle.sh <version> <outdir>}"
outdir="${2:?usage: release-bundle.sh <version> <outdir>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
name="kernel-nutritivo-${version}"

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT
mkdir -p "$work/$name/db" "$work/$name/data" "$outdir"

# Pin the image tag in the bundled compose file to this release.
sed "s/\${VERSION:-[0-9][0-9.]*}/\${VERSION:-${version}}/" "$root/deploy/compose.yml" > "$work/$name/compose.yml"
cp "$root/backend/db/schema.sql" "$work/$name/db/schema.sql"
cp "$root/data/base_banco_alimentos_imbabura.xlsm" "$work/$name/data/"
cp "$root/LICENSE" "$work/$name/LICENSE"

# Reproducible archive: fixed order, owner and mtime.
tar --sort=name --owner=0 --group=0 --numeric-owner --mode='u+rwX,go+rX,go-w' --mtime='2026-01-01 00:00Z' \
  -C "$work" -czf "$outdir/$name.tar.gz" "$name"
(cd "$outdir" && sha256sum "$name.tar.gz" > SHA256SUMS)
echo "Wrote $outdir/$name.tar.gz and $outdir/SHA256SUMS"
