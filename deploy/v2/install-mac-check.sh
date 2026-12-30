#!/bin/bash
set -eu
cd "$(dirname "$0")"
label=id.co.intramedika.salescrm.availability
file="$HOME/Library/LaunchAgents/$label.plist"
program="$HOME/Library/Application Support/SalesCRM-Availability/check.py"
domain="gui/$(id -u)"
mkdir -p "$(dirname "$file")" "$(dirname "$program")"
install -m 700 crm_external.py "$program"
python3 - "$file" "$program" "$label" <<'PY'
import plistlib,sys
with open(sys.argv[1],'wb') as stream:
    plistlib.dump({'Label':sys.argv[3],'ProgramArguments':['/usr/bin/python3','-B',sys.argv[2]],
                   'RunAtLoad':True,'StartCalendarInterval':[{'Minute':0},{'Minute':30}],
                   'ProcessType':'Background'},stream)
PY
plutil -lint "$file"
if launchctl print "$domain/$label" >/dev/null 2>&1; then launchctl bootout "$domain/$label"; fi
launchctl bootstrap "$domain" "$file"
launchctl print "$domain/$label" |grep -E 'state =|runs =|last exit code' |head -3
