#!/bin/sh
# The CRM backup container is isolated from the internet. No email is sent here.
set -eu
umask 077
cd /backups
export PGCONNECT_TIMEOUT=12
sql() { psql -X -qAt -v ON_ERROR_STOP=1 -h db -U crm -d crm -c "$1"; }

cycle() {
  # Use the DB clock, including on Alpine without zoneinfo. Catch up after downtime.
  stamp=$(sql "SELECT to_char(now() AT TIME ZONE 'Asia/Jakarta','YYYYMMDDHH24MI')")
  case "$stamp" in *[!0-9]*|'') exit 1;; esac
  [ "${#stamp}" -eq 12 ]
  month=$(printf %.6s "$stamp")
  today=$(printf %.8s "$stamp")
  if [ "$stamp" -ge "${month}010200" ] && [ "$(cat .crm-month 2>/dev/null || true)" != "$month" ]; then
    base="crm-monthly-$month"
    if [ ! -s "$base.dump" ] || [ ! -s "$base.tgz" ]; then
      pg_dump -h db -U crm -Fc crm > "$base.dump.tmp"
      pg_restore -l "$base.dump.tmp" >/dev/null
      tar -czf "$base.tgz.tmp" -C /photos .
      tar -tzf "$base.tgz.tmp" >/dev/null
      mv "$base.tgz.tmp" "$base.tgz"
      mv "$base.dump.tmp" "$base.dump"
    fi
    printf '%s\n' "$month" > .crm-month.tmp
    mv .crm-month.tmp .crm-month
    echo "CRM monthly backup OK $month"
  fi
  if [ "$stamp" -ge "${today}0310" ] && [ "$(cat .crm-audit-day 2>/dev/null || true)" != "$today" ]; then
    sql "SET lock_timeout='5s'; SET statement_timeout='120s';
      DELETE FROM audit_log_entries WHERE created_at <
        ((now() AT TIME ZONE 'Asia/Jakarta') - interval '3 months' - interval '7 hours');"
    printf '%s\n' "$today" > .crm-audit-day.tmp
    mv .crm-audit-day.tmp .crm-audit-day
    echo "CRM audit retention OK $today"
  fi
}
while :; do
  # A failing command must abort the cycle before marking work as complete.
  set +e
  ( set -e; cycle )
  result=$?
  set -e
  if [ "$result" -ne 0 ]; then echo "CRM maintenance failed ($result)" >&2; fi
  sleep 300
done
