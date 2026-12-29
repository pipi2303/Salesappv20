import type { Contract } from '@/app/data/dummyData';

const dayWIB = (date: Date) => Math.floor((date.getTime() + 7 * 3600000) / 86400000);

export function contractReminder(contract: Contract, now = new Date()) {
  if (!['active', 'expired'].includes(contract.status)) return null;
  const end = dayWIB(contract.endDate);
  const days = end - dayWIB(now);
  if (!Number.isFinite(days) || Math.abs(days) > 30 || (contract.status === 'expired' && days > 0))
    return null;
  const type = days <= 2 ? 'urgent' : days <= 7 ? 'warning' : 'info';
  const due =
    days < 0
      ? 'berakhir ' + Math.abs(days) + ' hari lalu'
      : days === 0
        ? 'berakhir hari ini'
        : 'akan berakhir dalam ' + days + ' hari';
  return {
    id: [contract.id, end, days < 0 ? 'expired' : days === 0 ? 'today' : type].join(':'),
    type,
    title:
      days < 0 ? 'Kontrak sudah berakhir' : days === 0 ? 'Kontrak berakhir hari ini' : 'Pengingat kontrak',
    message: 'Kontrak ' + contract.contractNumber + ' ' + due,
    expired: days < 0,
  } as const;
}
