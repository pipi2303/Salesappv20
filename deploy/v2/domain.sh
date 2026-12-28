#!/bin/bash
set -euo pipefail
host=${CRM_HOST:?Set CRM_HOST}
ip=${CRM_IP:?Set CRM_IP}
[[ "$host" =~ ^[a-zA-Z0-9.-]+$ ]] || exit 1
[[ $(getent ahostsv4 "$host" | awk '{print $1}' | sort -u) == "$ip" ]] || { echo "DNS A $host belum mengarah langsung ke $ip"; exit 1; }
curl -fsS http://127.0.0.1:3181/ >/dev/null
pid=$(pgrep -xo caddy)
cid=$(sed -nE 's/.*docker-([a-f0-9]{64}).scope/\1/p' "/proc/$pid/cgroup")
[[ -n "$cid" ]]
sudo -v
[[ $(sudo docker inspect -f '{{.HostConfig.NetworkMode}}' "$cid") == host ]] || { echo 'Periksa network Caddy'; exit 1; }
file=$(sudo docker inspect -f '{{range .Mounts}}{{if eq .Type "bind"}}{{if eq .Destination "/etc/caddy/Caddyfile"}}{{println .Source}}{{else if eq .Destination "/etc/caddy"}}{{println .Source}}{{end}}{{end}}{{end}}' "$cid")
[[ -n "$file" && "$file" != *$'\n'* ]]
if sudo test -d "$file"; then file="$file/Caddyfile"; fi
sudo test -f "$file"
conf=/etc/caddy/Caddyfile
umask 077
tmp=$(mktemp -d)
trap 'rm -f "$tmp/live" "$tmp/disk" "$tmp/new"; rmdir "$tmp"' EXIT
curl -fsS http://127.0.0.1:2019/config/ > "$tmp/live"
sudo docker exec "$cid" caddy adapt --config "$conf" --adapter caddyfile > "$tmp/disk"
python3 - "$tmp" <<'PY'
import json,sys
d=sys.argv[1]
if json.load(open(d+'/live'))!=json.load(open(d+'/disk')):
    sys.exit("Konfigurasi aktif berbeda dari Caddyfile. Tidak ada perubahan.")
PY
if ! sudo grep -Fqx "$host {" "$file"; then
  sudo cat "$file" > "$tmp/new"
  printf '\n%s {\n    header X-Robots-Tag "noindex, nofollow"\n    reverse_proxy 127.0.0.1:3181\n}\n' "$host" >> "$tmp/new"
  sudo docker exec -i "$cid" caddy validate --config - --adapter caddyfile < "$tmp/new"
  bak="/root/Caddyfile.salescrm.$(date +%s)"
  sudo cp -p "$file" "$bak"
  echo "Backup: $bak"
  reload() { sudo docker exec "$cid" caddy reload --config "$conf" --adapter caddyfile; }
  if ! sudo tee "$file" < "$tmp/new" >/dev/null || ! reload; then
    sudo cat "$bak" | sudo tee "$file" >/dev/null
    reload
    exit 1
  fi
fi
curl --resolve "$host:443:127.0.0.1" --retry 15 --retry-all-errors --retry-delay 4 --max-time 10 -fsS "https://$host/" | grep -q '/assets/index-'
echo "HTTPS CRM OK"
