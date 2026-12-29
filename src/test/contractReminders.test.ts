import { describe, expect, it } from 'vitest';
import { contractReminder } from '../utils/contractReminders';
import type { Contract } from '../app/data/dummyData';

const now = new Date('2026-12-29T17:10:00Z');
const record = (days: number, status: Contract['status'] = 'active') =>
  ({
    id: 'a',
    contractNumber: 'CRM-1',
    status,
    endDate: new Date(now.getTime() + days * 86400000),
  }) as Contract;
describe('Contract reminders', () => {
  it('uses WIB calendar days and a single urgency level', () => {
    const c = { ...record(0), endDate: new Date('2026-12-30T15:00:00Z') };
    expect(contractReminder(c, now)?.message).toContain('hari ini');
    expect(contractReminder(record(1), now)?.type).toBe('urgent');
    expect(contractReminder(record(7), now)?.type).toBe('warning');
    expect(contractReminder(record(30), now)?.type).toBe('info');
    expect(contractReminder(record(-1), now)?.expired).toBe(true);
  });
  it('skips drafts, terminated contracts and dates outside the window', () => {
    for (const c of [
      record(0, 'draft'),
      record(2, 'pending'),
      record(1, 'terminated'),
      record(31),
      record(-31),
    ])
      expect(contractReminder(c, now)).toBeNull();
  });
});
