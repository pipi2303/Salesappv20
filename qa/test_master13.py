import tempfile
import unittest
from pathlib import Path
from master13 import ROOT, check


class Intake(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.directory = Path(tmp.name)
        self.rows = [
            'Uji,sales@example.org,Sales,Sales,,SALES_REPRESENTATIVE,YA',
            'Barat,Jawa,sales@example.org',
            '001,Produk,PHYSICAL,Alat,10000,IDR,0,',
            '01,Mitra,,,,sales@example.org',
            '02,Gerai,01,,,,sales@example.org',
            '03,Klinik,Klinik,sales@example.org,,,,,,,RETAIL,01,02',
            '03,Kontak,,,,',
            '2027-01-01,,001,,1000,0',
        ]

    def run_check(self, team=False):
        for path, row in zip(sorted(ROOT.glob('*.csv')), self.rows):
            (self.directory / path.name).write_text(path.read_text().strip() + '\n' + row + '\n')
        return check(self.directory, team)[1]

    def test_valid(self):
        self.assertEqual(self.run_check(), [])
        self.assertEqual(self.run_check(True), [])

    def test_access(self):
        self.rows[0] += '\nUji,SALES@example.org,,,,SUPER_ADMIN,TIDAK'
        self.assertEqual(len(self.run_check(True)), 2)

    def test_references(self):
        self.rows[5] = self.rows[5].replace('01,02', '01,09')
        self.rows[6] = '04,Kontak,,,,'
        self.rows[7] = '2027-01-02,,999,Barat,-1,0'
        issues = self.run_check()
        self.assertEqual(len(issues), 6, issues)
        self.assertNotIn('example.org', str(issues))

    def test_duplicates(self):
        self.rows[7] += '\n' + self.rows[7]
        self.assertIn('duplikat', self.run_check()[0])

    def test_organization(self):
        self.rows[0] = 'Uji,sales@example.org,Sales,Sales,Atasan,SALES_EXECUTIVE,YA'
        self.run_check()
        self.assertEqual(len(check(self.directory, organization=True)[1]), 1)
        self.rows[0] += '\nAtasan,manager@example.org,Sales,Manager,,SALES_MANAGER,TIDAK'
        self.run_check()
        self.assertEqual(check(self.directory, organization=True), ([2, 1], []))
        self.rows[0] += '\nAtasan,second@example.org,Sales,Manager,,SALES_MANAGER,TIDAK'
        self.run_check()
        self.assertEqual(len(check(self.directory, organization=True)[1]), 1)

    def test_empty(self):
        self.assertEqual(len(check(ROOT)[1]), 8)


if __name__ == '__main__':
    unittest.main()
