#!/bin/bash

# Translation parity report script
# Compares the locale files of front-core, admin-front and id-front and prints the
# keys that at least one locale lacks. Gaps don't fail the script.

set -o pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"

# Colors for output
RED='\033[0;31m'
GREEN='\033[0;32m'
BLUE='\033[0;34m'
NC='\033[0m' # No Color

show_usage() {
  cat <<EOF
Usage: $0 [options]

Options:
  -h, --help              Show this help message
  -q, --quiet             Suppress verbose output (prints table only)

Output:
  One block for each set (front-core, admin-front, id-front), headed by
  path|<locale>|... Only rows where a locale lacks the key are included.
  front-core and admin-front compare en-GB, de-DE, fr-FR, nl-NL and uk-UA.
  admin-front adds the app's own files; id-front compares the files it has.

Exit codes:
  0  the report was made, with or without gaps
  1  a locale file is missing or can't be read, or an option is unknown
EOF
}

main() {
  local quiet_flag=""

  while [[ $# -gt 0 ]]; do
    case $1 in
      -h|--help)
        show_usage
        exit 0
        ;;
      -q|--quiet)
        quiet_flag="true"
        shift
        ;;
      *)
        echo -e "${RED}Unknown option: $1${NC}" >&2
        show_usage >&2
        exit 1
        ;;
    esac
  done

  if [[ -z "$quiet_flag" ]]; then
    echo -e "${BLUE}Generating translation parity report...${NC}" >&2
  fi

  node "$SCRIPT_DIR/translation-report.mjs" ${quiet_flag:+--quiet}

  local rc=$?
  if [[ $rc -ne 0 ]]; then
    echo -e "${RED}Failed to generate translation report${NC}" >&2
    exit $rc
  fi

  if [[ -z "$quiet_flag" ]]; then
    echo -e "${GREEN}Translation parity report generated${NC}" >&2
  fi
}

main "$@"
