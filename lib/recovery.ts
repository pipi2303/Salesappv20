import { createHash, randomBytes } from 'node:crypto';
import { prisma } from './prisma.js';
import { hashPassword } from './auth.js';

const digest = (code: string) => createHash('sha256').update(code).digest('hex');
const ttl = 15 * 60_000;

export async function issueCode(email: string, actorId?: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.isActive) return null;
  const code = randomBytes(16).toString('hex');
  const data = { digest: digest(code), issuedAt: new Date(), userVersion: user.updatedAt };
  return prisma.$transaction(async tx => {
    // Serialize concurrent requests for the same mailbox.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
    const previous = await tx.passwordReset.findUnique({ where: { userId: user.id } });
    if (!actorId && previous && Date.now() - previous.issuedAt.getTime() < ttl) return null;
    await tx.passwordReset.upsert({
      where: { userId: user.id }, create: { userId: user.id, ...data }, update: data,
    });
    await tx.auditLogEntry.create({ data: {
      actorId, action: 'recovery.issue', entityType: 'User', entityId: user.id,
    } });
    return code;
  });
}

export async function sendCode(email: string) {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS, SMTP_FROM, SMTP_PORT } = process.env;
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS) return false;
  const code = await issueCode(email);
  if (!code) return true;
  try {
    const mail = await import('nodemailer');
    const port = Number(SMTP_PORT || 587);
    await mail.createTransport({
      host: SMTP_HOST, port, secure: port === 465, requireTLS: true,
      auth: { user: SMTP_USER, pass: SMTP_PASS }, connectionTimeout: 8000,
    }).sendMail({
      from: SMTP_FROM || SMTP_USER, to: { name: '', address: email },
      subject: 'Kode pemulihan Sales CRM',
      text: 'Kode pemulihan Anda: ' + code + '\nBerlaku 15 menit. Jangan bagikan kode ini. Abaikan jika Anda tidak meminta pemulihan.',
    });
  } catch {
    console.error('Pengiriman kode pemulihan gagal');
  }
  return true;
}

export async function redeemCode(email: string, code: string, password: string) {
  const key = digest(code);
  const reset = await prisma.passwordReset.findUnique({ where: { digest: key }, include: { user: true } });
  if (!reset || reset.user.email !== email || !reset.user.isActive ||
      reset.issuedAt.getTime() <= Date.now() - ttl) return false;
  const passwordHash = await hashPassword(password);
  return prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${reset.userId} FOR UPDATE`;
    const consumed = await tx.passwordReset.deleteMany({
      where: { digest: key, issuedAt: { gt: new Date(Date.now() - ttl) } },
    });
    if (!consumed.count) return false;
    const changed = await tx.user.updateMany({
      where: { id: reset.userId, email, isActive: true, updatedAt: reset.userVersion },
      data: { passwordHash },
    });
    if (!changed.count) return false;
    await tx.session.updateMany({ where: { userId: reset.userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await tx.auditLogEntry.create({ data: { action: 'recovery.complete', entityType: 'User', entityId: reset.userId } });
    return true;
  });
}
