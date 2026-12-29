import { randomInt } from 'node:crypto';
import { prisma } from './prisma.js';
import { hashPassword, verifyPassword } from './auth.js';

const maxAttempts = 5;
const resendDelay = 60_000;
const ttl = 15 * 60_000;

export async function issueCode(email: string, actorId?: string) {
  const user = await prisma.user.findUnique({ where: { email } });
  if (!user?.isActive) return null;
  return prisma.$transaction(async tx => {
    // Serialize concurrent requests for the same mailbox.
    await tx.$queryRaw`SELECT id FROM users WHERE id = ${user.id} FOR UPDATE`;
    const previous = await tx.passwordReset.findUnique({ where: { userId: user.id } });
    const issuedAt = new Date();
    if (!actorId && previous && issuedAt.getTime() - previous.issuedAt.getTime() < resendDelay) return null;
    let code: string;
    do {
      code = String(randomInt(1_000_000)).padStart(6, '0');
    } while (previous?.digest.startsWith('$2') && await verifyPassword(code, previous.digest));
    const data = { digest: await hashPassword(code), attempts: 0, issuedAt, userVersion: user.updatedAt };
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
      text: 'Kode pemulihan 6 digit Anda: ' + code + '\nBerlaku 15 menit. Jangan bagikan kode ini. Abaikan jika Anda tidak meminta pemulihan.',
    });
  } catch {
    console.error('Pengiriman kode pemulihan gagal');
  }
  return true;
}

export async function redeemCode(email: string, code: string, password: string) {
  if (!/^[0-9]{6}$/.test(code)) return false;
  return prisma.$transaction(async tx => {
    // Lock in the same order as issueCode, including simultaneous submissions.
    const [account] = await tx.$queryRaw<{ id: string }[]>`SELECT id FROM users WHERE email = ${email} AND is_active FOR UPDATE`;
    if (!account) return false;
    const reset = await tx.passwordReset.findUnique({ where: { userId: account.id } });
    if (!reset || reset.attempts >= maxAttempts || reset.issuedAt.getTime() <= Date.now() - ttl) return false;
    if (!await verifyPassword(code, reset.digest)) {
      await tx.passwordReset.update({ where: { userId: account.id }, data: { attempts: { increment: 1 } } });
      return false;
    }
    const passwordHash = await hashPassword(password);
    const consumed = await tx.passwordReset.deleteMany({
      where: { digest: reset.digest, issuedAt: { gt: new Date(Date.now() - ttl) } },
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
