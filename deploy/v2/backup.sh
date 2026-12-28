#!/bin/sh
set -eu
umask 077
while true; do
  base=/backups/crm-$(date -u +%Y%m%d-%H%M%S)
  pg_dump -h db -U crm -Fc crm > "$base.dump.tmp"
  pg_restore -l "$base.dump.tmp" >/dev/null
  tar -czf "$base.tgz.tmp" -C /photos .
  mv "$base.tgz.tmp" "$base.tgz"
  mv "$base.dump.tmp" "$base.dump"
  find /backups -type f -name 'crm-*' -mtime +6 -delete
  sleep 86400
done
