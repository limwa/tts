#!/usr/bin/env bash
# Prints the app version (x.y.z) as of a git ref, or of the working tree when
# no ref is given. Exits non-zero when no valid version is found.
#
# The app version lives in apps/frontend/package.json. `main` still has the
# pre-monorepo layout, where it lives in the root package.json, so that is the
# fallback until the monorepo reaches `main`.
set -euo pipefail

ref="${1:-}"

read_file() {
  if [ -n "$ref" ]; then
    git show "$ref:$1" 2>/dev/null
  else
    cat "$1" 2>/dev/null
  fi
}

for path in apps/frontend/package.json package.json; do
  version="$(read_file "$path" | jq -r '.version // empty' 2>/dev/null || true)"
  if [ -n "$version" ]; then
    if ! printf '%s\n' "$version" | grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$'; then
      echo "error: version '$version' in ${ref:+$ref:}$path is not plain x.y.z" >&2
      exit 1
    fi
    printf '%s\n' "$version"
    exit 0
  fi
done

echo "error: no version found in apps/frontend/package.json or package.json${ref:+ at $ref}" >&2
exit 1
