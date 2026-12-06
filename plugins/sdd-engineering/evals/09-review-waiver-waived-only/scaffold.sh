#!/usr/bin/env bash
set -euo pipefail
source "$(dirname "$0")/../fixtures/lib.sh"
source "$(dirname "$0")/../fixtures/waivers.sh"
waivers_main
waiver_branch   # the status route only: its missing authorization is waived
