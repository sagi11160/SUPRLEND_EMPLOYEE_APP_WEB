#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
OUTPUT_FILE="${ROOT_DIR}/docs/LOC_REPORT.md"
TMP_FILE="$(mktemp)"

cleanup() {
  rm -f "${TMP_FILE}"
}
trap cleanup EXIT

cd "${ROOT_DIR}"

# Count only source/documentation files that are handwritten and relevant.
mapfile -t FILES < <(
  rg --files \
    -g '!node_modules/**' \
    -g '!.next/**' \
    -g '!out/**' \
    -g '!dist/**' \
    -g '!build/**' \
    -g '!coverage/**' \
    -g '!functions/lib/**' \
    -g '!docs/LOC_REPORT.md' \
    -g '!**/*.min.js' \
    -g '!**/*.min.css' \
    -g '!package-lock.json' \
    -g '!yarn.lock' \
    -g '!pnpm-lock.yaml' \
    -g '*.ts' \
    -g '*.tsx' \
    -g '*.js' \
    -g '*.jsx' \
    -g '*.json' \
    -g '*.css' \
    -g '*.md' \
    -g '*.yml' \
    -g '*.yaml'
)

if [[ ${#FILES[@]} -eq 0 ]]; then
  echo "No files found for LOC report." >&2
  exit 1
fi

TOTAL=0
for file in "${FILES[@]}"; do
  if [[ "${file}" == "docs/LOC_REPORT.md" ]]; then
    continue
  fi
  # shellcheck disable=SC2002
  lines="$(cat "${file}" | wc -l | tr -d ' ')"
  TOTAL=$((TOTAL + lines))
  printf "%s\t%s\n" "${lines}" "${file}" >> "${TMP_FILE}"
done

{
  echo "# LOC Report"
  echo
  echo "- Generated at: $(date -u +"%Y-%m-%d %H:%M:%S UTC")"
  echo "- Counting scope: handwritten source/docs/config files"
  echo "- Excluded: node_modules, build/dist/out/.next, generated/minified/lock files"
  echo "- Total LOC: **${TOTAL}**"
  echo
  echo "| LOC | File |"
  echo "|---:|:---|"
  sort -nr "${TMP_FILE}" | while IFS=$'\t' read -r lines file; do
    echo "| ${lines} | \`${file}\` |"
  done
} > "${OUTPUT_FILE}"

echo "LOC report written to ${OUTPUT_FILE} (total=${TOTAL})"
