// Fase 1 item 4: "Terapkan role-based access control di DUA level: UI dan
// backend/API (bukan UI-only, karena mudah dilewati dari DevTools)." Every
// API handler that gates an action by role calls requireRole() instead of
// trusting a role the client sends — the UI-level check (hiding a button)
// stays useful for UX but is never the actual security boundary.
import type { Role } from '@prisma/client';
import type { AuthedUser } from './auth.js';

export class ForbiddenError extends Error {
  status = 403;
  constructor(message = 'Forbidden') {
    super(message);
    this.name = 'ForbiddenError';
  }
}

export class UnauthorizedError extends Error {
  status = 401;
  constructor(message = 'Not authenticated') {
    super(message);
    this.name = 'UnauthorizedError';
  }
}

export function requireRole(user: AuthedUser | null, allowed: Role[]): asserts user is AuthedUser {
  if (!user) throw new UnauthorizedError();
  if (!allowed.includes(user.role)) {
    throw new ForbiddenError(`Role ${user.role} is not permitted to perform this action`);
  }
}

export function requireAuth(user: AuthedUser | null): asserts user is AuthedUser {
  if (!user) throw new UnauthorizedError();
}

// Bab 10 gap #5 (Rencana Insight doc): PUT on Task/Opportunity previously
// only checked requireAuth(), so any authenticated user -- any role, not
// just the assigned owner -- could edit someone else's task or deal,
// including fields tied to already-recorded history (check-in results,
// closed deal value/stage). This adds the missing ownership boundary
// without a schema change: the record's own ownerId, or an elevated role,
// is required to modify it.
//
// Records without a verified owner can only be changed by an allowed role.
export function requireOwnerOrRole(
  user: AuthedUser | null,
  ownerId: string | null | undefined,
  allowed: Role[]
): asserts user is AuthedUser {
  if (!user) throw new UnauthorizedError();
  if (ownerId && user.id === ownerId) return;
  if (allowed.includes(user.role) && (user.role !== 'SALES_MANAGER' || (ownerId && teamIds(user).includes(ownerId)))) return;
  throw new ForbiddenError(`Hanya pemilik record atau role ${allowed.join('/')} yang boleh mengubah data ini`);
}

// Names, client.owner (foundation) and territory labels are not account identities.
export function managesSales(user: Pick<AuthedUser, 'role'>) {
  return user.role === 'SUPER_ADMIN';
}

export function teamIds(user: AuthedUser) {
  return [user.id, ...(user.role === 'SALES_MANAGER' ? (user.members ?? []).map(m=>m.id) : [])];
}

export function teamEmails(user: AuthedUser) {
  return [user.email, ...(user.role === 'SALES_MANAGER' ? (user.members ?? []).map(m=>m.email) : [])];
}

export function ownedSales(user: AuthedUser) {
  return managesSales(user) ? {} : { ownerId: {in:teamIds(user)} };
}

export function clientScope(user: AuthedUser): import('@prisma/client').Prisma.ClientWhereInput {
  if (managesSales(user) || user.role === 'MASTER_DATA_ADMIN') return {};
  return { OR: [{ submittedById: {in:teamIds(user)} }, { opportunities: { some: { ownerId: {in:teamIds(user)} } } }] };
}

export function territoryScope(user: AuthedUser) {
  return managesSales(user) || user.role === 'MASTER_DATA_ADMIN' ? {} : { assignedUserId: {in:teamIds(user)} };
}

export function leadScope(user: AuthedUser): import('@prisma/client').Prisma.LeadWhereInput {
  if (managesSales(user)) return {};
  return { OR: [
    { territoryId: null, createdById: {in:teamIds(user)} },
    { territory: { assignedUserId: {in:teamIds(user)} } },
  ] };
}
