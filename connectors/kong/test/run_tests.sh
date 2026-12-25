#!/usr/bin/env bash
# Lua unit tests for the Kong plugin (no Kong required). Same needs as the Nginx tests.
set -euo pipefail
CONNECTORS="$(cd "$(dirname "$0")/../.." && pwd)"
PLUGIN="$CONNECTORS/kong/kong/plugins/apiglimpse"
cmp "$CONNECTORS/nginx/redaction.lua" "$PLUGIN/redaction.lua" # one rule, two copies
cmp "$CONNECTORS/nginx/redaction_words.lua" "$PLUGIN/redaction_words.lua"
"$(command -v lua5.1 || command -v lua)" "$CONNECTORS/nginx/test/redaction_test.lua" "$PLUGIN"
"$(command -v lua5.1 || command -v lua)" "$CONNECTORS/nginx/test/connection_test.lua" kong
