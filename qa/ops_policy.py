import datetime as dt
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

BASE = Path(__file__).resolve().parents[1] / 'deploy/v2'
sys.path.insert(0,str(BASE))
import crm_ops as ops

class Policy(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        ops.ROOT = Path(temp.name)
        ops.BACKUPS = ops.ROOT/'backups'
        ops.STATE = ops.ROOT/'.crm-ops'
        ops.BACKUPS.mkdir()
        ops.STATE.mkdir()
        self.now=dt.datetime(2028,5,31,8,0,tzinfo=ops.WIB)

    def test_prune(self):
        cutoff=ops.cutoff(self.now)
        self.assertEqual(cutoff.isoformat(),'2028-02-29T08:00:00+07:00')
        for name,age,keep in [
            ('backups/crm-20261229-173352.dump',1,False),
            ('backups/crm-20261229-173352.tgz',1,False),
            ('backups/before-815fda6-20261230-012920.dump',1,False),
            ('backups/crm-monthly-202802.dump',0,True),
            ('backups/crm-monthly-202803.tgz',-1,True),
            ('backups/private.dump',1,True),
            ('.release-815fda6.log',1,False),
            ('.crm-ops/check-202612301800.json',1,False),
            ('.crm-ops/recipient',1,True)]:
            path=ops.ROOT/name
            path.touch()
            t=cutoff.timestamp()-age
            os.utime(path,(t,t))
            ops.prune(self.now)
            self.assertEqual(path.exists(),keep,name)

    def test_daily(self):
        sends=[]
        for hour in [7,8,8,16,23]:
            ops.digest(self.now.replace(hour=hour),sends.append)
        self.assertEqual(len(sends),1)
        self.assertIn('48 kali',sends[0])
        ops.digest(self.now+dt.timedelta(days=1),sends.append)
        self.assertEqual(len(sends),2)

    def test_mail_timeout(self):
        def fail(_):
            raise TimeoutError
        with self.assertRaises(TimeoutError):
            ops.digest(self.now,fail)
        ops.digest(self.now,lambda _:self.fail('duplicate'))

    def test_backup(self):
        root=ops.ROOT
        for tool,body in {
            'psql':'case "$*" in *to_char*) echo "$STAMP";; *) echo audit >> events;; esac',
            'pg_dump':'echo dump >> events; echo content; exit "$FAIL"',
            'pg_restore':'test -s "$2"',
        }.items():
            file=root/tool
            file.write_text('#!/bin/sh\n'+body+'\n')
            file.chmod(0o700)
        src=(BASE/'backup.sh').read_text().replace('cd /backups','cd backups').replace('-C /photos','-C ../.crm-ops').replace('  sleep 300','  exit "$result"')
        def run(stamp,fail=0):
            result=subprocess.run(['sh','-c',src],cwd=root,env=dict(os.environ,PATH=str(root)+':'+os.environ['PATH'],STAMP=stamp,FAIL=str(fail)),capture_output=True)
            self.assertEqual(result.returncode,fail,result.stderr)
        run('202701010159')
        self.assertFalse((ops.BACKUPS/'events').exists())
        run('202701010200',1)
        self.assertFalse((ops.BACKUPS/'.crm-month').exists())
        run('202701010205')
        run('202701010310')
        run('202701010330')
        run('202701312359')
        run('202702031130')
        self.assertEqual((ops.BACKUPS/'events').read_text().splitlines(),['dump','dump','audit','audit','dump','audit'])
        self.assertEqual(len(list(ops.BACKUPS.glob('*.dump'))),2)
        self.assertEqual(len(list(ops.BACKUPS.glob('*.tgz'))),2)

if __name__=='__main__':
    unittest.main()
