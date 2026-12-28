#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
bash start.sh
curl -fsS -H 'Content-Type: application/json' -d '{"email":"staging-check@example.invalid"}' http://127.0.0.1:3181/api/auth/forgot-password | grep -q '"success":true'
echo 'Staging HTTP dan API OK'
if [[ -n ${CRM_HOST:-} && -n ${CRM_IP:-} ]] && [[ $(getent ahostsv4 "$CRM_HOST" | awk '{print $1}' | sort -u) == "$CRM_IP" ]]; then
  bash domain.sh
else
  echo 'Staging aktif di 127.0.0.1:3181. HTTPS menunggu DNS.'
fi
