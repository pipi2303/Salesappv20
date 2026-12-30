"""Read-only CRM intake check. No database access, no field values in reports."""
import csv
import re
import sys
from datetime import date, datetime
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1] / 'docs/master-crm'
SHEETS = ['Tim', 'Wilayah', 'Produk', 'Distributor', 'Gerai', 'Klien', 'Kontak', 'Target']
REQUIRED = ['namaLengkap emailKantor role salesRep', 'name region emailSales',
            'sku name productType category price currency stock', 'code name emailSales',
            'code name distributorCode emailSales', 'idCustomer namaEntitas kategoriClient emailSales salesFlow',
            'idCustomer nama', 'period target']
CHOICES = {'role': 'SALES_MANAGER SALES_REPRESENTATIVE SALES_EXECUTIVE MASTER_DATA_ADMIN SUPER_ADMIN',
           'salesRep': 'YA TIDAK', 'productType': 'SOFTWARE PHYSICAL', 'salesFlow': 'PROJECT RETAIL'}


def rows(source, limit):
    book = None
    if source.is_file() and source.suffix.lower() == '.xlsx':
        import openpyxl
        book = openpyxl.load_workbook(source, read_only=True, data_only=False, keep_links=False)
    try:
        for i, name in enumerate(SHEETS[:limit]):
            template, = ROOT.glob(f'{i+1:02}-*.csv')
            cols = template.read_text().splitlines()[0].split(',')
            if book:
                sheet = book[name]
                lines = sheet.iter_rows(min_row=5, min_col=2, values_only=True)
                header = tuple(cols + ['Pemeriksaan awal'])
                if next(lines, ()) != header:
                    raise ValueError(name)
                for n, line in enumerate(lines, 6):
                    yield i, n, cols, line[:-1]
            else:
                with (source / template.name).open(encoding='utf-8-sig', newline='') as f:
                    lines = csv.reader(f, strict=True)
                    if next(lines, []) != cols:
                        raise ValueError(name)
                    for n, line in enumerate(lines, 2):
                        yield i, n, cols, line
    finally:
        if book:
            book.close()


def check(source, team_only=False, organization=False):
    counts = [0] * (1 if team_only else 2 if organization else 8)
    staff = {}
    reporting = []
    problems, seen, sales, stores = [], set(), set(), {}
    for i, n, cols, values in rows(source, len(counts)):
        def issue(msg):
            problems.append(f'{SHEETS[i]} baris {n} - {msg}')

        if all(v is None or not str(v).strip() for v in values):
            continue
        counts[i] += 1
        if len(values) != len(cols):
            issue('jumlah kolom')
            continue
        d = {}
        for col, raw in zip(cols, values):
            if isinstance(raw, datetime) and col == 'period':
                raw = raw.date()
            v = '' if raw is None else str(raw).strip()
            if v.startswith('=') or 'demo-u1' in v.lower() or '[demo]' in v.lower():
                issue(col + ' formula atau data demo')
            if col in ('sku', 'code', 'idCustomer', 'storeCode', 'distributorCode') and v and not isinstance(raw, str):
                issue(col + ' harus teks')
            if col.startswith('email') and v and (not re.fullmatch(r'[^@\s]+@[^@\s]+\.[^@\s]+', v) or v.lower().endswith('.invalid')):
                issue(col + ' format email')
            if col in CHOICES and v not in CHOICES[col].split():
                issue(col + ' pilihan tidak dikenal')
            if col in ('price', 'target', 'forecast') and v:
                if not re.fullmatch(r'[0-9]{1,12}(?:\.[0-9]{1,2})?', v) or (col == 'price' and Decimal(v) == 0):
                    issue(col + ' nilai tidak valid')
            d[col] = v.casefold()
        for col in REQUIRED[i].split():
            if not d[col]:
                issue(col + ' kosong')
        if i < 6:
            key = (i, d['emailKantor' if i == 0 else cols[0]])
            if key in seen:
                issue('identitas duplikat')
            seen.add(key)
        if i == 0:
            if organization:
                staff.setdefault(d['namaLengkap'], []).append(d['role'])
                if d['role'] in ('sales_executive', 'sales_representative'):
                    reporting.append((n, d['namaAtasan']))
                    if d['salesRep'] != 'ya':
                        issue('tinjau profil sales untuk komisi')
            if d['salesRep'] == 'ya':
                sales.add(d['emailKantor'])
            if d['role'] == 'super_admin':
                issue('tinjau akses SUPER_ADMIN terpisah')
        if d.get('emailSales') and d['emailSales'] not in sales:
            issue('sales tidak terdaftar sebagai salesRep YA')
        if i == 2:
            if not re.fullmatch('[0-9]{1,10}', d['stock']) or int(d['stock']) > 2147483647:
                issue('stok tidak valid')
            if not re.fullmatch('[a-z]{3}', d['currency']):
                issue('kode mata uang')
        if i == 4:
            if (3, d['distributorCode']) not in seen:
                issue('distributor tidak dikenal')
            stores[d['code']] = d['distributorCode']
        if i == 5 and (d['salesFlow'] == 'retail' or d['storeCode'] or d['distributorCode']):
            if not d['storeCode'] or not d['distributorCode'] or stores.get(d['storeCode']) != d['distributorCode']:
                issue('pasangan gerai dan distributor')
        if i == 6 and (5, d['idCustomer']) not in seen:
            issue('klien tidak dikenal')
        if i == 7:
            try:
                if date.fromisoformat(d['period']).day != 1:
                    issue('periode harus tanggal 1')
            except ValueError:
                issue('periode tidak valid')
            refs = tuple(d[k] for k in ('emailSales', 'sku', 'territoryName'))
            if sum(map(bool, refs)) != 1:
                issue('pilih satu acuan')
            if (refs[1] and (2, refs[1]) not in seen) or (refs[2] and (1, refs[2]) not in seen):
                issue('acuan tidak ditemukan')
            key = (i, d['period'], refs)
            if key in seen:
                issue('target duplikat')
            seen.add(key)
    for row, manager in reporting:
        if not manager or staff.get(manager) != ['sales_manager']:
            problems.append(f'Tim baris {row} - nama atasan harus cocok dengan satu Sales Manager')
    for name, count in zip(SHEETS, counts):
        if not count:
            problems.append(name + ' belum diisi')
    return counts, problems


if __name__ == '__main__':
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument('source', type=Path)
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument('--team-only', action='store_true')
    mode.add_argument('--organization', action='store_true')
    args = parser.parse_args()
    try:
        counts, issues = check(args.source, args.team_only, args.organization)
    except Exception as error:
        sys.exit('Periksa berkas, dependensi, nama sheet dan header. ' + type(error).__name__)
    print(dict(zip(SHEETS, counts)))
    for message in issues[:50]:
        print(message)
    print('Temuan', len(issues))
    sys.exit(int(bool(issues)))
