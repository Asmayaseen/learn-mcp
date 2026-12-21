#!/usr/bin/env bash
set -euo pipefail

fail=0

if [ ! -d "src" ] || [ ! -d "widgets" ]; then
  echo "FAIL: missing src or widgets directory" >&2
  exit 1
fi

if grep -rnE "(@neondatabase|from ['\"]pg['\"]|BETTER_AUTH_SECRET|NEON_SHARED_OWNER_URL|NEON_ENTERPRISE_OWNER_URL)" widgets/; then
  echo "FAIL [widgets-no-db-or-secrets]" >&2
  fail=1
fi

if grep -rnE "import .* from ['\"](pg|@neondatabase/)" src/index.ts; then
  echo "FAIL [no-direct-db-driver-in-tools]" >&2
  fail=1
fi

if [ "$fail" -ne 0 ]; then
  exit 1
fi

echo "PASS: All architecture boundary checks passed."