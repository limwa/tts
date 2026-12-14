#!/usr/bin/env bash
# Usage: version-greater.sh <new> <old>
# Exits 0 only when <new> is strictly greater than <old>. Both must be plain
# x.y.z versions, so empty or "null" inputs fail instead of comparing equal.
set -euo pipefail

new="${1:-}"
old="${2:-}"
plain='^[0-9]+\.[0-9]+\.[0-9]+$'

for v in "$new" "$old"; do
  if ! printf '%s\n' "$v" | grep -Eq "$plain"; then
    echo "error: '$v' is not a plain x.y.z version" >&2
    exit 2
  fi
done

[ "$new" != "$old" ] && [ "$(printf '%s\n%s\n' "$new" "$old" | sort -V | tail -n1)" = "$new" ]
