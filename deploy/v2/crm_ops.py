"""CRM-only jobs. Check and prune paths never call SMTP."""
import calendar
import datetime as dt
import fcntl
from email.message import EmailMessage
import json
import os
from pathlib import Path
import re
import smtplib
import ssl
import sys
import urllib.request

WIB = dt.timezone(dt.timedelta(hours=7))
ROOT = Path(__file__).resolve().parent
STATE = ROOT / '.crm-ops'
BACKUPS = ROOT / 'backups'
BACKUP = re.compile(r'(?:crm-monthly-[0-9]{6}|crm-[0-9]{8}-[0-9]{6}|crm-before-demo-[0-9]{8}-[0-9]{6}|before-[A-Za-z0-9_-]+-[0-9]{8}-[0-9]{6})\.(?:tgz|dump)(?:\.tmp)?')
LOG = re.compile(r'\.release-[a-f0-9]{7,40}\.log')
EVENT = re.compile(r'(?:check-[0-9]{12}|digest-[0-9]{8}|cleanup-[0-9]{8})\.json')


def cutoff(now):
    year, month = divmod(now.year * 12 + now.month - 4, 12)
    return now.replace(year=year, month=month+1, day=min(now.day, calendar.monthrange(year, month+1)[1]))


def save(path, info):
    tmp = path.with_suffix('.tmp')
    tmp.write_text(json.dumps(info))
    tmp.replace(path)


def prune(now):
    limit = cutoff(now).timestamp()
    counts = {}
    for directory, pattern, key in [(ROOT, LOG, 'release'), (BACKUPS, BACKUP, 'backup'), (STATE, EVENT, 'ops')]:
        counts[key] = 0
        for f in directory.iterdir():
            if pattern.fullmatch(f.name) and not f.is_symlink() and f.is_file() and f.stat().st_mtime < limit:
                f.unlink()
                counts[key] += 1
    save(STATE / now.strftime('cleanup-%Y%m%d.json'), counts)


def check(now):
    slot = now.replace(minute=30 if now.minute >= 30 else 0)
    ok = False
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(
                'http://127.0.0.1:3181/', timeout=10) as response:
            ok = response.status == 200 and b'assets/index-' in response.read(65536)
    except OSError:
        pass
    boot = Path('/proc/sys/kernel/random/boot_id').read_text().strip()
    save(STATE / slot.strftime('check-%Y%m%d%H%M.json'), {'boot': boot, 'crm': ok})


def summary(now):
    end = now.replace(hour=8, minute=0, second=0, microsecond=0)
    good = missed = reboot = 0
    last = None
    for i in range(48, 0, -1):
        slot = end - dt.timedelta(minutes=30*i)
        path = STATE / slot.strftime('check-%Y%m%d%H%M.json')
        if not path.exists():
            missed += 1
            continue
        entry = json.loads(path.read_text())
        good += int(entry['crm'])
        reboot += int(last is not None and last != entry['boot'])
        last = entry['boot']
    pairs = [f for f in BACKUPS.glob('crm-*.dump') if BACKUP.fullmatch(f.name)
             and f.stat().st_size and f.with_suffix('.tgz').is_file() and f.with_suffix('.tgz').stat().st_size]
    latest = max((f.stat().st_mtime for f in pairs), default=0)
    stamp = dt.datetime.fromtimestamp(latest, WIB) if latest else None
    backup = stamp.strftime('%d/%m/%Y %H:%M WIB') if stamp else 'belum tersedia'
    if not stamp or stamp.strftime('%Y%m') != now.strftime('%Y%m'):
        backup += ' (backup bulan ini belum ditemukan)'
    audit = BACKUPS / '.crm-audit-day'
    audit_ok = audit.exists() and dt.datetime.fromtimestamp(audit.stat().st_mtime,WIB).date() == now.date()
    return '\n'.join([
        'Sales Monitoring & CRM | ' + end.strftime('%d/%m/%Y pukul %H:%M WIB'),
        'Ringkasan 24 jam terakhir',
        f'VPS merespons secara lokal pada {48-missed} dari 48 jadwal. Restart terdeteksi {reboot} kali.',
        f'CRM lokal normal {good} kali, gagal {48-missed-good} kali.',
        f'Tidak terpantau {missed} kali. Slot kosong belum membuktikan VPS offline.',
        'Backup rutin database dan foto terakhir ' + backup,
        'Retensi audit hari ini ' + ('berhasil' if audit_ok else 'belum terkonfirmasi'),
        'Retensi backup dan log CRM 3 bulan kalender.'
    ])


def transport():
    config = {}
    for line in (ROOT / '.env').read_text().splitlines():
        key, _, value = line.partition('=')
        if key in ('SMTP_HOST','SMTP_PORT','SMTP_USER','SMTP_PASS','SMTP_FROM'):
            config[key] = value.strip().strip('"').strip("'")
    if config.get('SMTP_HOST') != 'smtp.gmail.com' or config.get('SMTP_PORT') != '587':
        raise ValueError('SMTP CRM tidak sesuai')
    return config


def digest(now, deliver):
    path = STATE / now.strftime('digest-%Y%m%d.json')
    if now.hour < 8 or path.exists():
        return
    body = summary(now)
    # Reserve the date before handing data to SMTP, including ambiguous timeouts.
    save(path, {'status':'reserved'})
    try:
        deliver(body)
    except Exception as error:
        save(path, {'status':'failed', 'error':type(error).__name__})
        raise
    save(path, {'status':'sent'})


def send(body):
    config = transport()
    address = (STATE / 'recipient').read_text().strip()
    if not re.fullmatch(r'[A-Za-z0-9._+-]+@[A-Za-z0-9.-]+\.[A-Za-z]+', address):
        raise ValueError('Alamat tidak valid')
    mail = EmailMessage()
    mail['Subject'] = 'Ringkasan harian VPS dan backup CRM'
    mail['From'] = config.get('SMTP_FROM') or config['SMTP_USER']
    mail['To'] = address
    mail.set_content(body)
    with smtplib.SMTP('smtp.gmail.com', 587, timeout=20) as smtp:
        smtp.starttls(context=ssl.create_default_context())
        smtp.login(config['SMTP_USER'], config['SMTP_PASS'])
        smtp.send_message(mail)


if __name__ == '__main__':
    os.umask(0o077)
    STATE.mkdir(mode=0o700, exist_ok=True)
    now = dt.datetime.now(WIB)
    job = sys.argv[1]
    with (STATE / 'lock').open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if job == 'check':
            check(now)
        elif job == 'prune':
            prune(now)
        elif job == 'digest':
            digest(now, send)
        elif job == 'preview':
            print(summary(now))
        elif job == 'validate':
            assert all(transport().get(k) for k in ('SMTP_USER','SMTP_PASS'))
            print('Konfigurasi SMTP CRM tersedia. Email tidak dikirim.')
        else:
            raise SystemExit('Unknown CRM job')
