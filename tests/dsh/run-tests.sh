#!/usr/bin/env bash
# Run the DeepSeek Harness (DSH) plugin test suite.
#
# The suite is plain Node with the built-in test runner and needs no
# dependencies. It builds the DSH bundle into a temporary directory, so no
# installation or running harness is required.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "$0")" && pwd)"
REPO_ROOT="$(cd "$SCRIPT_DIR/../.." && pwd)"

echo "========================================"
echo " DeepSeek Harness Plugin Test Suite"
echo "========================================"
echo ""
echo "Repository: $REPO_ROOT"
echo "Node: $(node --version)"
echo ""

# Each file runs in its own process: `node --test <dir>` spawns children, which
# some sandboxes forbid.
status=0
for test_file in "$SCRIPT_DIR"/test-*.mjs; do
    echo "--- $(basename "$test_file")"
    if ! node "$test_file"; then
        status=1
    fi
    echo ""
done

if [ "$status" -ne 0 ]; then
    echo "FAILED"
    exit "$status"
fi

echo "All DSH plugin tests passed."
