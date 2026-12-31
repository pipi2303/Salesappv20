import { Role, type Prisma } from '@prisma/client';
import { prisma } from './prisma.js';
import { sessionActive } from './auth.js';
import { ForbiddenError, UnauthorizedError } from './rbac.js';

export function validRole(value: unknown): value is Role {
  return typeof value === 'string' && Object.values(Role).some((role) => role === value);
}

export async function verifyAdmin(
  tx: Prisma.TransactionClient,
  actorId: string,
  token: string,
  targetId = actorId,
) {
  // Serialize changes that could remove the last administrator, then recheck
  // both the actor and their session after any preceding change commits.
  await tx.$queryRaw`SELECT id FROM users WHERE (role='SUPER_ADMIN' AND is_active) OR id=${targetId} ORDER BY id FOR UPDATE`;
  const actor = await tx.user.findUnique({ where: { id: actorId } });
  if (!actor?.isActive || actor.role !== 'SUPER_ADMIN') throw new ForbiddenError();
  if (!(await sessionActive(tx, actorId, token))) throw new UnauthorizedError();
}

export async function validateManager(tx: Prisma.TransactionClient, role: Role, value: unknown, id?: string) {
  if (value == null) return null;
  if (typeof value !== 'string' || value === id ||
      !['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(role) ||
      !await tx.user.findFirst({where:{id:value, role:'SALES_MANAGER', isActive:true},select:{id:true}}))
    throw new ForbiddenError('Pilih Sales Manager aktif untuk anggota sales.');
  return value;
}

export async function changeAccount(
  actorId: string,
  token: string,
  id: string,
  changes: { managerId?: string | null; name?: string; role?: Role; isActive?: boolean; passwordHash?: string },
) {
  return prisma.$transaction(async (tx) => {
    await verifyAdmin(tx, actorId, token, id);
    const old = await tx.user.findUniqueOrThrow({ where: { id } });
    const demoting = changes.role !== undefined && changes.role !== 'SUPER_ADMIN';
    if (old.role === 'SUPER_ADMIN' && old.isActive && (demoting || changes.isActive === false)) {
      const other = await tx.user.findFirst({
        where: { role: 'SUPER_ADMIN', isActive: true, id: { not: id } },
        select: { id: true },
      });
      if (!other) throw new ForbiddenError('Minimal satu Super Admin aktif harus dipertahankan.');
    }
    const role = changes.role ?? old.role;
    if (old.role === 'SALES_MANAGER' && (role !== old.role || changes.isActive === false) &&
        await tx.user.count({where:{managerId:id}}))
      throw new ForbiddenError('Pindahkan anggota tim sebelum mengubah role atau menonaktifkan manajer.');
    const previous = ['SALES_EXECUTIVE','SALES_REPRESENTATIVE'].includes(role) ? old.managerId : null;
    changes.managerId = await validateManager(tx, role, changes.managerId === undefined ? previous : changes.managerId, id);
    const updated = await tx.user.update({ where: { id }, data: changes });
    const roleChanged = old.role !== updated.role;
    const events: Prisma.AuditLogEntryCreateManyInput[] = [];
    const record = (
      action: string,
      beforeJson?: Prisma.InputJsonObject,
      afterJson?: Prisma.InputJsonObject,
    ) => events.push({ actorId, action, entityType: 'User', entityId: id, beforeJson, afterJson });
    if (old.managerId !== updated.managerId)
      record('user.manager', {managerId:old.managerId}, {managerId:updated.managerId});
    if (roleChanged) record('user.role', { role: old.role }, { role: updated.role });
    if (old.name !== updated.name) record('user.rename', { name: old.name }, { name: updated.name });
    if (old.isActive !== updated.isActive)
      record(
        updated.isActive ? 'user.activate' : 'user.deactivate',
        { isActive: old.isActive },
        { isActive: updated.isActive },
      );
    if (changes.passwordHash) record('user.password_reset');
    if (roleChanged || changes.passwordHash || !updated.isActive) {
      const revoked = await tx.session.updateMany({
        where: { userId: id, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      await tx.passwordReset.deleteMany({ where: { userId: id } });
      if (revoked.count) record('user.sessions_revoked', undefined, { count: revoked.count });
    }
    if (events.length) await tx.auditLogEntry.createMany({ data: events });
    return updated;
  });
}
