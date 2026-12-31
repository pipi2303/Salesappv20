// Fase 1 item 3: "Implementasikan autentikasi nyata: password di-hash di
// server, session/token divalidasi backend." This file is the one place
// both halves happen — nothing about a session is ever trusted from what
// the client claims.
import { randomBytes, createHash } from 'node:crypto';
import bcrypt from 'bcryptjs';
import type { Role, Prisma } from '@prisma/client';
import { prisma } from './prisma.js';

const SESSION_TTL_MS = 1000 * 60 * 60 * 24 * 7; // 7 days
// Rotasi token setelah setengah TTL: saat /api/auth/me dipanggil dan
// token sudah lebih dari 3.5 hari, buat token baru dan revoke yang lama.
// Ini memastikan token aktif tidak pernah valid > 7 hari tanpa aktivitas.
const SESSION_ROTATE_AFTER_MS = SESSION_TTL_MS / 2;

export async function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, 12);
}

export async function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

// Sessions store only the SHA-256 hash of the token (see the Session.tokenHash
// comment in prisma/schema.prisma) — an opaque, backend-revocable token
// rather than a JWT, so logout/revoke is a single row update instead of
// needing a denylist for something that's supposed to be stateless.
function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function sessionActive(tx: Prisma.TransactionClient, userId:string, token:string) {
  return tx.session.findFirst({where:{userId,tokenHash:hashToken(token),revokedAt:null,expiresAt:{gt:new Date()}},select:{id:true}});
}

export async function createSession(userId: string, tx: Prisma.TransactionClient): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString('hex');
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await tx.session.create({
    data: { userId, tokenHash: hashToken(token), expiresAt },
  });
  return { token, expiresAt };
}

export const teamSelection = {
  where:{isActive:true, role:{in:['SALES_EXECUTIVE','SALES_REPRESENTATIVE'] as Role[]}},
  select:{id:true,email:true}
};

export interface AuthedUser {
  id: string;
  email: string;
  name: string;
  role: Role;
  members?: {id:string;email:string}[];
  newToken?: string; // set when token was rotated — client should save this
}

export async function getUserFromToken(rawToken: string | undefined, rotate = false): Promise<AuthedUser | null> {
  if (!rawToken) return null;
  const session = await prisma.session.findUnique({
    where: { tokenHash: hashToken(rawToken) },
    include: { user: {include:{members: teamSelection}} },
  });
  if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
  if (!session.user.isActive) return null;
  const { id, email, name, role, members } = session.user;

  // Rotate token if past half-life — revoke old, issue new
  const ageMs = Date.now() - session.createdAt.getTime();
  if (rotate && ageMs > SESSION_ROTATE_AFTER_MS) {
    return prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM users WHERE id=${id} FOR UPDATE`;
      const changed = await tx.session.updateMany({
        where:{id:session.id,revokedAt:null,expiresAt:{gt:new Date()}},data:{revokedAt:new Date()},
      });
      if (!changed.count) return null;
      const {token:newToken} = await createSession(id,tx);
      return {id,email,name,role,members,newToken};
    });
  }

  return { id, email, name, role, members };
}

export async function revokeSession(rawToken: string): Promise<void> {
  await prisma.session.updateMany({
    where: { tokenHash: hashToken(rawToken), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function extractBearerToken(authHeader: string | string[] | undefined | null): string | undefined {
  const header = Array.isArray(authHeader) ? authHeader[0] : authHeader;
  if (!header) return undefined;
  const [scheme, token] = header.split(' ');
  return scheme === 'Bearer' && token ? token : undefined;
}
