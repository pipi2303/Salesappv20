import {teamSelection} from './auth.js';
import { createHmac, createHash } from 'node:crypto';
import { Prisma, type WorkspaceItem } from '@prisma/client';
import { prisma } from './prisma.js';
import type { AuthedUser } from './auth.js';
import { leadScope, ownedSales, requireRole } from './rbac.js';

export class WorkspaceError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
const repo = prisma.workspaceItem;
const kinds = ['report', 'draft', 'template', 'campaign', 'webhook'];
const email = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const smtpReady = () => !!(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
function validate(body: Record<string, unknown>) {
  const field = (key: string, max: number) => {
    const raw = body[key] ?? '';
    if (typeof raw !== 'string' || raw.length > max || raw.includes('\0'))
      throw new WorkspaceError(400, 'Format atau panjang kolom tidak sesuai.');
    return raw.trim();
  };
  const kind = field('kind', 16),
    name = field('name', 160);
  if (!kinds.includes(kind) || !name || /[\r\n]/.test(name))
    throw new WorkspaceError(400, 'Jenis dan nama wajib diisi.');
  const content = ['draft', 'template', 'campaign'].includes(kind) ? field('content', 30000) : '';
  const destination = ['draft', 'campaign', 'webhook'].includes(kind) ? field('destination', 2048) : '';
  const topic = ['report', 'webhook'].includes(kind) ? field('topic', 48) : '';
  const frequency = kind === 'report' ? field('frequency', 16) || 'manual' : 'manual';
  if (
    kind === 'report' &&
    (!['leads', 'opportunities', 'tasks'].includes(topic) ||
      !['manual', 'daily', 'weekly', 'monthly'].includes(frequency))
  )
    throw new WorkspaceError(400, 'Sumber atau frekuensi laporan tidak valid.');
  if (kind === 'webhook') {
    if (
      !['knowledge.', 'client.discount_approval.', 'workspace.report'].includes(topic) ||
      !URL.canParse(destination)
    )
      throw new WorkspaceError(400, 'Periksa peristiwa dan URL webhook.');
    const url = new URL(destination);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.search ||
      url.hash ||
      /\s/.test(destination)
    )
      throw new WorkspaceError(400, 'Gunakan alamat HTTPS tanpa kredensial, parameter, atau fragmen.');
  }
  if (['template', 'campaign'].includes(kind) && !content)
    throw new WorkspaceError(400, 'Isi pesan wajib diisi.');
  if (kind === 'draft' && destination && !email.test(destination))
    throw new WorkspaceError(400, 'Masukkan satu alamat email.');
  return { kind, name, content, destination, topic, frequency };
}
export function nextReport(frequency: string, now: Date) {
  if (frequency === 'manual') return null;
  const local = new Date(now.getTime() + 7 * 3600000);
  const day = local.getUTCDate();
  // 08.00 WIB the following day, Monday or first day of the next month.
  return new Date(
    Date.UTC(
      local.getUTCFullYear(),
      local.getUTCMonth() + (frequency === 'monthly' ? 1 : 0),
      frequency === 'monthly' ? 1 : day + (frequency === 'weekly' ? 8 - (local.getUTCDay() || 7) : 1),
      1,
    ),
  );
}
async function runReport(item: WorkspaceItem, scheduled: boolean) {
  const now = new Date();
  const owner = await prisma.user.findUniqueOrThrow({
    where: { id: item.ownerId, isActive: true }, select: { id:true, name:true, email:true, role:true, members: teamSelection },
  });
  const result =
    item.topic === 'leads'
      ? (await prisma.lead.groupBy({ where: leadScope(owner), by: ['status'], _count: true, _sum: { value: true } })).map((r) => ({
          status: r.status,
          count: r._count,
          value: Number(r._sum.value),
        }))
      : item.topic === 'tasks'
        ? (await prisma.task.groupBy({ where: ownedSales(owner), by: ['status'], _count: true })).map((r) => ({
            status: r.status,
            count: r._count,
            value: null,
          }))
        : (
            await prisma.opportunity.groupBy({ where: ownedSales(owner), by: ['status'], _count: true, _sum: { totalValue: true } })
          ).map((r) => ({ status: r.status, count: r._count, value: Number(r._sum.totalValue) }));
  const [saved] = await prisma.$transaction([
    repo.update({
      where: { id: item.id, updatedAt: item.updatedAt, nextRun: item.nextRun },
      data: { result, lastRun: now, ...(scheduled ? { nextRun: nextReport(item.frequency, now) } : {}) },
    }),
    prisma.reportRun.create({
      data: {
        itemId: item.id,
        name: item.name,
        topic: item.topic,
        source: scheduled ? 'scheduled' : 'manual',
        result,
        createdAt: now,
      },
    }),
    prisma.auditLogEntry.create({
      data: {
        actorId: item.ownerId,
        action: scheduled ? 'workspace.report.scheduled' : 'workspace.report.manual',
        entityType: 'WorkspaceItem',
        entityId: item.id,
      },
    }),
  ]);
  return saved;
}
export async function runDueReports() {
  const due = await repo.findMany({
    where: { kind: 'report', nextRun: { lte: new Date() }, owner: { isActive: true } },
    orderBy: { nextRun: 'asc' },
    take: 20,
  });
  for (const row of due) {
    try {
      await runReport(row, true);
    } catch (e) {
      if ((e as { code?: string }).code !== 'P2025') console.error('Scheduled report failed', row.id);
    }
  }
}
async function send(item: WorkspaceItem) {
  if (item.kind !== 'draft' || !item.content || !email.test(item.destination))
    throw new WorkspaceError(400, 'Lengkapi penerima, subjek dan isi draf.');
  if (!smtpReady()) throw new WorkspaceError(503, 'SMTP belum tersedia. Draf tetap tersimpan.');
  const mail = await import('nodemailer');
  const port = Number(process.env.SMTP_PORT) || 587;
  const transport = mail.createTransport({
    host: process.env.SMTP_HOST,
    port,
    secure: port === 465,
    requireTLS: port !== 465,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
    connectionTimeout: 10000,
    socketTimeout: 30000,
  });
  await repo.update({
    where: { id: item.id, status: 'draft', updatedAt: item.updatedAt },
    data: { status: 'sending' },
  });
  try {
    await transport.sendMail({
      from: process.env.SMTP_FROM || process.env.SMTP_USER,
      to: [{ address: item.destination, name: '' }],
      subject: item.name,
      text: item.content,
    });
  } catch {
    await repo.update({ where: { id: item.id }, data: { status: 'unconfirmed' } });
    throw new WorkspaceError(
      502,
      'Status pengiriman belum dapat dipastikan. Periksa SMTP sebelum membuat salinan.',
    );
  }
  return repo.update({ where: { id: item.id }, data: { status: 'sent', lastRun: new Date() } });
}
function approvedHook() {
  const endpoint = process.env.CRM_WEBHOOK_URL;
  const secret = process.env.CRM_WEBHOOK_SECRET;
  if (!endpoint || !secret || secret.length < 32 || !URL.canParse(endpoint)) return null;
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
  return { endpoint, secret };
}
async function deliverPreview(item: WorkspaceItem, body: Record<string, unknown>) {
  const config = approvedHook();
  if (!config || config.endpoint !== item.destination)
    throw new WorkspaceError(403, 'URL tujuan belum diizinkan di server.');
  if (
    !Array.isArray(item.result) ||
    !item.result.length ||
    body.confirm !== true ||
    body.version !== item.updatedAt.toISOString()
  )
    throw new WorkspaceError(409, 'Buka ulang dan konfirmasi pratinjau terkini.');
  const payload = JSON.stringify({ topic: item.topic, events: item.result });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac('sha256', config.secret)
    .update(timestamp + '.' + payload)
    .digest('hex');
  const deliveryId = createHash('sha256')
    .update(item.id + ':' + payload)
    .digest('hex');
  // Reserve this version before sending. Never retry an ambiguous delivery automatically.
  const reserved = await repo.update({
    where: { id: item.id, updatedAt: item.updatedAt },
    data: { updatedAt: new Date(Math.max(Date.now(), item.updatedAt.getTime() + 1)) },
  });
  try {
    const response = await fetch(config.endpoint, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: {
        'content-type': 'application/json',
        'x-crm-timestamp': timestamp,
        'x-crm-signature': 'sha256=' + signature,
        'idempotency-key': deliveryId,
      },
      body: payload,
    });
    await response.body?.cancel();
    if (!response.ok) throw new Error();
  } catch {
    throw new WorkspaceError(502, 'Pengiriman belum terkonfirmasi. Periksa penerima sebelum mencoba lagi.');
  }
  return reserved;
}
export async function workspace(
  user: AuthedUser,
  method: string,
  id: string | undefined,
  scope: string | undefined,
  body: Record<string, unknown>,
) {
  const ownerId = user.id;
  if (method === 'GET' && !id) {
    const list =
      scope === 'mail'
        ? ['draft', 'template', 'campaign']
        : scope === 'reports'
          ? ['report']
          : scope === 'hooks'
            ? ['webhook']
            : [];
    if (!list.length) throw new WorkspaceError(400, 'Pilih modul.');
    if (scope === 'hooks') requireRole(user, ['SUPER_ADMIN']);
    return {
      items: await repo.findMany({ where: { ownerId, kind: { in: list } }, orderBy: { updatedAt: 'desc' } }),
      smtp: scope === 'mail' && smtpReady(),
      hookUrl: scope === 'hooks' ? approvedHook()?.endpoint : undefined,
    };
  }
  if (!id && method === 'POST') {
    const data = validate(body);
    if (data.kind === 'webhook') requireRole(user, ['SUPER_ADMIN']);
    return repo.create({ data: { ...data, ownerId, nextRun: nextReport(data.frequency, new Date()) } });
  }
  if (!id) throw new WorkspaceError(405, 'Metode tidak tersedia.');
  const item = await repo.findFirst({ where: { id, ownerId } });
  if (!item) throw new WorkspaceError(404, 'Data tidak ditemukan.');
  if (item.kind === 'webhook') requireRole(user, ['SUPER_ADMIN']);
  if (method === 'GET' && scope === 'history' && item.kind === 'report') {
    return {
      runs: await prisma.reportRun.findMany({
        where: { itemId: item.id, item: { ownerId } },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 30,
      }),
    };
  }
  if (method === 'GET') return item;
  if (item.status !== 'draft') throw new WorkspaceError(409, 'Riwayat pengiriman tidak dapat diubah.');
  const where = { id, ownerId, status: 'draft', updatedAt: item.updatedAt };
  if (method === 'DELETE') {
    await repo.delete({ where });
    return { id };
  }
  if (method === 'PUT') {
    const data = validate(body);
    if (data.kind !== item.kind) throw new WorkspaceError(400, 'Jenis tidak dapat diubah.');
    return repo.update({
      where,
      data: {
        ...data,
        nextRun: data.frequency === item.frequency ? item.nextRun : nextReport(data.frequency, new Date()),
        ...(data.topic !== item.topic || data.destination !== item.destination
          ? { result: Prisma.DbNull, lastRun: null }
          : {}),
      },
    });
  }
  if (method === 'PATCH') {
    if (body.action === 'run' && item.kind === 'report') return runReport(item, false);
    if (body.action === 'send' && body.confirm === true && body.version === item.updatedAt.toISOString())
      return send(item);
    if (body.action === 'deliver' && item.kind === 'webhook') return deliverPreview(item, body);
    if (body.action === 'preview' && item.kind === 'webhook') {
      const events = await prisma.auditLogEntry.findMany({
        where: { action: { startsWith: item.topic } },
        orderBy: { createdAt: 'desc' },
        take: 10,
        select: { id: true, action: true, entityId: true, createdAt: true },
      });
      return repo.update({
        where,
        data: {
          lastRun: new Date(),
          result: events.map((e) => ({ ...e, createdAt: e.createdAt.toISOString() })),
        },
      });
    }
  }
  throw new WorkspaceError(400, 'Aksi tidak tersedia.');
}
