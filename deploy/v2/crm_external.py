"""Silent external observation from the Mac. No SMTP or login access."""
from datetime import datetime, timedelta, timezone
from pathlib import Path
import calendar
import os
import re
import subprocess

os.umask(0o077)
folder=Path.home()/'Library/Logs/SalesCRM-Availability'
folder.mkdir(mode=0o700,parents=True,exist_ok=True)
now=datetime.now(timezone(timedelta(hours=7)))
year,m=divmod(now.year*12+now.month-4,12)
cutoff=now.replace(year=year,month=m+1,day=min(now.day,calendar.monthrange(year,m+1)[1]))
for file in folder.iterdir():
    if re.fullmatch(r'probe-\d{12}\.log',file.name) and not file.is_symlink() and file.is_file() and file.stat().st_mtime<cutoff.timestamp():
        file.unlink()
slot=now.replace(minute=30 if now.minute>=30 else 0)
output=folder/slot.strftime('probe-%Y%m%d%H%M.log')
if not output.exists():
    result=subprocess.run(['/usr/bin/curl','-q','-s','--connect-timeout','6','--max-time','15','-o','/dev/null',
                          '-w','%{http_code}','https://staging-salescrm.intramedika.co.id/'],
                          capture_output=True,text=True,timeout=25)
    code=result.stdout if re.fullmatch(r'\d{3}',result.stdout) else '000'
    state='ONLINE' if code=='200' and result.returncode==0 else 'UNREACHABLE' if code=='000' else 'HTTP_ERROR'
    output.write_text(f'{now.isoformat(timespec="seconds")} {state} HTTP={code} curl={result.returncode}\n')
