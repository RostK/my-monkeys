#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
source "$(dirname "$0")/../fixtures/waivers.sh"
waivers_main
waiver_branch with-members   # the status route (waived) and the members route (not waived)
