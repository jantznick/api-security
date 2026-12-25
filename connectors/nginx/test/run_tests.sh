#!/usr/bin/env bash
# Lua unit tests for the Nginx connector (no OpenResty required).
# Needs lua5.1 and lua-cjson (Debian/Ubuntu: apt-get install lua5.1 lua-cjson).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
"$(command -v lua5.1 || command -v lua)" "$HERE/redaction_test.lua" "$HERE/.."
"$(command -v lua5.1 || command -v lua)" "$HERE/connection_test.lua" nginx
