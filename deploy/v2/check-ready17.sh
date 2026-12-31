#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
sudo -v
python3 verify-isolation.py
sudo -n docker compose -p salesapp-unified -f compose.yaml exec -T db psql -X -qAt -v ON_ERROR_STOP=1 -U crm -d crm < check-ready17.sql
