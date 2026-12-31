import { quoteDetails, quoteView, netProducts, QuoteConflict } from '../lib/quotePolicy.js';
import {validateManager, changeAccount, validRole, verifyAdmin} from '../lib/adminAccounts.js';
import { parseProductAttributes } from '../lib/productAttributes.js';
import { issueCode, redeemCode, sendCode } from "../lib/recovery.js";
// Single Vercel Function for the whole api/ surface (api/handler.ts),
// reached through vercel.json's `rewrites` rather than file-system
// dynamic segments.
//
// Why this exists (see MEMORY.md for the full incident writeup): two
// earlier attempts at collapsing api/*.ts under the Hobby plan's
// 12-function cap both relied on Vercel's file-system dynamic-segment
// conventions ([[...id]].ts, then [...route].ts) and both broke silently
// in production -- builds were green, but real requests 404'd depending
// on how many path segments they had (bare /api/products vs.
// /api/products/:id behaved inconsistently across both attempts, and not
// the same way each time). This project's build ("framework": "vite" in
// vercel.json, not Next.js) does not reliably support multi-segment
// dynamic file routing at all, in either direction.
//
// The fix: don't route through the filesystem. `vercel.json` rewrites
// every /api/:resource and /api/:resource/:id request to this one literal
// file (`/api/handler`, no dynamic segment in its own path -- the most
// basic, unambiguous case, exactly how the original index.ts files
// already worked correctly), passing `resource` and `id` as ordinary
// query-string parameters instead. Rewrites are a stable, framework-
// agnostic Vercel primitive evaluated before any function/static
// resolution, so this sidesteps the file-routing ambiguity entirely.
// (/api/auth/login etc. also match the same rewrite -- resource="auth",
// id="login" -- handleAuth below just treats that `id` as the action.)
//
// Every handler function below is the unchanged body of the
// corresponding former api/<resource>/index.ts + [id].ts (or
// api/auth/login.ts + logout.ts + me.ts) pair -- only how `id`/`action`
// is obtained changed (a function parameter here instead of reading
// req.query.id / req.query.action directly), and relative import depth
// (one level up now, not two).
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Role, Prisma } from '@prisma/client';
import { workspace, WorkspaceError } from '../lib/workspace.js';
import { prisma } from '../lib/prisma.js';
import {
  hashPassword,
  verifyPassword,
  createSession,
  revokeSession,
  getUserFromToken,
  extractBearerToken,
} from '../lib/auth.js';
import { teamIds, teamEmails, leadScope, territoryScope, clientScope, managesSales, ownedSales, requireAuth, requireRole, requireOwnerOrRole, ForbiddenError, UnauthorizedError } from '../lib/rbac.js';
import { uploadCheckInPhoto, InvalidPhotoError } from '../lib/blob.js';

interface ApiRequest extends IncomingMessage {
  method?: string;
  headers: IncomingMessage['headers'];
  body?: unknown;
  query?: Record<string, string | string[]>;
}
interface ApiResponse extends ServerResponse {
  status(code: number): ApiResponse;
  json(body: unknown): void;
}

interface ProductItemInput {
  productId?: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
}

interface ActivityInput {
  type: string;
  description: string;
  createdBy?: string;
  createdAt?: string;
  // Bab 16.5 (24 Sep 2026): opsional -- lihat catatan di schema.prisma
  // OpportunityActivity.contactId.
  contactId?: string | null;
}

function getParam(req: ApiRequest, name: string): string | undefined {
  const raw = req.query?.[name];
  return Array.isArray(raw) ? raw[0] : raw;
}

// ---------------------------------------------------------------------
// Audit log -- targeted instrumentation (business decision confirmed
// with user, 23 Sep 2026): NOT every mutation in this file writes an
// audit entry, only the ones that matter for accountability -- login/
// logout, every approve/reject (and counter-offer) decision across
// Distributor/Store/Client/Discount Approval, and user create/
// deactivate/activate. AuditLogEntry itself already existed in
// schema.prisma (Bab 10 gap analysis found it modeled but never
// written to); this is its first real writer.
//
// Deliberately fire-and-forget-safe: a failure here is logged to the
// server console and swallowed rather than thrown, so a broken audit
// write can never turn a successful business operation into a 500 the
// user sees.
// ---------------------------------------------------------------------
async function logAudit(
  actorId: string | null,
  action: string,
  entityType: string,
  entityId: string,
  before?: Record<string, unknown>,
  after?: Record<string, unknown>,
) {
  try {
    await prisma.auditLogEntry.create({
      data: {
        actorId,
        action,
        entityType,
        entityId,
        ...(before !== undefined && { beforeJson: before as Prisma.InputJsonValue }),
        ...(after !== undefined && { afterJson: after as Prisma.InputJsonValue }),
      },
    });
  } catch (err) {
    console.error('[audit] failed to write log entry:', err);
  }
}

// ---------------------------------------------------------------------
// /api/auth/login, /api/auth/logout, /api/auth/me
// ---------------------------------------------------------------------

// POST /api/auth/login — { email, password } -> { token, user }
//
// This is the real counterpart to the demo-account login in
// src/app/components/Login.tsx (which still authenticates client-side
// only — that cleanup is tracked separately as Fase 0). Once the frontend
// is wired to call this endpoint, Login.tsx's checks become a UI-only
// redirect; the actual credential check happens here, server-side.
async function handleLogin(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }

  const { email, password } = (req.body ?? {}) as { email?: string; password?: string };
  if (!email || !password) {
    res.status(400).json({ success: false, error: 'Email dan password wajib diisi' });
    return;
  }

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });

  // Same response whether the email doesn't exist or the password is
  // wrong — don't tell an attacker which half failed.
  if (!user || !user.isActive || !(await verifyPassword(password, user.passwordHash))) {
    await logAudit(null, 'login.failed', 'User', email.toLowerCase());
    res.status(401).json({ success: false, error: 'Email atau password salah' });
    return;
  }

  const session = await prisma.$transaction(async tx => {
    const login = await tx.user.updateMany({
      where:{id:user.id,passwordHash:user.passwordHash,isActive:true,role:user.role},
      data:{lastLoginAt:new Date()},
    });
    return login.count ? createSession(user.id,tx) : null;
  });
  if (!session) return res.status(401).json({success:false,error:'Akun berubah. Silakan masuk kembali.'});
  const {token,expiresAt} = session;
  await logAudit(user.id, 'login', 'User', user.id, undefined, { email: user.email });

  res.status(200).json({
    success: true,
    data: {
      token,
      expiresAt,
      user: { id: user.id, email: user.email, name: user.name, role: user.role },
    },
  });
}

// POST /api/auth/logout — revokes the session behind the bearer token.
// Because sessions are opaque backend rows (not JWTs), this is a real,
// immediate revoke rather than "the client just forgets the token."
async function handleLogout(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'POST') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }
  const token = extractBearerToken(req.headers.authorization);
  if (token) {
    const actor = await getUserFromToken(token);
    await revokeSession(token);
    if (actor) await logAudit(actor.id, 'logout', 'User', actor.id);
  }
  res.status(200).json({ success: true });
}

// GET /api/auth/me — resolves the current bearer token to a user, or 401.
// This replaces AuthContext.tsx's current "read the user object back out
// of localStorage" restore-on-load with an actual backend-validated check.
async function handleMe(req: ApiRequest, res: ApiResponse) {
  if (req.method !== 'GET') {
    res.status(405).json({ success: false, error: 'Method not allowed' });
    return;
  }
  const user = await getUserFromToken(extractBearerToken(req.headers.authorization), getParam(req,'check') !== '1');
  if (!user) {
    res.status(401).json({ success: false, error: 'Not authenticated' });
    return;
  }
  const { newToken, members: _members, ...userData } = user;
  res.status(200).json({ success: true, data: userData, ...(newToken && { newToken }) });
}

async function handleAuth(action: string | undefined, req: ApiRequest, res: ApiResponse) {
  switch (action) {
    case 'forgot-password':
    case 'issue-code':
    case 'reset-password': {
      if (req.method !== 'POST') return res.status(405).json({ success: false });
      const body = (req.body ?? {}) as Record<string, unknown>;
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(email)) {
        return res.status(400).json({ success: false, error: 'Email tidak valid.' });
      }
      if (action === 'issue-code') {
        const actor = await getUserFromToken(extractBearerToken(req.headers.authorization));
        if (actor?.role !== 'SUPER_ADMIN') return res.status(403).json({ success: false, error: 'Akses ditolak.' });
        const code = await issueCode(email, actor.id);
        if (!code) return res.status(400).json({ success: false, error: 'Akun tidak aktif atau tidak ditemukan.' });
        return res.status(200).json({ success: true, code });
      }
      if (action === 'forgot-password') {
        const enabled = Boolean(process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS);
        res.status(202).json({ success: true, enabled });
        if (enabled) await sendCode(email).catch(() => console.error('Pemulihan email gagal'));
        return;
      }
      const error = validatePassword(body.password);
      if (error || Buffer.byteLength(body.password as string) > 72) {
        return res.status(400).json({ success: false, error: error || 'Password maksimal 72 byte.' });
      }
      if (typeof body.code !== 'string' || !/^[0-9]{6}$/.test(body.code) ||
          !await redeemCode(email, body.code, body.password as string)) {
        return res.status(400).json({ success: false, error: 'Email atau kode tidak cocok, sudah digunakan, atau kedaluwarsa.' });
      }
      return res.status(200).json({ success: true });
    }
    case 'login':
      await handleLogin(req, res);
      return;
    case 'logout':
      await handleLogout(req, res);
      return;
    case 'me':
      await handleMe(req, res);
      return;
    default:
      res.status(404).json({ success: false, error: 'Not found' });
  }
}

// ---------------------------------------------------------------------
// /api/distributors, /api/distributors/:id
//
// Bab 8 gap 1 ("hierarki distributor-toko belum ada") and Bab 9's
// approval workflow ("Field minimal": status, diajukan oleh, tanggal
// diajukan, disetujui/ditolak oleh, tanggal keputusan, catatan alasan —
// all already on the Distributor model).
//
// Any authenticated role can submit a new distributor for approval (the
// same "any sales role creates, manager+ decides" split used for
// api/leads); editing/deciding is restricted below.
// ---------------------------------------------------------------------

// Candidate approver roles per Bab 9's own open question ("Sales
// Manager regional atau tim Master Data/Admin?") — both, until that's
// decided one way.
const DISTRIBUTOR_APPROVER_ROLES: Role[] = ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'];

async function handleDistributors(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/distributors
      requireAuth(user);

      if (req.method === 'GET') {
        const distributors = await prisma.distributor.findMany({
          where:outletScope(user),
          include: { salesRep: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: distributors });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.code || !body.name) {
          res.status(400).json({ success: false, error: 'code dan name wajib diisi' });
          return;
        }
        const distributor = await prisma.distributor.create({
          data: {
            code: body.code as string,
            name: body.name as string,
            address: (body.address as string) ?? null,
            gpsLat: (body.gpsLat as number) ?? null,
            gpsLng: (body.gpsLng as number) ?? null,
            status: 'PENDING',
            submittedById: user.id,
            submittedAt: new Date(),
          },
        });
        res.status(201).json({ success: true, data: distributor });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/distributors/:id — including the Bab 9
    // approve/reject decision (a status change away from PENDING
    // auto-stamps decidedById/decidedAt; nothing else on this route does).
    if (req.method === 'GET') {
      requireAuth(user);
      const distributor = await prisma.distributor.findUnique({
        where: { id, ...outletScope(user) },
        include: { stores: {where:outletScope(user)}, salesRep: { select: { id: true, name: true, email: true } } },
      });
      if (!distributor) {
        res.status(404).json({ success: false, error: 'Distributor not found' });
        return;
      }
      res.status(200).json({ success: true, data: distributor });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, DISTRIBUTOR_APPROVER_ROLES);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const nextStatus = body.status as 'PENDING' | 'APPROVED' | 'REJECTED' | undefined;

      if (user.role==='SALES_MANAGER' && body.salesRepId != null && !teamIds(user).includes(String(body.salesRepId))) throw new ForbiddenError();
      const current = await prisma.distributor.findUnique({ where: { id, ...outletScope(user) } });
      if (!current) {
        res.status(404).json({ success: false, error: 'Distributor not found' });
        return;
      }
      const isDeciding = nextStatus !== undefined && nextStatus !== current.status && current.status === 'PENDING';

      const distributor = await prisma.distributor.update({
        where: { id, ...outletScope(user) },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.address !== undefined && { address: body.address as string }),
          ...(body.gpsLat !== undefined && { gpsLat: body.gpsLat as number }),
          ...(body.gpsLng !== undefined && { gpsLng: body.gpsLng as number }),
          ...(nextStatus !== undefined && { status: nextStatus }),
          ...(isDeciding && {
            decidedById: user!.id,
            decidedAt: new Date(),
          }),
          ...(body.rejectionNote !== undefined && { rejectionNote: body.rejectionNote as string }),
          // Bab 12 follow-up (insight #7): penugasan PIC sales rep, lepas
          // dari alur approve/reject -- null diperbolehkan untuk melepas
          // penugasan.
          ...(body.salesRepId !== undefined && { salesRepId: body.salesRepId as string | null }),
        },
      });
      if (isDeciding) {
        await logAudit(
          user.id,
          nextStatus === 'APPROVED' ? 'distributor.approve' : 'distributor.reject',
          'Distributor',
          id,
          { status: current.status },
          { status: nextStatus, rejectionNote: (body.rejectionNote as string) ?? null },
        );
      }
      res.status(200).json({ success: true, data: distributor });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'MASTER_DATA_ADMIN']);
      await prisma.distributor.delete({ where: { id, ...outletScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Kode distributor sudah dipakai' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Distributor not found' });
      return;
    }
    console.error('[api/distributors] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/leads, /api/leads/:id
//
// Second of the three pilot modules named in Fase 1 item 2 ("mulai dari
// modul yang sudah punya pola api.ts (Lead, Opportunity, Product)").
// Unlike Product, a Lead is created and edited day-to-day by any sales
// role, not just master-data roles — so reads and creates only require
// being authenticated, and only delete is held back to manager+ (losing a
// lead record is the sensitive operation, not creating one).
// ---------------------------------------------------------------------

// A free-text display name never grants access. Resolve explicit emails on assignment.
async function territoryAccount(user: Actor, input: unknown) {
  if (user.role==='SALES_MANAGER' && (typeof input!=='string' || !teamEmails(user).includes(input.trim().toLowerCase())))
    throw new ForbiddenError('Pilih email PIC dari tim Anda.');
  if (typeof input !== 'string' || !input.includes('@')) return null;
  const account = await prisma.user.findUnique({
    where: { email: input.trim().toLowerCase(), isActive: true }, select: { id: true },
  });
  if (!account) throw new ForbiddenError('Email PIC wilayah belum terdaftar atau tidak aktif.');
  return account.id;
}

async function checkTerritory(user: Actor, id: unknown) {
  if (id == null || managesSales(user)) return;
  if (typeof id !== 'string' || !await prisma.territory.findFirst({
    where: { id, assignedUserId: {in:teamIds(user)} }, select: { id: true },
  })) throw new ForbiddenError('Wilayah belum ditugaskan ke akun ini.');
}

async function handleLeads(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST/DELETE /api/leads
      requireAuth(user);

      if (req.method === 'GET') {
        const leads = await prisma.lead.findMany({ where: leadScope(user), include: { _count: { select: { opportunities: {where:ownedSales(user)} } } }, orderBy: { createdAt: 'desc' } });
        res.status(200).json({ success: true, data: leads });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        // Bab 30 (24 Sep 2026, hasil deep review + smoke test grup Sales
        // Pipeline): `!body.value` menolak 0 juga (falsy di JS), padahal 0
        // adalah nilai default yang sah di form ("Nilai Lead" placeholder-nya
        // literal "0" dan tidak ada tanda field ini wajib > 0) -- lead yang
        // sengaja/tidak sengaja dibiarkan di 0 selalu gagal disimpan dengan
        // pesan yang membingungkan (menyebut name/company yang sudah diisi).
        // Cek presence-nya secara eksplisit, bukan truthy-nya.
        if (!body.name || !body.company || body.value === undefined || body.value === null || body.value === '') {
          res.status(400).json({ success: false, error: 'name, company, dan value wajib diisi' });
          return;
        }
        await checkTerritory(user, body.territoryId);
        const lead = await prisma.lead.create({
          data: {
            createdById: user.id,
            name: body.name as string,
            company: body.company as string,
            email: (body.email as string) ?? null,
            phone: (body.phone as string) ?? null,
            status: (body.status as 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST') ?? 'NEW',
            value: body.value as number,
            source: (body.source as string) ?? null,
            assignedTo: (body.assignedTo as string) ?? user.id,
            notes: (body.notes as string) ?? null,
            territoryId: (body.territoryId as string) ?? null,
            // Long-tail UI-only fields (companies[]/position from
            // LeadManagement.tsx) with no dedicated column — same pattern
            // as Opportunity.extra.
            extra: (body.extra as object) ?? undefined,
          },
        });
        res.status(201).json({ success: true, data: lead });
        return;
      }

      if (req.method === 'DELETE') {
        // Bulk clear — LeadManagement.tsx's "Hapus Semua Lead" action.
        // Same restriction as single-record delete below.
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
        // ponytail: confirmation header guard so a stray script or mis-click
        // can't nuke the entire leads table — client must opt-in explicitly.
        if (req.headers['x-confirm'] !== 'HAPUS-SEMUA') {
          res.status(400).json({ success: false, error: 'Header x-confirm: HAPUS-SEMUA diperlukan untuk operasi ini' });
          return;
        }
        await prisma.lead.deleteMany({where:leadScope(user)});
        res.status(200).json({ success: true });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/POST/PUT/DELETE /api/leads/:id
    if (req.method === 'GET') {
      requireAuth(user);
      const lead = await prisma.lead.findFirst({ where: { ...leadScope(user), id }, include: { opportunities: { where: ownedSales(user) } } });
      if (!lead) {
        res.status(404).json({ success: false, error: 'Lead not found' });
        return;
      }
      res.status(200).json({ success: true, data: lead });
      return;
    }

    if (req.method === 'POST') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const closeDate = body.closeDate ? new Date(String(body.closeDate)) : new Date(Date.now() + 30 * 86400000);
      if (isNaN(closeDate.getTime())) return res.status(400).json({ success: false, error: 'Tanggal tidak valid' });
      const result = await prisma.$transaction(async tx => {
        // Concurrent clicks must check the relationship after acquiring the same lead lock.
        await tx.$queryRaw`SELECT id FROM leads WHERE id = ${id} FOR UPDATE`;
        const lead = await tx.lead.findFirst({ where: { ...leadScope(user), id }, include: { _count: { select: { opportunities: true } } } });
        if (!lead) return { code: 404, error: 'Lead tidak ditemukan.' };
        if (lead._count.opportunities || lead.status === 'WON' || lead.status === 'LOST')
          return { code: 409, error: 'Lead sudah ditutup atau memiliki peluang.' };
        const data = await tx.opportunity.create({ data: {
          name: (body.name as string) || `${lead.company} - ${lead.name}`,
          leadId: id, clientName: lead.company, contactPerson: lead.name, email: lead.email, phone: lead.phone,
          totalValue: lead.value, closeDate, stage: 'PROSPECTING', status: 'OPEN',
          ownerId: user.id, ownerName: user.name, createdBy: user.id,
          territoryId: lead.territoryId, source: lead.source, notes: lead.notes,
        } });
        if (lead.status === 'NEW' || lead.status === 'CONTACTED')
          await tx.lead.update({ where: { id }, data: { status: 'QUALIFIED' } });
        return { code: 201, data };
      });
      if (result.error) return res.status(result.code).json({ success: false, error: result.error });
      return res.status(201).json({ success: true, data: result.data });
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;
      await checkTerritory(user, body.territoryId);
      const lead = await prisma.lead.update({
        where: { ...leadScope(user), id },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.company !== undefined && { company: body.company as string }),
          ...(body.email !== undefined && { email: body.email as string }),
          ...(body.phone !== undefined && { phone: body.phone as string }),
          ...(body.status !== undefined && { status: body.status as 'NEW' | 'CONTACTED' | 'QUALIFIED' | 'PROPOSAL' | 'NEGOTIATION' | 'WON' | 'LOST' }),
          ...(body.value !== undefined && { value: body.value as number }),
          ...(body.assignedTo !== undefined && { assignedTo: body.assignedTo as string }),
          ...(body.notes !== undefined && { notes: body.notes as string }),
          ...(body.lastContact !== undefined && { lastContact: new Date(body.lastContact as string) }),
          ...(body.territoryId !== undefined && { territoryId: body.territoryId as string | null }),
          ...(body.extra !== undefined && { extra: body.extra as object }),
        },
      });
      res.status(200).json({ success: true, data: lead });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.lead.delete({ where: { id, AND: leadScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Lead not found' });
      return;
    }
    console.error('[api/leads] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/clients, /api/clients/:id
//
// Fase 1 item 2: Client used to be entirely localStorage-backed via
// src/services/api.ts's clientsApi (ClientForm.tsx, SalesTeam.tsx,
// OpportunityFormNew.tsx) even though the Client model has existed in
// prisma/schema.prisma from the start (it just had no route). That meant
// every browser had its own private, never-shared list of clients.
//
// Fase 1 item 5 (unify Client data model, 23 Sep 2026): the model's
// healthcare-shaped fields (idSatusehat/idFaskesBpjs/statusAkreditasi/
// volumePasien/jumlahTempatTidur) have been removed -- no relevant
// equivalent, and jumlahTempatTidur was silently feeding AI lead-scoring
// math (see src/utils/clientSegmentTier.ts). npwpFaskes/sistemLama were
// kept and renamed to npwp/vendorSebelumnya -- generic business concepts,
// not healthcare-specific.
// ---------------------------------------------------------------------

function generateCustomerId(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `CUS-${date}-${rand}`;
}

// Bab 10 gap #1 ("Client tanpa approval workflow", 23 Sep 2026): every new
// client now starts PENDING and needs one of these roles to decide --
// same approver set as Distributor/Store (Bab 9) and Territory.
const CLIENT_APPROVER_ROLES: Role[] = ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'];

// ---------------------------------------------------------------------
// /api/employees, /api/employees/:id
//
// Explicitly limit both list and detail queries to working-directory fields.
const directory = {
  id: true, namaLengkap: true, emailKantor: true, divisi: true, jabatan: true,
} satisfies Prisma.EmployeeSelect;
const hrKeys = [
  'namaLengkap', 'nik', 'tempatLahir', 'tanggalLahir', 'jenisKelamin', 'alamat',
  'nomorWa', 'emailPribadi', 'divisi', 'jabatan', 'levelJabatan', 'statusKaryawan',
  'tanggalBergabung', 'namaAtasan', 'npwp', 'nomorRekening', 'namaBank',
  'bpjsKetenagakerjaan', 'bpjsKesehatan', 'emailKantor', 'ndaSigned',
  'tanggalNda', 'levelAkses', 'asetPerusahaan',
] as const satisfies readonly (keyof Prisma.EmployeeCreateInput)[];

async function handleEmployees(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'private, no-store');
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    if (req.method === 'GET') {
      const select = user.role === 'SUPER_ADMIN' ? undefined : directory;
      const scope = user.role==='SUPER_ADMIN'||user.role==='MASTER_DATA_ADMIN' ? {} : {emailKantor:{in:teamEmails(user)}};
      const data = id
        ? await prisma.employee.findUnique({ where: { id, ...scope }, select })
        : await prisma.employee.findMany({ where:scope, select, orderBy: { createdAt: 'desc' } });
      if (!data) return res.status(404).json({ success: false, error: 'Karyawan tidak ditemukan' });
      return res.status(200).json({ success: true, data });
    }
    requireRole(user, ['SUPER_ADMIN']);
    if (id && req.method === 'DELETE') {
      await prisma.employee.delete({ where: { id } });
      await logAudit(user.id, 'employee.delete', 'Employee', id);
      return res.status(200).json({ success: true });
    }
    if ((!id && req.method === 'POST') || (id && req.method === 'PUT')) {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const data: Record<string, string | boolean | null> = {};
      for (const key of hrKeys) {
        const value = body[key];
        if (value === undefined) continue;
        if (key === 'ndaSigned' ? typeof value !== 'boolean' : value !== null && typeof value !== 'string') {
          return res.status(400).json({ success: false, error: 'Format data karyawan tidak sesuai.' });
        }
        data[key] = typeof value === 'string' ? value.trim() || null : value as boolean | null;
      }
      if ((!id || 'namaLengkap' in data) && !data.namaLengkap || !Object.keys(data).length) {
        return res.status(400).json({ success: false, error: 'Isi nama lengkap dan periksa data karyawan.' });
      }
      const employee = id
        ? await prisma.employee.update({ where: { id }, data })
        : await prisma.employee.create({ data: { ...data, namaLengkap: data.namaLengkap as string } });
      await logAudit(user.id, id ? 'employee.update' : 'employee.create', 'Employee', employee.id);
      return res.status(id ? 200 : 201).json({ success: true, data: employee });
    }
    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      return res.status(err.status).json({ success: false, error: err.message });
    }
    if ((err as { code?: string })?.code === 'P2025') {
      return res.status(404).json({ success: false, error: 'Karyawan tidak ditemukan' });
    }
    res.status(500).json({ success: false, error: 'Gagal memproses data karyawan.' });
  }
}

// Bab 34 fix (24 Sep 2026): Client columns added after the Prisma Client in
// this sandbox was last generated (no network to binaries.prisma.sh to
// regenerate it -- see MEMORY.md) -- read/written via raw SQL instead of
// the typed `prisma.client.*` calls used for every pre-existing field.
// `npx prisma generate` picks these up onto the typed client normally once
// migrated; this raw-SQL layer can be deleted at that point.
const CLIENT_EXTRA_COLUMNS: [string, string][] = [
  ['sektor_client', 'sektorClient'],
  ['alamat_pengiriman', 'alamatPengiriman'],
  ['alamat_sama_dengan_penagihan', 'alamatSamaDenganPenagihan'],
  ['website', 'website'],
  ['discount', 'discount'],
  ['discount_status', 'discountStatus'],
  ['discount_approval_status', 'discountApprovalStatus'],
  ['discount_approval_requested_at', 'discountApprovalRequestedAt'],
  ['discount_approval_decided_by_id', 'discountApprovalDecidedById'],
  ['discount_approval_decided_at', 'discountApprovalDecidedAt'],
];

function mapClientExtraRow(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [col, camel] of CLIENT_EXTRA_COLUMNS) {
    const v = row[col];
    // node-postgres returns DECIMAL as a string to avoid float rounding --
    // `discount` is small (0-100ish) so a plain Number() round-trip is safe.
    out[camel] = col === 'discount' && typeof v === 'string' ? Number(v) : v;
  }
  return out;
}

async function fetchClientExtra(clientId: string): Promise<Record<string, unknown>> {
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT ${CLIENT_EXTRA_COLUMNS.map(([col]) => `"${col}"`).join(', ')} FROM clients WHERE id = $1`,
    clientId,
  );
  return rows[0] ? mapClientExtraRow(rows[0]) : {};
}

async function fetchClientsExtraMap(clientIds: string[]): Promise<Map<string, Record<string, unknown>>> {
  const map = new Map<string, Record<string, unknown>>();
  if (clientIds.length === 0) return map;
  const rows = await prisma.$queryRawUnsafe<Record<string, unknown>[]>(
    `SELECT id, ${CLIENT_EXTRA_COLUMNS.map(([col]) => `"${col}"`).join(', ')} FROM clients WHERE id = ANY($1)`,
    clientIds,
  );
  for (const row of rows) map.set(row.id as string, mapClientExtraRow(row));
  return map;
}

// Whitelisted, directly PUT/POST-able extra fields. discountApprovalStatus
// and its requested/decided-by/at companions are deliberately EXCLUDED --
// those may only change via the request-discount-approval /
// decide-discount-approval actions below, so an ordinary profile-edit PUT
// can never forge its own approval.
async function applyClientExtraFields(clientId: string, body: Record<string, unknown>): Promise<void> {
  const sets: string[] = [];
  const values: unknown[] = [];
  let i = 1;
  const push = (col: string, val: unknown) => {
    sets.push(`"${col}" = $${i}`);
    values.push(val);
    i += 1;
  };
  if (body.sektorClient !== undefined) push('sektor_client', body.sektorClient);
  if (body.alamatPengiriman !== undefined) push('alamat_pengiriman', body.alamatPengiriman);
  if (body.alamatSamaDenganPenagihan !== undefined) push('alamat_sama_dengan_penagihan', body.alamatSamaDenganPenagihan);
  if (body.website !== undefined) push('website', body.website);

  if (sets.length === 0) return;
  values.push(clientId);
  await prisma.$executeRawUnsafe(`UPDATE clients SET ${sets.join(', ')} WHERE id = $${i}`, ...values);
}

// Server-side mirror of ClientForm.tsx's own submit guard ("Diskon di atas
// 20% memerlukan persetujuan atasan sebelum data dapat disimpan.") -- that
// check was previously ONLY client-side, so a direct API call could always
// save any discount with no approval at all.
async function validateClientDiscount(
  body: Record<string, unknown>,
  currentDiscount: unknown,
): Promise<string | null> {
  if (body.discount === undefined) return null;
  const discount = Number(body.discount);
  if (!Number.isFinite(discount) || discount < 0 || discount > 100) {
    return 'discount harus berupa angka 0-100';
  }
  if (discount > 20 && discount !== Number(currentDiscount)) {
    return 'Diskon di atas 20% memerlukan persetujuan atasan sebelum data dapat disimpan';
  }
  return null;
}

function outletScope(user:Actor) {
  if (managesSales(user) || user.role==='MASTER_DATA_ADMIN') return {};
  const ids = teamIds(user);
  return {OR:[{salesRepId:{in:ids}}, {salesRepId:null,submittedById:{in:ids}}]};
}
function profileScope(user:Actor) {
  return managesSales(user) || user.role==='MASTER_DATA_ADMIN' ? {} : {email:{in:teamEmails(user)}};
}
function createdScope(user:Actor) {
  return managesSales(user) ? {} : {createdById:{in:teamIds(user)}};
}
function requestedScope(user:Actor) {
  return managesSales(user) ? {} : {requestedById:{in:teamIds(user)}};
}
function targetsScope(user:Actor): Prisma.PerformanceTargetWhereInput {
  return managesSales(user) ? {} : {OR:[
    {salesRep:{email:{in:teamEmails(user)}}},
    user.role==='MASTER_DATA_ADMIN' ? {territoryId:{not:null}} : {territory:{assignedUserId:{in:teamIds(user)}}},
    {productId:{not:null}}
  ]};
}
async function checkProfile(user:Actor, id:unknown) {
  if (!managesSales(user) && (typeof id!=='string' ||
    !await prisma.salesRep.findFirst({where:{id,email:{in:teamEmails(user)}},select:{id:true}})))
    throw new ForbiddenError('Profil sales di luar tim.');
}

type Actor = import('../lib/auth.js').AuthedUser;

async function checkClient(user: Actor, clientId: unknown) {
  if (clientId == null) return;
  if (typeof clientId !== 'string' || !await prisma.client.findFirst({
    where: { id: clientId, ...clientScope(user) }, select: { id: true },
  })) throw new ForbiddenError('Klien tidak tersedia untuk akun ini.');
}

async function checkClientChild(user: Actor, req: ApiRequest, id: string | undefined, contact: boolean) {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const row = !id ? null : contact
    ? await prisma.clientContact.findUnique({ where: { id }, select: { clientId: true } })
    : await prisma.clientCommunication.findUnique({ where: { id }, select: { clientId: true } });
  const clientId = id ? row?.clientId : req.method === 'GET' ? getParam(req, 'clientId') : body.clientId;
  if (clientId == null) return;
  if (typeof clientId !== 'string') throw new ForbiddenError();
  await checkClient(user, clientId);
  const linked = contact ? body.reportsToId : body.contactId;
  if (linked != null && (typeof linked !== 'string' || !await prisma.clientContact.findFirst({
    where: { id: linked, clientId }, select: { id: true },
  }))) throw new ForbiddenError('Kontak harus berasal dari klien yang sama.');
}

async function handleClients(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/clients
      requireAuth(user);

      if (req.method === 'GET') {
        const clients = await prisma.client.findMany({ where: clientScope(user), orderBy: { createdAt: 'desc' } });
        const extraMap = await fetchClientsExtraMap(clients.map((c) => c.id));
        res.status(200).json({
          success: true,
          data: clients.map((c) => ({ ...c, ...(extraMap.get(c.id) ?? {}) })),
        });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.namaEntitas || !body.kategoriClient) {
          res.status(400).json({ success: false, error: 'namaEntitas dan kategoriClient wajib diisi' });
          return;
        }
        const discountError = await validateClientDiscount(body, null);
        if (discountError) {
          res.status(400).json({ success: false, error: discountError });
          return;
        }
        const client = await prisma.client.create({
          data: {
            discount: body.discount == null ? null : Number(body.discount),
            idCustomer: (body.idCustomer as string) || generateCustomerId(),
            namaEntitas: body.namaEntitas as string,
            kategoriClient: body.kategoriClient as string,
            owner: (body.owner as string) ?? user.id,
            alamatLengkap: (body.alamatLengkap as string) ?? null,
            koordinatGps: (body.koordinatGps as string) ?? null,
            nomorTelepon: (body.nomorTelepon as string) ?? null,
            emailResmi: (body.emailResmi as string) ?? null,
            namaPic: (body.namaPic as string) ?? null,
            jabatanPic: (body.jabatanPic as string) ?? null,
            whatsappPic: (body.whatsappPic as string) ?? null,
            statusHubungan: (body.statusHubungan as string) ?? null,
            paketAktif: (body.paketAktif as string) ?? null,
            modulTambahan: (body.modulTambahan as string) ?? null,
            statusKontrak: (body.statusKontrak as string) ?? null,
            statusSubscription: (body.statusSubscription as string) ?? null,
            tanggalMulaiLangganan: (body.tanggalMulaiLangganan as string) ?? null,
            tanggalHabisKontrak: (body.tanggalHabisKontrak as string) ?? null,
            totalNilaiKontrak: (body.totalNilaiKontrak as string) ?? null,
            fileKontrakDigital: (body.fileKontrakDigital as string) ?? null,
            statusEsign: (body.statusEsign as string) ?? null,
            npwp: (body.npwp as string) ?? null,
            vendorSebelumnya: (body.vendorSebelumnya as string) ?? null,
            salesFlow: (body.salesFlow as 'PROJECT' | 'RETAIL') ?? null,
            distributorId: (body.distributorId as string) ?? null,
            storeId: (body.storeId as string) ?? null,
            status: 'PENDING',
            submittedById: user.id,
            submittedAt: new Date(),
          },
        });
        await applyClientExtraFields(client.id, body);
        const extra = await fetchClientExtra(client.id);
        res.status(201).json({ success: true, data: { ...client, ...extra } });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/clients/:id
    if (req.method === 'GET') {
      requireAuth(user);
      const client = await prisma.client.findFirst({
        where: { id, ...clientScope(user) },
        include: {
          opportunities: { where: ownedSales(user) },
          // Bab 16.5 (24 Sep 2026): org tree/influence + customer
          // intelligence, dimuat sekalian di sini supaya halaman detail
          // client tidak perlu request terpisah untuk data yang selalu
          // ditampilkan bareng.
          contacts: { include: { _count: { select: { activities: true, communications: true } } }, orderBy: { createdAt: 'asc' } },
          intelligence: true,
        },
      });
      if (!client) {
        res.status(404).json({ success: false, error: 'Client not found' });
        return;
      }
      const extra = await fetchClientExtra(client.id);
      res.status(200).json({ success: true, data: { ...client, ...extra } });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;

      await checkClient(user, id);
      // Bab 34 fix (24 Sep 2026): real (server-tracked) discount approval,
      // replacing ClientForm.tsx's old handleRequestApproval which was a
      // pure-frontend `setTimeout` that "approved" a >20% discount 4
      // seconds after requesting it -- no approver, human or otherwise,
      // was ever actually involved. request-discount-approval just records
      // the request (any authenticated user); decide-discount-approval
      // requires CLIENT_APPROVER_ROLES, same set that decides the client's
      // own status.
      const action = body.action as 'request-discount-approval' | 'decide-discount-approval' | undefined;
      if (action === 'request-discount-approval' || action === 'decide-discount-approval') {
        const deciding = action === 'decide-discount-approval';
        if (deciding) requireRole(user, ['SUPER_ADMIN']);
        const discount = Number(body.discount);
        if (!Number.isFinite(discount) || discount <= 20 || discount > 100 || Number(discount.toFixed(2)) !== discount)
          return res.status(400).json({ success:false, error:'Diskon khusus harus di atas 20% hingga 100%, maksimal dua desimal.' });
        const decision = body.decision;
        if (deciding && decision !== 'approved' && decision !== 'rejected')
          return res.status(400).json({success:false,error:'Keputusan tidak valid.'});
        const approved = decision === 'approved';
        const changed = await prisma.client.updateMany({
          where: deciding ? {id, discountApprovalStatus:'pending', requestedDiscount:discount} :
            {id, OR:[{discountApprovalStatus:null},{discountApprovalStatus:{not:'pending'}},{requestedDiscount:null}]},
          data: deciding ? {
            discountApprovalStatus: approved ? 'approved' : 'rejected',
            discountStatus: approved ? 'Disetujui' : 'Ditolak',
            discountApprovalDecidedById:user.id, discountApprovalDecidedAt:new Date(),
            ...(approved && {discount}),
          } : {
            requestedDiscount:discount, discountApprovalStatus:'pending', discountStatus:'Menunggu Persetujuan',
            discountApprovalRequestedAt:new Date(), discountApprovalDecidedById:null, discountApprovalDecidedAt:null,
          },
        });
        if (!changed.count) return res.status(409).json({success:false,error:'Pengajuan berubah atau masih diproses. Muat ulang data klien.'});
        await logAudit(user.id, 'client.discount_approval.' + (deciding ? decision : 'request'), 'Client', id, undefined, {discount});
        const current = await prisma.client.findUniqueOrThrow({where:{id}});
        return res.status(200).json({success:true,data:{...current,...await fetchClientExtra(id)}});
      }

      const editableFields = [
        'namaEntitas', 'kategoriClient', 'owner', 'alamatLengkap', 'koordinatGps',
        'nomorTelepon', 'emailResmi', 'namaPic', 'jabatanPic',
        'whatsappPic', 'statusHubungan', 'paketAktif', 'modulTambahan', 'statusKontrak',
        'statusSubscription', 'tanggalMulaiLangganan', 'tanggalHabisKontrak',
        'totalNilaiKontrak', 'fileKontrakDigital', 'statusEsign', 'npwp', 'vendorSebelumnya',
        'salesFlow', 'distributorId', 'storeId',
      ] as const;

      // Bab 34 fix (24 Sep 2026, review grup menu "Tim Penjualan"): a
      // status change is ALWAYS an approval decision, not a profile edit --
      // it used to only require CLIENT_APPROVER_ROLES when the client's
      // CURRENT status was still PENDING (`isDeciding = ... && current.status
      // === 'PENDING'`), but `data.status = nextStatus` below was applied
      // UNCONDITIONALLY whenever nextStatus was present. Once a client had
      // already been approved (or rejected) once, isDeciding went false and
      // ANY authenticated user (requireAuth only, no role check at all) could
      // flip its status again -- with no audit log either, since that was
      // also gated on isDeciding. Distributor/Store don't have this bug:
      // their whole PUT is already requireRole()'d up front, unlike
      // Client's. Fix: any actual status change requires the approver role
      // and gets audited, regardless of the client's current status.
      const nextStatus = body.status as 'PENDING' | 'APPROVED' | 'REJECTED' | undefined;
      let isStatusChange = false;
      let previousStatus: string | undefined;
      if (nextStatus !== undefined) {
        const current = await prisma.client.findUnique({ where: { id } });
        if (!current) {
          res.status(404).json({ success: false, error: 'Client not found' });
          return;
        }
        previousStatus = current.status;
        isStatusChange = nextStatus !== current.status;
        if (isStatusChange) requireRole(user, CLIENT_APPROVER_ROLES);
      }

      const snapshot = await prisma.client.findUniqueOrThrow({where:{id},select:{discount:true,updatedAt:true,discountApprovalStatus:true}});
      if (body.discount !== undefined) {
        const discountError = await validateClientDiscount(body, snapshot.discount);
        if (discountError) {
          res.status(400).json({ success: false, error: discountError });
          return;
        }
      }

      const data: Record<string, unknown> = {};
      for (const field of editableFields) {
        if (body[field] !== undefined) data[field] = body[field];
      }
      if (nextStatus !== undefined) data.status = nextStatus;
      if (isStatusChange) {
        data.decidedById = user!.id;
        data.decidedAt = new Date();
      }
      if (body.rejectionNote !== undefined) data.rejectionNote = body.rejectionNote as string;

      if (body.discount !== undefined && Number(body.discount) !== Number(snapshot.discount)) {
        if (snapshot.discountApprovalStatus === 'pending')
          return res.status(409).json({success:false,error:'Tunggu keputusan diskon terlebih dahulu.'});
        Object.assign(data, {discount:Number(body.discount), requestedDiscount:null, discountStatus:null,
          discountApprovalStatus:null, discountApprovalDecidedById:null, discountApprovalDecidedAt:null, discountApprovalRequestedAt:null});
      }
      const client = await prisma.client.update({ where: { id, updatedAt:snapshot.updatedAt }, data });
      if (isStatusChange) {
        await logAudit(
          user.id,
          nextStatus === 'APPROVED' ? 'client.approve' : nextStatus === 'REJECTED' ? 'client.reject' : 'client.status_change',
          'Client',
          id,
          { status: previousStatus },
          { status: nextStatus, rejectionNote: (body.rejectionNote as string) ?? null },
        );
      }
      await applyClientExtraFields(id, body);
      const extra = await fetchClientExtra(id);
      res.status(200).json({ success: true, data: { ...client, ...extra } });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.client.delete({ where: { id, AND: clientScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Client not found' });
      return;
    }
    console.error('[api/clients] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/client-contacts, /api/client-contacts/:id
//
// Bab 16.5 (24 Sep 2026): Organisation Tree & Influence Mapping -- lihat
// catatan desain lengkap di prisma/schema.prisma dekat model
// ClientContact. List/create lewat query string ?clientId= (satu client
// sekaligus -- tidak ada kebutuhan nyata untuk daftar semua kontak lintas
// client di UI manapun).
// ---------------------------------------------------------------------

async function handleClientContacts(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    await checkClientChild(user, req, id, true);

    if (!id) {
      const clientId = getParam(req, 'clientId');

      if (req.method === 'GET') {
        if (!clientId) {
          res.status(400).json({ success: false, error: 'clientId wajib diisi' });
          return;
        }
        const contacts = await prisma.clientContact.findMany({
          where: { clientId },
          include: { _count: { select: { activities: true, communications: true } } },
          orderBy: { createdAt: 'asc' },
        });
        res.status(200).json({ success: true, data: contacts });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.clientId || !body.nama || !body.influenceRole) {
          res.status(400).json({ success: false, error: 'clientId, nama, dan influenceRole wajib diisi' });
          return;
        }
        const contact = await prisma.clientContact.create({
          data: {
            clientId: body.clientId as string,
            nama: body.nama as string,
            jabatan: (body.jabatan as string) ?? null,
            email: (body.email as string) ?? null,
            telepon: (body.telepon as string) ?? null,
            whatsapp: (body.whatsapp as string) ?? null,
            influenceRole: body.influenceRole as
              | 'DECISION_MAKER'
              | 'APPROVER'
              | 'INFLUENCER'
              | 'TECHNICAL_ADVISOR'
              | 'CONSULTANT',
            relationshipStatus: (body.relationshipStatus as 'POSITIVE' | 'NEUTRAL' | 'NEGATIVE') ?? 'NEUTRAL',
            closeness: (body.closeness as 'BARU_KENAL' | 'KENAL_BAIK' | 'CHAMPION') ?? 'BARU_KENAL',
            reportsToId: (body.reportsToId as string) ?? null,
            notes: (body.notes as string) ?? null,
            createdById: user.id,
          },
        });
        res.status(201).json({ success: true, data: contact });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/client-contacts/:id
    if (req.method === 'GET') {
      const contact = await prisma.clientContact.findUnique({
        where: { id },
        include: {
          _count: { select: { activities: true, communications: true } },
          activities: { orderBy: { createdAt: 'desc' } },
          communications: { orderBy: { occurredAt: 'desc' } },
        },
      });
      if (!contact) {
        res.status(404).json({ success: false, error: 'Contact not found' });
        return;
      }
      res.status(200).json({ success: true, data: contact });
      return;
    }

    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.reportsToId !== undefined && body.reportsToId === id) {
        res.status(400).json({ success: false, error: 'Kontak tidak bisa melapor ke dirinya sendiri' });
        return;
      }
      // Bab 38 (24 Sep 2026, lanjutan review "no-gap" Bab 16.5): cek di
      // atas cuma menolak lapor ke diri sendiri secara LANGSUNG
      // (A->A), bukan siklus lebih panjang (A->B->A, atau A->B->C->A).
      // ClientOrgTreePanel.tsx's ContactNode SUDAH punya pengaman render
      // (ancestorIds) supaya siklus tidak bikin infinite loop/crash --
      // tapi efeknya kontak yang ada di siklus jadi TIDAK PERNAH jadi
      // root maupun child manapun (reportsToId-nya valid, jadi bukan
      // root; tapi rantainya melingkar, jadi tidak pernah "sampai" ke
      // root) -- hilang total dari tampilan tanpa pesan error apa pun.
      // Ditutup di sini: telusuri rantai reportsToId dari calon atasan
      // baru ke atas, tolak kalau ketemu id kontak ini sendiri di
      // tengah jalan. Dibatasi 200 langkah supaya data lama yang
      // (secara teori) sudah punya siklus tidak bikin loop tak
      // berujung di sini juga.
      if (body.reportsToId !== undefined && body.reportsToId !== null) {
        let cursor: string | null = body.reportsToId as string;
        let hops = 0;
        while (cursor && hops < 200) {
          if (cursor === id) {
            res.status(400).json({ success: false, error: 'Tidak bisa menyimpan: perubahan ini akan membuat siklus pelaporan (A melapor ke B yang (tidak langsung) melapor balik ke A)' });
            return;
          }
          const parent: { reportsToId: string | null } | null = await prisma.clientContact.findUnique({
            where: { id: cursor },
            select: { reportsToId: true },
          });
          cursor = parent?.reportsToId ?? null;
          hops += 1;
        }
      }
      const editableFields = [
        'nama', 'jabatan', 'email', 'telepon', 'whatsapp',
        'influenceRole', 'relationshipStatus', 'closeness', 'reportsToId', 'notes',
      ] as const;
      const data: Record<string, unknown> = {};
      for (const field of editableFields) {
        if (body[field] !== undefined) data[field] = body[field];
      }
      const contact = await prisma.clientContact.update({ where: { id }, data });
      res.status(200).json({ success: true, data: contact });
      return;
    }

    if (req.method === 'DELETE') {
      await prisma.clientContact.delete({ where: { id } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Contact not found' });
      return;
    }
    console.error('[api/client-contacts] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/client-intelligence/:clientId
//
// Bab 16.5 (24 Sep 2026): Customer Intelligence MVP -- satu-satu dengan
// Client (lihat catatan desain di schema.prisma). URL-nya pakai clientId
// langsung (bukan id record intelligence-nya sendiri) karena relasinya
// 1:1 -- GET mengembalikan data: null kalau belum pernah diisi (bukan
// 404), supaya frontend bisa langsung render form kosong tanpa
// nge-handle error khusus.
// ---------------------------------------------------------------------

async function handleClientIntelligence(clientId: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    await checkClient(user, clientId);

    if (!clientId) {
      res.status(400).json({ success: false, error: 'clientId wajib diisi di URL' });
      return;
    }

    if (req.method === 'GET') {
      const intelligence = await prisma.clientIntelligence.findUnique({ where: { clientId } });
      res.status(200).json({ success: true, data: intelligence ?? null });
      return;
    }

    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const fields = {
        profilBisnis: (body.profilBisnis as string) ?? null,
        proyekBerjalan: (body.proyekBerjalan as string) ?? null,
        kompetitorEksisting: (body.kompetitorEksisting as string) ?? null,
        sumberInformasi: (body.sumberInformasi as string) ?? null,
        catatanTambahan: (body.catatanTambahan as string) ?? null,
        // `as object`, bukan Prisma.InputJsonValue -- pola yang sama
        // dipakai Opportunity.extra di atas (Prisma.InputJsonValue tidak
        // ter-export dengan benar dari client version ini, lihat 154
        // error tsc pre-existing di MEMORY.md section 26/27).
        links: body.links !== undefined ? (body.links as object) : undefined,
        updatedById: user.id,
      };
      const intelligence = await prisma.clientIntelligence.upsert({
        where: { clientId },
        create: { clientId, ...fields },
        update: fields,
      });
      res.status(200).json({ success: true, data: intelligence });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/client-intelligence] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/client-communications, /api/client-communications/:id
//
// Bab 16.5 lanjutan (24 Sep 2026): menggantikan tab "Komunikasi" yang
// sebelumnya cuma useState lokal frontend (tidak pernah tersimpan). Lihat
// catatan desain lengkap di schema.prisma dekat model
// ClientCommunication untuk kenapa ini SENGAJA terpisah dari
// OpportunityActivity -- di sini TIDAK ADA kewajiban punya Opportunity
// sama sekali, cukup clientId.
// ---------------------------------------------------------------------

const COMMUNICATION_TYPES = ['TELEPON', 'EMAIL', 'MEETING', 'WHATSAPP', 'VISIT'] as const;

async function handleClientCommunications(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    await checkClientChild(user, req, id, false);

    if (!id) {
      const clientId = getParam(req, 'clientId');

      if (req.method === 'GET') {
        if (!clientId) {
          res.status(400).json({ success: false, error: 'clientId wajib diisi' });
          return;
        }
        const communications = await prisma.clientCommunication.findMany({
          where: { clientId },
          orderBy: { occurredAt: 'desc' },
        });
        res.status(200).json({ success: true, data: communications });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.clientId || !body.type || !body.title || !body.description || !body.occurredAt) {
          res.status(400).json({
            success: false,
            error: 'clientId, type, title, description, dan occurredAt wajib diisi',
          });
          return;
        }
        if (!COMMUNICATION_TYPES.includes(body.type as (typeof COMMUNICATION_TYPES)[number])) {
          res.status(400).json({ success: false, error: `type tidak valid: ${body.type}` });
          return;
        }
        const communication = await prisma.clientCommunication.create({
          data: {
            clientId: body.clientId as string,
            type: body.type as (typeof COMMUNICATION_TYPES)[number],
            title: body.title as string,
            description: body.description as string,
            categories: body.categories !== undefined ? (body.categories as object) : undefined,
            contactId: (body.contactId as string) ?? null,
            occurredAt: new Date(body.occurredAt as string),
            createdById: user!.id,
          },
        });
        res.status(201).json({ success: true, data: communication });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/client-communications/:id
    if (req.method === 'GET') {
      const communication = await prisma.clientCommunication.findUnique({ where: { id } });
      if (!communication) {
        res.status(404).json({ success: false, error: 'Communication not found' });
        return;
      }
      res.status(200).json({ success: true, data: communication });
      return;
    }

    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.type !== undefined && !COMMUNICATION_TYPES.includes(body.type as (typeof COMMUNICATION_TYPES)[number])) {
        res.status(400).json({ success: false, error: `type tidak valid: ${body.type}` });
        return;
      }
      const data: Record<string, unknown> = {};
      if (body.type !== undefined) data.type = body.type;
      if (body.title !== undefined) data.title = body.title;
      if (body.description !== undefined) data.description = body.description;
      if (body.categories !== undefined) data.categories = body.categories;
      if (body.contactId !== undefined) data.contactId = body.contactId;
      if (body.occurredAt !== undefined) data.occurredAt = new Date(body.occurredAt as string);
      const communication = await prisma.clientCommunication.update({ where: { id }, data });
      res.status(200).json({ success: true, data: communication });
      return;
    }

    if (req.method === 'DELETE') {
      await prisma.clientCommunication.delete({ where: { id } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Communication not found' });
      return;
    }
    console.error('[api/client-communications] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/sales-reps, /api/sales-reps/:id
//
// Fase 1 item 2 (23 Sep 2026): SalesRep already existed in
// prisma/schema.prisma (a deliberately minimal identity record -- see
// src/types/salesRep.ts -- just enough for PerformanceTarget/
// CommissionRecord to reference) but had no route, so
// salesRepsRepository.ts was localStorage-only. Plain CRUD, no
// healthcare-shaped fields, no schema gap.
// ---------------------------------------------------------------------

async function handleSalesReps(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      requireAuth(user);

      if (req.method === 'GET') {
        const salesReps = await prisma.salesRep.findMany({ where:profileScope(user), orderBy: { createdAt: 'desc' } });
        res.status(200).json({ success: true, data: salesReps });
        return;
      }

      if (req.method === 'POST') {
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.name || !body.email || !body.role) {
          res.status(400).json({ success: false, error: 'name, email, dan role wajib diisi' });
          return;
        }
        if (user.role==='SALES_MANAGER' && !teamEmails(user).includes(String(body.email))) throw new ForbiddenError();
        const existing = await prisma.salesRep.findUnique({ where: { email: body.email as string } });
        if (existing) {
          res.status(409).json({ success: false, error: `Email "${body.email}" sudah dipakai sales rep lain` });
          return;
        }
        const salesRep = await prisma.salesRep.create({
          data: {
            name: body.name as string,
            email: body.email as string,
            role: body.role as string,
          },
        });
        res.status(201).json({ success: true, data: salesRep });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    if (req.method === 'GET') {
      requireAuth(user);
      const salesRep = await prisma.salesRep.findUnique({ where: { id, AND: profileScope(user) } });
      if (!salesRep) {
        res.status(404).json({ success: false, error: 'Sales rep not found' });
        return;
      }
      res.status(200).json({ success: true, data: salesRep });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.email !== undefined && user.role !== 'SUPER_ADMIN') {
        const current = await prisma.salesRep.findUniqueOrThrow({ where: { id }, select: { email:true } });
        if (current.email !== body.email) throw new ForbiddenError('Perubahan email sales memerlukan Super Admin.');
      }
      const salesRep = await prisma.salesRep.update({
        where: { id, AND: profileScope(user) },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.email !== undefined && { email: body.email as string }),
          ...(body.role !== undefined && { role: body.role as string }),
        },
      });
      res.status(200).json({ success: true, data: salesRep });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
      const removed = await prisma.salesRep.deleteMany({
        where: { id, ...profileScope(user), commissionRecords: { none: {} }, performanceTargets: { none: {} } },
      });
      if (!removed.count) return res.status(409).json({success:false,error:'Sales tidak tersedia atau masih memiliki komisi atau target.'});
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Sales rep not found' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Email sudah dipakai sales rep lain' });
      return;
    }
    console.error('[api/sales-reps] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/performance-targets, /api/performance-targets/:id
//
// Fase 1 item 2 (23 Sep 2026): mirrors src/types/performanceTarget.ts's
// "exclusive arc" rule (exactly one of productId/salesRepId/territoryId).
// Filtering by entity (getForEntity in performanceTargetsRepository.ts)
// is done client-side over the full list rather than via extra query
// params -- no existing route in this file relies on anything past
// resource/id surviving vercel.json's rewrite, so this doesn't either.
// ---------------------------------------------------------------------

function monthlyPeriod(value: unknown) {
  return typeof value === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])-01$/.test(value);
}

function validatePerformanceTargetBody(body: Record<string, unknown>): string | null {
  const entityCount = [body.productId, body.salesRepId, body.territoryId].filter(
    (v) => v !== undefined && v !== null
  ).length;
  if (entityCount !== 1) return 'Harus mengisi tepat satu dari productId, salesRepId, atau territoryId';
  if (!monthlyPeriod(body.period)) return 'Periode target harus tanggal 1 (YYYY-MM-01).';
  if (typeof body.target !== 'number' || body.target < 0) return 'Target harus angka >= 0';
  return null;
}

async function handlePerformanceTargets(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      requireAuth(user);

      if (req.method === 'GET') {
        const targets = await prisma.performanceTarget.findMany({ where:targetsScope(user), orderBy: { period: 'desc' } });
        res.status(200).json({ success: true, data: targets });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        requireRole(user, ['SUPER_ADMIN','SALES_MANAGER','MASTER_DATA_ADMIN']);
        if (body.salesRepId) requireRole(user, ['SUPER_ADMIN','SALES_MANAGER']);
        const validationError = validatePerformanceTargetBody(body);
        if (validationError) {
          res.status(400).json({ success: false, error: validationError });
          return;
        }
        if (body.salesRepId) await checkProfile(user,body.salesRepId);
        if (body.territoryId && user.role!=='MASTER_DATA_ADMIN') await checkTerritory(user,body.territoryId);
        const target = await prisma.performanceTarget.create({
          data: {
            productId: (body.productId as string) ?? null,
            salesRepId: (body.salesRepId as string) ?? null,
            territoryId: (body.territoryId as string) ?? null,
            period: new Date(body.period as string),
            target: body.target as number,
            actual: (body.actual as number) ?? 0,
            forecast: (body.forecast as number) ?? null,
          },
        });
        res.status(201).json({ success: true, data: target });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    if (req.method === 'GET') {
      requireAuth(user);
      const target = await prisma.performanceTarget.findUnique({ where: { id, AND: targetsScope(user) } });
      if (!target) {
        res.status(404).json({ success: false, error: 'Performance target not found' });
        return;
      }
      res.status(200).json({ success: true, data: target });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      requireRole(user, ['SUPER_ADMIN','SALES_MANAGER','MASTER_DATA_ADMIN']);
      const existing = await prisma.performanceTarget.findUnique({where:{id,AND: targetsScope(user)},select:{salesRepId:true}});
      if (!existing) throw new ForbiddenError();
      if (existing?.salesRepId) requireRole(user, ['SUPER_ADMIN','SALES_MANAGER']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (body.period !== undefined && !monthlyPeriod(body.period))
        return res.status(400).json({success:false,error:'Periode target harus tanggal 1 (YYYY-MM-01).'});
      // Bab 32/33 (24 Sep 2026): PUT had no validation at all (only POST's
      // validatePerformanceTargetBody did) -- an empty/invalid Quota Target
      // input client-side becomes NaN, which JSON.stringify serializes as
      // literal `null` (not dropped, unlike `undefined`), which then hit
      // Prisma's non-nullable `target`/`actual` Decimal columns as an
      // explicit null and crashed with a generic 500 instead of a clear 400.
      if (body.target !== undefined && (typeof body.target !== 'number' || Number.isNaN(body.target) || body.target < 0)) {
        res.status(400).json({ success: false, error: 'Target harus angka >= 0' });
        return;
      }
      if (body.actual !== undefined && (typeof body.actual !== 'number' || Number.isNaN(body.actual) || body.actual < 0)) {
        res.status(400).json({ success: false, error: 'Actual harus angka >= 0' });
        return;
      }
      const target = await prisma.performanceTarget.update({
        where: { id, AND:targetsScope(user) },
        data: {
          ...(body.target !== undefined && { target: body.target as number }),
          ...(body.actual !== undefined && { actual: body.actual as number }),
          ...(body.forecast !== undefined && { forecast: body.forecast as number }),
          ...(body.period !== undefined && { period: new Date(body.period as string) }),
        },
      });
      res.status(200).json({ success: true, data: target });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.performanceTarget.delete({ where: { id, AND: targetsScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Performance target not found' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Sudah ada target untuk entity dan period yang sama' });
      return;
    }
    console.error('[api/performance-targets] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/commissions, /api/commissions/:id
//
// Fase 1 item 2 (23 Sep 2026). CommissionStatus is a SCREAMING_SNAKE_CASE
// Prisma enum server-side (PENDING/APPROVED/PAID), a lower-case string
// literal client-side (src/types/commission.ts) -- same translation
// pattern as Lead.status in leadsRepository.ts.
// ---------------------------------------------------------------------

function commissionScope(user: Actor, write = false): Prisma.CommissionRecordWhereInput {
  if (managesSales(user)) return {};
  if (user.role === 'MASTER_DATA_ADMIN') return {id:{in:[]}};
  const emails = write ? (user.members ?? []).map(m => m.email) : teamEmails(user);
  return {salesRep:{email:{in:emails}}};
}

function commissionAmounts(body:Record<string,unknown>, current?:{baseCommission:unknown;bonuses:unknown}) {
  const cents=(v:unknown)=>Math.round(Number(v)*100);
  const base=cents(body.baseCommission??current?.baseCommission??0);
  const bonus=cents(body.bonuses??current?.bonuses??0);
  if(!Number.isSafeInteger(base+bonus) || base<0 || bonus<0)
    throw new QuoteConflict('Komisi dan bonus harus berupa angka positif atau nol.');
  return {baseCommission:base/100,bonuses:bonus/100,totalCommission:(base+bonus)/100};
}

async function handleCommissions(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      requireAuth(user);

      if (req.method === 'GET') {
        // A manager can read their own pay. Only Super Admin may process it.
        const records = await prisma.commissionRecord.findMany({
          where:commissionScope(user), orderBy:{period:'desc'},
        });
        res.status(200).json({ success: true, data: records });
        return;
      }

      if (req.method === 'POST') {
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.salesRepId || !monthlyPeriod(body.period)) {
          res.status(400).json({ success: false, error: 'Profil sales dan periode tanggal 1 (YYYY-MM-01) wajib diisi' });
          return;
        }
        if ((body.status !== undefined && String(body.status).toUpperCase() !== 'PENDING') || body.paymentDate != null)
          return res.status(400).json({success:false,error:'Komisi baru harus menunggu persetujuan tanpa tanggal pembayaran.'});
        if (user.role==='SALES_MANAGER' && (typeof body.salesRepId!=='string' ||
            !await prisma.salesRep.findFirst({where:{id:body.salesRepId,AND:{email:{in:(user.members??[]).map(m=>m.email)}}},select:{id:true}})))
          throw new ForbiddenError('Manajer hanya dapat memproses komisi anggota tim.');
        const record = await prisma.commissionRecord.create({
          data: {
            salesRepId: body.salesRepId as string,
            period: new Date(body.period as string),
            ...commissionAmounts(body),
            status: 'PENDING',
            deals: (body.deals as number) ?? 0,
            paymentDate: body.paymentDate ? new Date(body.paymentDate as string) : null,
          },
        });
        res.status(201).json({ success: true, data: record });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    if (req.method === 'GET') {
      requireAuth(user);
      const record = await prisma.commissionRecord.findFirst({ where: { id, ...commissionScope(user) } });
      if (!record) {
        res.status(404).json({ success: false, error: 'Commission record not found' });
        return;
      }
      res.status(200).json({ success: true, data: record });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Bab 34 fix (24 Sep 2026, review grup menu "Tim Penjualan"): there
      // used to be ZERO status-transition validation here -- the frontend
      // (CommissionCalculator.tsx's "Konfirmasi Pembayaran") was the only
      // thing stopping a PENDING record from jumping straight to PAID,
      // and a direct API call bypassed that entirely. Only forward
      // transitions are allowed (PENDING -> APPROVED -> PAID); sending the
      // same status back (e.g. re-saving other fields) is a no-op, not an
      // error.
      const current = await prisma.commissionRecord.findUnique({ where: { id, AND: commissionScope(user,true) } });
      if (!current) return res.status(404).json({success:false,error:'Komisi tidak ditemukan.'});
      const next = body.status === undefined ? current.status : String(body.status).toUpperCase();
      const approving = current.status === 'PENDING' && next === 'APPROVED';
      const paying = current.status === 'APPROVED' && next === 'PAID';
      if (next !== current.status && !approving && !paying)
        return res.status(400).json({success:false,error:'Urutan komisi harus PENDING, APPROVED, lalu PAID.'});
      if ((current.status !== 'PENDING' || approving) &&
          ['baseCommission','bonuses','deals'].some(field => body[field] !== undefined))
        return res.status(409).json({success:false,error:'Ubah nominal sebelum mengajukan persetujuan.'});
      if (body.paymentDate !== undefined && !paying)
        return res.status(400).json({success:false,error:'Tanggal pembayaran hanya boleh diisi saat pembayaran.'});
      const paidOn = paying ? String(body.paymentDate ?? new Date(Date.now() + 7 * 3600000).toISOString().slice(0,10)) : '';
      if (paying && (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn) || !Number.isFinite(Date.parse(paidOn)) ||
          new Date(paidOn).toISOString().slice(0,10) !== paidOn))
        return res.status(400).json({success:false,error:'Tanggal pembayaran tidak valid.'});

      const record = await prisma.commissionRecord.update({
        where: { id, AND:commissionScope(user,true),updatedAt:current.updatedAt },
        data: {
          ...commissionAmounts(body,current),
          ...(body.status !== undefined && { status: (body.status as string).toUpperCase() as 'PENDING' | 'APPROVED' | 'PAID' }),
          ...(body.deals !== undefined && { deals: body.deals as number }),
          ...(paying && { paymentDate: new Date(paidOn) }),
        },
      });
      res.status(200).json({ success: true, data: record });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.commissionRecord.delete({ where: { id, AND: commissionScope(user,true) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if(err instanceof QuoteConflict) return res.status(409).json({success:false,error:err.message});
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Commission record not found' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Sudah ada payout record untuk sales rep dan period yang sama' });
      return;
    }
    console.error('[api/commissions] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/opportunities, /api/opportunities/:id
//
// Third of the three pilot modules named in Fase 1 item 2. Opportunity
// carries the ~40 UI-only "Overview/Commercial/Technical Detail" fields
// from src/types/opportunity.ts in a single `extra` JSON column rather
// than one column each (see the modeling note at the top of
// prisma/schema.prisma) — callers pass those under body.extra and
// everything else maps to real columns.
// ---------------------------------------------------------------------

async function handleOpportunities(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/opportunities
      requireAuth(user);

      if (req.method === 'GET') {
        const opportunities = await prisma.opportunity.findMany({
          where: ownedSales(user),
          include: { products: true, activities: true },
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: opportunities });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.name || !body.clientName || !body.contactPerson || !body.closeDate) {
          res.status(400).json({
            success: false,
            error: 'name, clientName, contactPerson, dan closeDate wajib diisi',
          });
          return;
        }
        const products = (body.products as ProductItemInput[] | undefined) ?? [];

        const initialStatus = body.stage === 'CLOSED_WON' ? 'WON' : body.stage === 'CLOSED_LOST' ? 'LOST'
          : (body.status as 'OPEN' | 'WON' | 'LOST') ?? 'OPEN';
        await checkClient(user, body.clientId);
        await checkTerritory(user, body.territoryId);
        if (body.leadId != null && (typeof body.leadId !== 'string' || !await prisma.lead.findFirst({
          where: { id:body.leadId, ...leadScope(user) }, select: { id:true },
        }))) throw new ForbiddenError('Lead tidak tersedia.');
        const owner = await resolveSalesOwner(user,body.ownerId);
        const opportunity = await prisma.opportunity.create({
          data: {
            name: body.name as string,
            leadId: (body.leadId as string) ?? null,
            clientId: (body.clientId as string) ?? null,
            clientName: body.clientName as string,
            contactPerson: body.contactPerson as string,
            email: (body.email as string) ?? null,
            phone: (body.phone as string) ?? null,
            totalValue: (body.totalValue as number) ?? 0,
            currency: (body.currency as string) ?? 'IDR',
            probability: (body.probability as number) ?? 0,
            closeDate: new Date(body.closeDate as string),
            stage: initialStatus === 'WON' ? 'CLOSED_WON' : initialStatus === 'LOST' ? 'CLOSED_LOST'
              : (body.stage as 'PROSPECTING' | 'PROPOSAL' | 'NEGOTIATION') ?? 'PROSPECTING',
            status: initialStatus,
            actualCloseDate: initialStatus === 'OPEN' ? null : body.actualCloseDate ? new Date(String(body.actualCloseDate)) : new Date(),
            ownerId: owner.id,
            ownerName: owner.name,
            source: (body.source as string) ?? null,
            description: (body.description as string) ?? null,
            notes: (body.notes as string) ?? null,
            salesFlow: (body.salesFlow as 'PROJECT' | 'RETAIL') ?? null,
            territoryId: (body.territoryId as string) ?? null,
            extra: (body.extra as object) ?? undefined,
            createdBy: user.id,
            products: {
              create: products.map((p) => ({
                productId: p.productId ?? null,
                productName: p.productName,
                quantity: p.quantity,
                unitPrice: p.unitPrice,
                totalPrice: p.totalPrice,
              })),
            },
          },
          include: { products: true, activities: true },
        });
        res.status(201).json({ success: true, data: opportunity });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/POST/DELETE /api/opportunities/:id — POST logs an activity
    // (src/types/opportunity.ts's Activity[]) against this opportunity.
    if (req.method === 'GET') {
      requireAuth(user);
      const opportunity = await prisma.opportunity.findFirst({
        where: { id, ...ownedSales(user) },
        include: { products: true, activities: true },
      });
      if (!opportunity) {
        res.status(404).json({ success: false, error: 'Opportunity not found' });
        return;
      }
      res.status(200).json({ success: true, data: opportunity });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      // Bab 10 gap #5: ownership check -- see requireOwnerOrRole's doc
      // comment in lib/rbac.ts.
      const currentOpportunity = await prisma.opportunity.findUnique({ where: { id } });
      if (!currentOpportunity) {
        res.status(404).json({ success: false, error: 'Opportunity not found' });
        return;
      }
      requireOwnerOrRole(user, currentOpportunity.ownerId, ['SUPER_ADMIN', 'SALES_MANAGER']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      await checkTerritory(user, body.territoryId);
      // FR-04 (src/types/opportunity.ts): closeReason/closeDetail are
      // required before an opportunity can move to Closed Won/Lost —
      // enforced here too, not just in the form UI.
      const nextStatus = body.stage === 'CLOSED_WON' ? 'WON' : body.stage === 'CLOSED_LOST' ? 'LOST'
        : body.status as 'OPEN' | 'WON' | 'LOST' | undefined;
      if (nextStatus && nextStatus !== 'OPEN' && !body.closeReason) {
        res.status(400).json({ success: false, error: 'closeReason wajib diisi untuk Closed Won/Lost' });
        return;
      }
      const opportunity = await prisma.$transaction(async tx=>{
        await tx.$queryRaw`SELECT id FROM opportunities WHERE id = ${id} FOR UPDATE`;
        const accepted=await tx.quotation.findFirst({where:{opportunityId:id,status:'APPROVED'},include:quoteDetails});
        const linked=await tx.contract.findUnique({where:{opportunityId:id}});
        const agreed=accepted?.totalAmount??linked?.value;
        if(agreed && body.totalValue!==undefined && Number(body.totalValue)!==Number(agreed))
          throw new QuoteConflict('Nilai peluang harus sama dengan penawaran disetujui atau kontrak.');
        if(!accepted && nextStatus==='WON' && await tx.quotation.count({where:{opportunityId:id,status:{in:['DRAFT','SENT']}}}))
          throw new QuoteConflict('Selesaikan persetujuan penawaran sebelum menutup peluang.');
        if(accepted && body.products!==undefined) body.products=netProducts(accepted);
        return tx.opportunity.update({
        where: { id,updatedAt:currentOpportunity.updatedAt },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.clientName !== undefined && { clientName: body.clientName as string }),
          ...(body.contactPerson !== undefined && { contactPerson: body.contactPerson as string }),
          ...(body.totalValue !== undefined && { totalValue: body.totalValue as number }),
          ...(body.probability !== undefined && { probability: body.probability as number }),
          ...(body.closeDate !== undefined && { closeDate: new Date(body.closeDate as string) }),
          ...(nextStatus === 'OPEN' ? { actualCloseDate: null } :
            nextStatus || body.actualCloseDate ? { actualCloseDate: body.actualCloseDate
              ? new Date(String(body.actualCloseDate)) : currentOpportunity.actualCloseDate ?? new Date() } : {}),
          stage: nextStatus === 'WON' ? 'CLOSED_WON' : nextStatus === 'LOST' ? 'CLOSED_LOST'
            : (body.stage as 'PROSPECTING' | 'PROPOSAL' | 'NEGOTIATION' | undefined)
              ?? (nextStatus === 'OPEN' && currentOpportunity.status !== 'OPEN' ? 'PROSPECTING' : currentOpportunity.stage),
          ...(nextStatus !== undefined && { status: nextStatus }),
          ...(body.lossReason !== undefined && { lossReason: body.lossReason as string }),
          ...(body.closeReason !== undefined && { closeReason: body.closeReason as string | null }),
          ...(body.closeDetail !== undefined && { closeDetail: body.closeDetail as string | null }),
          ...(body.notes !== undefined && { notes: body.notes as string }),
          ...(body.territoryId !== undefined && { territoryId: body.territoryId as string | null }),
          ...(body.extra !== undefined && { extra: body.extra as object }),
          // The UI always sends the complete current products/activities
          // array on every save (never a delta), so a full delete+recreate
          // is the simplest correct sync — see opportunitiesRepository.ts's
          // file header for why this is needed here at all (the pilot
          // route originally only handled scalar columns).
          ...(body.products !== undefined && {
            products: {
              deleteMany: {},
              create: (body.products as ProductItemInput[]).map((p) => ({
                productId: p.productId || null,
                productName: p.productName,
                quantity: p.quantity,
                unitPrice: p.unitPrice,
                totalPrice: p.totalPrice,
              })),
            },
          }),
          ...(body.activities !== undefined && {
            activities: {
              deleteMany: {},
              create: (body.activities as ActivityInput[]).map((a) => ({
                type: a.type,
                description: a.description,
                createdBy: a.createdBy ?? user!.id,
                createdAt: a.createdAt ? new Date(a.createdAt) : new Date(),
                contactId: a.contactId ?? null,
              })),
            },
          }),
        },
        include: { products: true, activities: true },
      });
      });
      res.status(200).json({ success: true, data: opportunity });
      return;
    }

    if (req.method === 'POST') {
      // Log an activity against this opportunity.
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (!body.type || !body.description) {
        res.status(400).json({ success: false, error: 'type dan description wajib diisi' });
        return;
      }
      const target = await prisma.opportunity.findUnique({where:{id},select:{ownerId:true}});
      if (!target) return res.status(404).json({success:false,error:'Peluang tidak ditemukan.'});
      requireOwnerOrRole(user,target.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
      const activity = await prisma.opportunityActivity.create({
        data: {
          opportunityId: id,
          type: body.type as string,
          description: body.description as string,
          createdBy: user.id,
          contactId: (body.contactId as string) ?? null,
        },
      });
      res.status(201).json({ success: true, data: activity });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.opportunity.delete({ where: { id, ...ownedSales(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if(err instanceof QuoteConflict) return res.status(409).json({success:false,error:err.message});
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/opportunities] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/products, /api/products/:id
//
// The pilot module for Fase 1 item 2 ("Migrasikan data dari localStorage
// ke database terpusat, mulai dari modul yang sudah punya pola api.ts
// (Lead, Opportunity, Product)"). Product was picked first here because
// src/types/product.ts is already the unified model (item 5) and
// prisma/schema.prisma's Product table is a direct port of the
// already-reviewed db/migrations/0001_unified_product_model.sql — the
// least amount of new modeling risk to wire up first.
//
// Response shape matches src/services/api.ts's existing
// { success, data?, error? } convention so the frontend repository layer
// (src/services/productsRepository.ts) can eventually point at this
// endpoint instead of localStorage without changing its own call sites.
// ---------------------------------------------------------------------

async function handleProducts(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/products
      if (req.method === 'GET') {
        // Any authenticated role can read the catalog.
        requireAuth(user);
        const products = await prisma.product.findMany({
          include: { physicalAttrs: true, softwareAttrs: true },
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: products });
        return;
      }

      if (req.method === 'POST') {
        // Creating/editing the catalog is a master-data action, not a
        // day-to-day sales action — restrict it accordingly.
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
        const body = (req.body ?? {}) as Record<string, unknown>;
        const physicalAttrs = body.physicalAttrs as Record<string, unknown> | undefined;

        // Bab 32/33 (24 Sep 2026, deep review + smoke test grup Produk &
        // Wilayah): sebelumnya tidak ada validasi runtime sama sekali di
        // sini -- request langsung (Postman dsb) yang melewati validate()
        // client-side (productsRepository.ts) bisa menyimpan harga/stock
        // negatif, dan field wajib yang hilang (mis. sku) baru ketahuan
        // lewat error Prisma generik yang jatuh ke catch -> 500, bukan 400
        // yang jelas.
        if (!body.sku || !body.name || !body.category || typeof body.price !== 'number') {
          res.status(400).json({ success: false, error: 'SKU, nama, kategori, dan harga (angka) wajib diisi' });
          return;
        }
        if ((body.price as number) < 0) {
          res.status(400).json({ success: false, error: 'Harga harus angka >= 0' });
          return;
        }
        if (body.stock !== undefined && (typeof body.stock !== 'number' || body.stock < 0)) {
          res.status(400).json({ success: false, error: 'Stock harus angka >= 0' });
          return;
        }
        if (body.sold !== undefined && (typeof body.sold !== 'number' || body.sold < 0)) {
          res.status(400).json({ success: false, error: 'Sold harus angka >= 0' });
          return;
        }

        const attrs = parseProductAttributes(body, 'create');
        if ('error' in attrs) return res.status(400).json({ success: false, error: attrs.error });
        const product = await prisma.product.create({
          data: {
            productType: attrs.productType,
            ...(attrs.software && { softwareAttrs: { create: attrs.software } }),
            sku: body.sku as string,
            name: body.name as string,
            category: body.category as string,
            price: body.price as number,
            currency: (body.currency as string) ?? 'IDR',
            description: (body.description as string | undefined) ?? null,
            status: (body.status as 'ACTIVE' | 'DISCONTINUED') ?? 'ACTIVE',
            stock: (body.stock as number) ?? 0,
            sold: (body.sold as number) ?? 0,
            features: (body.features as string[]) ?? [],
            ...(physicalAttrs
              ? {
                  physicalAttrs: {
                    create: {
                      unitOfMeasure: physicalAttrs.unitOfMeasure as string,
                      color: physicalAttrs.color as string | undefined,
                      specification: physicalAttrs.specification as string | undefined,
                      weightKg: physicalAttrs.weightKg as number | undefined,
                    },
                  },
                }
              : {}),
          },
          include: { physicalAttrs: true, softwareAttrs: true },
        });
        res.status(201).json({ success: true, data: product });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/products/:id
    if (req.method === 'GET') {
      requireAuth(user);
      const product = await prisma.product.findUnique({
        where: { id },
        include: { physicalAttrs: true, softwareAttrs: true },
      });
      if (!product) {
        res.status(404).json({ success: false, error: 'Product not found' });
        return;
      }
      res.status(200).json({ success: true, data: product });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const physicalAttrs = body.physicalAttrs as Record<string, unknown> | undefined;

      // Bab 32/33: same bounds guard as POST, applied only to fields
      // actually present in this partial update.
      if (body.price !== undefined && (typeof body.price !== 'number' || body.price < 0)) {
        res.status(400).json({ success: false, error: 'Harga harus angka >= 0' });
        return;
      }
      if (body.stock !== undefined && (typeof body.stock !== 'number' || body.stock < 0)) {
        res.status(400).json({ success: false, error: 'Stock harus angka >= 0' });
        return;
      }
      if (body.sold !== undefined && (typeof body.sold !== 'number' || body.sold < 0)) {
        res.status(400).json({ success: false, error: 'Sold harus angka >= 0' });
        return;
      }

      const current = await prisma.product.findUnique({ where: { id }, select: { productType: true } });
      if (!current) return res.status(404).json({ success: false, error: 'Produk tidak ditemukan' });
      const attrs = parseProductAttributes(body, current.productType);
      if ('error' in attrs) return res.status(400).json({ success: false, error: attrs.error });
      const product = await prisma.product.update({
        where: { id },
        data: {
          ...(attrs.software && { softwareAttrs: { upsert: { create: attrs.software, update: attrs.software } } }),
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.category !== undefined && { category: body.category as string }),
          ...(body.price !== undefined && { price: body.price as number }),
          ...(body.currency !== undefined && { currency: body.currency as string }),
          ...(body.description !== undefined && { description: body.description as string }),
          ...(body.status !== undefined && { status: body.status as 'ACTIVE' | 'DISCONTINUED' }),
          ...(body.stock !== undefined && { stock: body.stock as number }),
          ...(body.sold !== undefined && { sold: body.sold as number }),
          ...(body.features !== undefined && { features: body.features as string[] }),
          // upsert rather than update: a product created before this
          // field existed may not have a physicalAttrs row yet.
          ...(physicalAttrs !== undefined && {
            physicalAttrs: {
              upsert: {
                create: {
                  unitOfMeasure: physicalAttrs.unitOfMeasure as string,
                  color: physicalAttrs.color as string | undefined,
                  specification: physicalAttrs.specification as string | undefined,
                  weightKg: physicalAttrs.weightKg as number | undefined,
                },
                update: {
                  unitOfMeasure: physicalAttrs.unitOfMeasure as string,
                  color: physicalAttrs.color as string | undefined,
                  specification: physicalAttrs.specification as string | undefined,
                  weightKg: physicalAttrs.weightKg as number | undefined,
                },
              },
            },
          }),
        },
        include: { physicalAttrs: true, softwareAttrs: true },
      });
      res.status(200).json({ success: true, data: product });
      return;
    }

    if (req.method === 'DELETE') {
      // Deleting master data is tighter than editing it.
      requireRole(user, ['SUPER_ADMIN', 'MASTER_DATA_ADMIN']);
      await prisma.product.delete({ where: { id } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    // Prisma P2002 = unique constraint violation — here, always the sku.
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'SKU sudah dipakai produk lain' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Product not found' });
      return;
    }
    console.error('[api/products] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/stores, /api/stores/:id
//
// Same pattern as api/distributors, one level down the Bab 5 hierarchy (a
// Store optionally belongs to a Distributor).
// ---------------------------------------------------------------------

const STORE_APPROVER_ROLES: Role[] = ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN'];

async function handleStores(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/stores
      requireAuth(user);

      if (req.method === 'GET') {
        const stores = await prisma.store.findMany({
          where:outletScope(user),
          include: { distributor: {select:{id:true,name:true,code:true}}, salesRep: { select: { id: true, name: true, email: true } } },
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: stores });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.code || !body.name) {
          res.status(400).json({ success: false, error: 'code dan name wajib diisi' });
          return;
        }
        const store = await prisma.store.create({
          data: {
            code: body.code as string,
            name: body.name as string,
            distributorId: (body.distributorId as string) ?? null,
            address: (body.address as string) ?? null,
            gpsLat: (body.gpsLat as number) ?? null,
            gpsLng: (body.gpsLng as number) ?? null,
            status: 'PENDING',
            submittedById: user.id,
            submittedAt: new Date(),
          },
        });
        res.status(201).json({ success: true, data: store });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/stores/:id — same pattern as
    // handleDistributors above.
    if (req.method === 'GET') {
      requireAuth(user);
      const store = await prisma.store.findUnique({
        where: { id, ...outletScope(user) },
        include: { distributor: {select:{id:true,name:true,code:true}}, tasks: { where: ownedSales(user) }, salesRep: { select: { id: true, name: true, email: true } } },
      });
      if (!store) {
        res.status(404).json({ success: false, error: 'Store not found' });
        return;
      }
      res.status(200).json({ success: true, data: store });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, STORE_APPROVER_ROLES);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const nextStatus = body.status as 'PENDING' | 'APPROVED' | 'REJECTED' | undefined;

      if (user.role==='SALES_MANAGER' && body.salesRepId != null && !teamIds(user).includes(String(body.salesRepId))) throw new ForbiddenError();
      const current = await prisma.store.findUnique({ where: { id, ...outletScope(user) } });
      if (!current) {
        res.status(404).json({ success: false, error: 'Store not found' });
        return;
      }
      const isDeciding = nextStatus !== undefined && nextStatus !== current.status && current.status === 'PENDING';

      const store = await prisma.store.update({
        where: { id, ...outletScope(user) },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.distributorId !== undefined && { distributorId: body.distributorId as string }),
          ...(body.address !== undefined && { address: body.address as string }),
          ...(body.gpsLat !== undefined && { gpsLat: body.gpsLat as number }),
          ...(body.gpsLng !== undefined && { gpsLng: body.gpsLng as number }),
          ...(nextStatus !== undefined && { status: nextStatus }),
          ...(isDeciding && {
            decidedById: user!.id,
            decidedAt: new Date(),
          }),
          ...(body.rejectionNote !== undefined && { rejectionNote: body.rejectionNote as string }),
          // Bab 12 follow-up (insight #7) -- lihat komentar yang sama di
          // handleDistributors.
          ...(body.salesRepId !== undefined && { salesRepId: body.salesRepId as string | null }),
        },
      });
      if (isDeciding) {
        await logAudit(
          user.id,
          nextStatus === 'APPROVED' ? 'store.approve' : 'store.reject',
          'Store',
          id,
          { status: current.status },
          { status: nextStatus, rejectionNote: (body.rejectionNote as string) ?? null },
        );
      }
      res.status(200).json({ success: true, data: store });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'MASTER_DATA_ADMIN']);
      await prisma.store.delete({ where: { id, ...outletScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Kode toko sudah dipakai' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Store not found' });
      return;
    }
    console.error('[api/stores] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/tasks, /api/tasks/:id
//
// Task module, wired to a real backend for the first time (previously
// schema-only groundwork for Bab 8 gap 2's check-in feature; see the
// modeling note on the Task model in schema.prisma). Any authenticated
// role can list and create tasks, matching the same "any sales role
// creates" convention already used for api/leads and api/opportunities.
// ---------------------------------------------------------------------

async function checkStore(user:Actor,id:unknown) {
  if (id!=null && (typeof id!=='string' || !await prisma.store.findFirst({where:{id,...outletScope(user)},select:{id:true}})))
    throw new ForbiddenError('Toko di luar tim.');
}

async function resolveSalesOwner(user:Actor, selected:unknown) {
  if (selected == null || selected === user.id) return user;
  if (!['SUPER_ADMIN','SALES_MANAGER'].includes(user.role)) throw new ForbiddenError('Penugasan ke akun lain memerlukan manajer atau Super Admin.');
  if (!managesSales(user) && !teamIds(user).includes(String(selected))) throw new ForbiddenError();
  const target = typeof selected === 'string' && await prisma.user.findFirst({
    where:{id:selected,isActive:true},select:{id:true,name:true},
  });
  if (!target) throw new ForbiddenError('Pemilik harus merupakan akun aktif.');
  return target;
}

async function handleTasks(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/tasks
      requireAuth(user);

      if (req.method === 'GET') {
        const tasks = await prisma.task.findMany({
          where: ownedSales(user),
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: tasks });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.title) {
          res.status(400).json({ success: false, error: 'title wajib diisi' });
          return;
        }
        const owner = await resolveSalesOwner(user,body.ownerId);
        await checkStore(user,body.storeId);
        const task = await prisma.task.create({
          data: {
            title: body.title as string,
            description: (body.description as string) ?? null,
            status: (body.status as 'TODO' | 'IN_PROGRESS' | 'COMPLETED') ?? 'TODO',
            priority: (body.priority as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT') ?? 'MEDIUM',
            type: (body.type as 'VISIT' | 'CALL' | 'EMAIL' | 'OTHER') ?? 'OTHER',
            category: (body.category as string) ?? null,
            dueDate: body.dueDate ? new Date(body.dueDate as string) : null,
            assignedTo: owner.name,
            createdBy: user.name,
            opportunityId: (body.opportunityId as string) ?? null,
            storeId: (body.storeId as string) ?? null,
            ownerId: owner.id,
            extra: (body.extra as object) ?? undefined,
          },
        });
        res.status(201).json({ success: true, data: task });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/POST/DELETE /api/tasks/:id — POST is check-in (Bab 8 gap 2:
    // GPS + "foto toko bertanggal").
    if (req.method === 'GET') {
      requireAuth(user);
      const task = await prisma.task.findFirst({ where: { id, ...ownedSales(user) } });
      if (!task) {
        res.status(404).json({ success: false, error: 'Task not found' });
        return;
      }
      res.status(200).json({ success: true, data: task });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      // Bab 10 gap #5: ownership check -- see requireOwnerOrRole's doc
      // comment in lib/rbac.ts.
      const currentTask = await prisma.task.findUnique({ where: { id } });
      if (!currentTask) {
        res.status(404).json({ success: false, error: 'Task not found' });
        return;
      }
      requireOwnerOrRole(user, currentTask.ownerId, ['SUPER_ADMIN', 'SALES_MANAGER']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      await checkStore(user,body.storeId);
      if (currentTask.status === 'COMPLETED' && !['SUPER_ADMIN','SALES_MANAGER'].includes(user.role))
        throw new ForbiddenError('Tugas selesai hanya dapat diubah oleh manajer atau Super Admin.');
      const owner = body.ownerId && body.ownerId !== currentTask.ownerId ? await resolveSalesOwner(user,body.ownerId) : null;
      const task = await prisma.task.update({
        where: { id, ownerId:currentTask.ownerId, status:currentTask.status },
        data: {
          ...(body.title !== undefined && { title: body.title as string }),
          ...(body.description !== undefined && { description: body.description as string }),
          ...(body.status !== undefined && { status: body.status as 'TODO' | 'IN_PROGRESS' | 'COMPLETED' }),
          ...(body.priority !== undefined && { priority: body.priority as 'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT' }),
          ...(body.type !== undefined && { type: body.type as 'VISIT' | 'CALL' | 'EMAIL' | 'OTHER' }),
          ...(body.category !== undefined && { category: body.category as string }),
          ...(body.dueDate !== undefined && { dueDate: body.dueDate ? new Date(body.dueDate as string) : null }),
          ...(body.completedDate !== undefined && {
            completedDate: body.completedDate ? new Date(body.completedDate as string) : null,
          }),
          ...(owner && { assignedTo: owner.name, ownerId:owner.id }),
          ...(body.opportunityId !== undefined && { opportunityId: body.opportunityId as string }),
          ...(body.storeId !== undefined && { storeId: body.storeId as string }),
          ...(body.extra !== undefined && { extra: body.extra as object }),
        },
      });
      res.status(200).json({ success: true, data: task });
      return;
    }

    if (req.method === 'POST') {
      // FR-03 check-in: GPS (always) + foto display toko bertanggal
      // (optional — a check-in without camera/location permission still
      // saves, matching the existing localStorage behavior in
      // TaskManagement.tsx's handleCheckIn).
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const target = await prisma.task.findUnique({where:{id},select:{ownerId:true}});
      if (!target) return res.status(404).json({success:false,error:'Tugas tidak ditemukan.'});
      requireOwnerOrRole(user,target.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
      let checkInPhotoUrl: string | undefined;
      if (body.photoDataUrl) {
        try {
          checkInPhotoUrl = await uploadCheckInPhoto(body.photoDataUrl as string, id);
        } catch (err) {
          if (err instanceof InvalidPhotoError) {
            res.status(400).json({ success: false, error: err.message });
            return;
          }
          throw err;
        }
      }

      const task = await prisma.task.update({
        where: { id, ownerId:target.ownerId },
        data: {
          checkInAt: new Date(),
          checkInLat: (body.lat as number) ?? null,
          checkInLng: (body.lng as number) ?? null,
          checkInAccuracy: (body.accuracy as number) ?? null,
          locationValidated: (body.locationValidated as boolean) ?? (body.lat != null && body.lng != null),
          ...(checkInPhotoUrl && { checkInPhotoUrl }),
        },
      });
      res.status(200).json({ success: true, data: task });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.task.delete({ where: { id, ...ownedSales(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Task not found' });
      return;
    }
    console.error('[api/tasks] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

function generateDiscountRequestNumber(): string {
  const date = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const rand = Math.random().toString(36).slice(2, 6).toUpperCase();
  return `DR-${date}-${rand}`;
}

const DISCOUNT_LEVEL_LABELS = ['Sales Executive', 'Sales Manager', 'Sales Director', 'C-Level'];

function discountLevelLabel(level: number): string {
  return DISCOUNT_LEVEL_LABELS[level - 1] ?? 'C-Level';
}

function discountLevelForPercent(pct: number): number {
  if (pct <= 10) return 1;
  if (pct <= 20) return 2;
  if (pct <= 30) return 3;
  return 4;
}

// Business decision (Bab 10 #3 follow-up, confirmed with user): level 2
// decisions require Sales Manager (or Super Admin as override); levels 3
// and 4 -- "Sales Director"/"C-Level" in the UI's own policy labels,
// which don't exist as real login roles -- escalate to Super Admin only.
// Level 1 is auto-self-approved at creation (see handleDiscountApprovals'
// POST) and should never reach a PUT decision in practice; SUPER_ADMIN is
// kept as a permissive fallback there rather than blocking entirely.
function discountApproverRolesForLevel(level: number): Role[] {
  if (level >= 3) return ['SUPER_ADMIN'];
  if (level === 2) return ['SUPER_ADMIN', 'SALES_MANAGER'];
  return ['SUPER_ADMIN', 'SALES_MANAGER', 'SALES_EXECUTIVE', 'SALES_REPRESENTATIVE', 'MASTER_DATA_ADMIN'];
}

// ---------------------------------------------------------------------
// /api/discount-approvals, /api/discount-approvals/:id
//
// Bab 10 gap #3 (Rencana Insight doc): DiscountApprovalSystem.tsx already
// had a full multi-level approval UI (margin calculation, approval
// levels, counter-offer, conditional approval), but every request lived
// only in a hardcoded useState array in the component -- approve/reject
// never even updated that in-memory array, only showed a toast. This is
// its real backend home (see the schema comment on DiscountApprovalRequest
// in prisma/schema.prisma).
//
// Level 2-4 approver labels ("Sales Manager"/"Sales Director"/"C-Level")
// are a business escalation policy, not this app's login Role enum (Role
// only has SUPER_ADMIN/SALES_MANAGER/SALES_REPRESENTATIVE/
// SALES_EXECUTIVE/MASTER_DATA_ADMIN -- there is no "Sales Director" or
// "C-Level" account type here). Reconciling the two policy tiers with
// real login roles is a business decision this session doesn't make, so
// deciding a step only requires being authenticated (requireAuth), same
// as PerformanceTargets -- it is NOT role-gated to a specific login role
// yet. Flagged as a follow-up, not silently assumed solved.
// ---------------------------------------------------------------------

async function handleDiscountApprovals(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/discount-approvals
      requireAuth(user);

      if (req.method === 'GET') {
        const requests = await prisma.discountApprovalRequest.findMany({
          where: requestedScope(user),
          include: { steps: { orderBy: { level: 'asc' } } },
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: requests });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (
          !body.clientName ||
          !body.productName ||
          body.originalPrice === undefined ||
          body.discountPercent === undefined ||
          !body.reason ||
          body.originalMargin === undefined ||
          body.proposedMargin === undefined
        ) {
          res.status(400).json({
            success: false,
            error:
              'clientName, productName, originalPrice, discountPercent, reason, originalMargin, dan proposedMargin wajib diisi',
          });
          return;
        }

        const originalPrice = Number(body.originalPrice);
        const discountPercent = Number(body.discountPercent);
        // Bab 30 follow-up (24 Sep 2026, hasil deep review + smoke test grup
        // Sales Pipeline): sebelumnya tidak ada validasi rentang sama sekali
        // -- discountPercent negatif lolos sebagai "diskon" level 1 (auto
        // self-approved, padahal itu justru kenaikan harga), dan NaN/Infinity
        // (dari body.discountPercent yang bukan angka) bikin kolom Decimal di
        // Postgres menolak insert dengan 500 yang membingungkan.
        if (!Number.isFinite(originalPrice) || originalPrice < 0) {
          res.status(400).json({ success: false, error: 'originalPrice harus berupa angka >= 0' });
          return;
        }
        if (!Number.isFinite(discountPercent) || discountPercent < 0 || discountPercent > 100) {
          res.status(400).json({ success: false, error: 'discountPercent harus berupa angka antara 0 dan 100' });
          return;
        }
        const discountAmount = originalPrice * (discountPercent / 100);
        const finalPrice = originalPrice - discountAmount;
        const level = discountLevelForPercent(discountPercent);
        const selfApproved = level === 1;

        const steps = Array.from({ length: level }, (_, i) => {
          const stepLevel = i + 1;
          if (stepLevel === 1) {
            return {
              level: 1,
              approverName: user.name,
              approverRole: discountLevelLabel(1),
              action: 'APPROVED' as const,
              decidedAt: new Date(),
              comment: 'Self-approval sesuai kewenangan (diskon <= 10%)',
            };
          }
          return {
            level: stepLevel,
            approverName: '',
            approverRole: discountLevelLabel(stepLevel),
            action: 'PENDING' as const,
          };
        });

        const request = await prisma.discountApprovalRequest.create({
          data: {
            requestNumber: generateDiscountRequestNumber(),
            clientName: body.clientName as string,
            opportunityId: (body.opportunityId as string) ?? null,
            productName: body.productName as string,
            originalPrice,
            discountPercent,
            discountAmount,
            finalPrice,
            requestedById: user.id,
            requestedByName: user.name,
            reason: body.reason as string,
            status: selfApproved ? 'APPROVED' : 'PENDING',
            currentApprover: selfApproved ? '-' : discountLevelLabel(2),
            approvalLevel: selfApproved ? 1 : 2,
            urgency: (body.urgency as string) ?? 'medium',
            validUntil: body.validUntil ? new Date(body.validUntil as string) : null,
            originalMargin: Number(body.originalMargin),
            proposedMargin: Number(body.proposedMargin),
            region: (body.region as string) ?? null,
            steps: { create: steps },
          },
          include: { steps: { orderBy: { level: 'asc' } } },
        });
        res.status(201).json({ success: true, data: request });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/discount-approvals/:id -- PUT is the
    // approve/reject/counter-offer decision on whichever level is
    // currently pending.
    if (req.method === 'GET') {
      requireAuth(user);
      const request = await prisma.discountApprovalRequest.findFirst({
        where: { id, ...(requestedScope(user)) },
        include: { steps: { orderBy: { level: 'asc' } } },
      });
      if (!request) {
        res.status(404).json({ success: false, error: 'Discount request not found' });
        return;
      }
      res.status(200).json({ success: true, data: request });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;
      const action = body.action as 'approve' | 'reject' | 'counter-offer' | undefined;
      if (!action || !['approve','reject','counter-offer'].includes(action)) {
        res.status(400).json({ success: false, error: 'action wajib diisi (approve/reject/counter-offer)' });
        return;
      }

      const current = await prisma.discountApprovalRequest.findUnique({
        where: { id },
        include: { steps: true },
      });
      if (!current) {
        res.status(404).json({ success: false, error: 'Discount request not found' });
        return;
      }
      requireRole(user, discountApproverRolesForLevel(current.approvalLevel));
      if (!managesSales(user) && (user.role!=='SALES_MANAGER' || !user.members?.some(m=>m.id===current.requestedById))) throw new ForbiddenError('Hanya atasan langsung atau Super Admin dapat memutuskan diskon.');
      if (current.status !== 'PENDING') {
        res.status(400).json({
          success: false,
          error: `Pengajuan sudah berstatus ${current.status}, tidak bisa diputuskan lagi`,
        });
        return;
      }
      const pendingStep = current.steps.find((s) => s.level === current.approvalLevel && s.action === 'PENDING');
      if (!pendingStep) {
        res.status(400).json({ success: false, error: 'Tidak ada level yang sedang menunggu approval' });
        return;
      }

      const stepAction = action === 'approve' ? 'APPROVED' : action === 'reject' ? 'REJECTED' : 'COUNTER_OFFER';
      const maxLevel = Math.max(...current.steps.map((s) => s.level));
      const isLastLevel = current.approvalLevel >= maxLevel;

      const request = await prisma.discountApprovalRequest.update({
        where: { id, status: 'PENDING', approvalLevel:current.approvalLevel },
        data: {
          status:
            action === 'reject'
              ? 'REJECTED'
              : action === 'counter-offer'
              ? 'COUNTER_OFFER'
              : isLastLevel
              ? 'APPROVED'
              : 'PENDING',
          currentApprover: action === 'approve' && !isLastLevel ? discountLevelLabel(current.approvalLevel + 1) : '-',
          approvalLevel: action === 'approve' && !isLastLevel ? current.approvalLevel + 1 : current.approvalLevel,
          ...(body.conditions !== undefined && { conditions: body.conditions as string }),
          steps: {
            update: {
              where: { id: pendingStep.id },
              data: {
                action: stepAction,
                decidedAt: new Date(),
                approverName: user.name,
                comment: (body.comment as string) ?? null,
                counterOfferPercent:
                  body.counterOfferPercent !== undefined ? Number(body.counterOfferPercent) : null,
                conditionsAdded: (body.conditionsAdded as string) ?? null,
              },
            },
          },
        },
        include: { steps: { orderBy: { level: 'asc' } } },
      });
      await logAudit(
        user.id,
        `discount.${action}`,
        'DiscountApprovalRequest',
        id,
        { status: current.status, approvalLevel: current.approvalLevel },
        { status: request.status, approvalLevel: request.approvalLevel, comment: (body.comment as string) ?? null },
      );
      res.status(200).json({ success: true, data: request });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      if (await prisma.quotation.findFirst({where:{discountApprovalId:id}}))
        return res.status(409).json({success:false,error:'Persetujuan masih terikat pada penawaran.'});
      await prisma.discountApprovalRequest.delete({ where: { id, ...requestedScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if ((err as {code?:string})?.code==='P2025') return res.status(409).json({success:false,error:'Keputusan sudah berubah. Muat ulang.'});
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Nomor pengajuan sudah dipakai, coba lagi' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Discount request not found' });
      return;
    }
    console.error('[api/discount-approvals] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/territories, /api/territories/:id
//
// Bab-follow-up (business decision confirmed with user, 23 Sep 2026):
// territoriesRepository.ts used to be 100% localStorage -- this is its
// real-backend home. assignedTo/coverage are real columns; leads/
// opportunities are NEVER stored here, always computed via Prisma's
// relation _count against Lead.territoryId/Opportunity.territoryId (see
// the schema.prisma comment on model Territory for the full rationale).
// ---------------------------------------------------------------------

function serializeTerritory(t: {
  id: string;
  name: string;
  region: string;
  assignedTo: string | null;
  coverage: number;
  createdAt: Date;
  updatedAt: Date;
  _count: { leads: number; opportunities: number };
}) {
  return {
    id: t.id,
    name: t.name,
    region: t.region,
    assignedTo: t.assignedTo,
    coverage: t.coverage,
    leads: t._count.leads,
    opportunities: t._count.opportunities,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
  };
}

async function handleTerritories(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      requireAuth(user);

      if (req.method === 'GET') {
        const territories = await prisma.territory.findMany({
          where: territoryScope(user),
          orderBy: { createdAt: 'desc' },
          include: { _count: { select: { leads: true, opportunities: {where:ownedSales(user)} } } },
        });
        res.status(200).json({ success: true, data: territories.map(serializeTerritory) });
        return;
      }

      if (req.method === 'POST') {
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.name || !body.region) {
          res.status(400).json({ success: false, error: 'name dan region wajib diisi' });
          return;
        }
        // Bab 32/33 (24 Sep 2026): coverage was never bounds-checked here
        // (only the client-side validate() in territoriesRepository.ts
        // enforced 0-100, and only on create) -- a direct API call could
        // store any value, and an empty/NaN coverage from the Edit dialog
        // (see PUT below) crashed with a generic 500 instead of a clear 400.
        if (
          body.coverage !== undefined &&
          (typeof body.coverage !== 'number' || Number.isNaN(body.coverage) || body.coverage < 0 || body.coverage > 100)
        ) {
          res.status(400).json({ success: false, error: 'Coverage harus angka 0-100' });
          return;
        }
        const territory = await prisma.territory.create({
          data: {
            name: body.name as string,
            region: body.region as string,
            assignedUserId: await territoryAccount(user, body.assignedTo),
            assignedTo: (body.assignedTo as string) ?? null,
            coverage: (body.coverage as number) ?? 0,
          },
          include: { _count: { select: { leads: true, opportunities: true } } },
        });
        res.status(201).json({ success: true, data: serializeTerritory(territory) });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    if (req.method === 'GET') {
      requireAuth(user);
      const territory = await prisma.territory.findFirst({
        where: { id, ...territoryScope(user) },
        include: { _count: { select: { leads: true, opportunities: {where:ownedSales(user)} } } },
      });
      if (!territory) {
        res.status(404).json({ success: false, error: 'Wilayah tidak ditemukan' });
        return;
      }
      res.status(200).json({ success: true, data: serializeTerritory(territory) });
      return;
    }

    if (req.method === 'PUT') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
      const body = (req.body ?? {}) as Record<string, unknown>;
      if (
        body.coverage !== undefined &&
        (typeof body.coverage !== 'number' || Number.isNaN(body.coverage) || body.coverage < 0 || body.coverage > 100)
      ) {
        res.status(400).json({ success: false, error: 'Coverage harus angka 0-100' });
        return;
      }
      const territory = await prisma.territory.update({
        where: { id, ...territoryScope(user) },
        data: {
          ...(body.name !== undefined && { name: body.name as string }),
          ...(body.region !== undefined && { region: body.region as string }),
          ...(body.assignedTo !== undefined && { assignedTo: body.assignedTo as string | null }),
          ...(body.assignedTo !== undefined && { assignedUserId: await territoryAccount(user, body.assignedTo) }),
          ...(body.coverage !== undefined && { coverage: body.coverage as number }),
        },
        include: { _count: { select: { leads: true, opportunities: {where:ownedSales(user)} } } },
      });
      res.status(200).json({ success: true, data: serializeTerritory(territory) });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
      await prisma.territory.delete({ where: { id, ...territoryScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Wilayah tidak ditemukan' });
      return;
    }
    console.error('[api/territories] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/users, /api/users/:id
//
// Bab 10 gap #4 ("AdminSystem.tsx 100% mock, tidak ada endpoint
// /api/users", 23 Sep 2026). All mutations restricted to SUPER_ADMIN --
// menuConfig.ts already gates the whole Admin System menu item to 'Super
// Admin' client-side; this is the server-side half of that same boundary
// (never trust a role the client claims -- see lib/rbac.ts's header).
//
// No self-service registration exists anywhere in this app (Fase 0
// removed Quick Login, and there is no /api/auth/register) -- this is
// the ONLY way a new account gets created, so POST takes an initial
// password directly (hashed immediately via lib/auth.ts's hashPassword,
// same as the login path) rather than an invite/email flow this app has
// no infrastructure for.
//
// Deliberately no DELETE: deactivate (PUT isActive:false) is the
// supported way to disable an account without destroying its audit
// trail -- User is referenced by AuditLogEntry.actorId, Distributor/
// Store/Client submittedBy/decidedBy, Opportunity/Task ownerId, all
// ON DELETE SET NULL, so a hard delete would silently anonymize that
// history. Deactivating also revokes every currently active session for
// that user immediately, rather than waiting for tokens to expire on
// their own (getUserFromToken already checks isActive, so this is belt-
// and-suspenders, not the only thing standing between a deactivated
// account and continued access).
// ---------------------------------------------------------------------

function serializeUser(u: {
  id: string;
  managerId: string | null;
  email: string;
  name: string;
  role: Role;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}) {
  const { id, email, name, role, managerId, isActive, lastLoginAt, createdAt, updatedAt } = u;
  return { id, email, name, role, managerId, isActive, lastLoginAt, createdAt, updatedAt };
}

function validatePassword(password: unknown): string | null {
  if (typeof password !== 'string' || password.length < 8) {
    return 'Password minimal 8 karakter';
  }
  if (!/[A-Z]/.test(password)) return 'Password harus mengandung minimal 1 huruf kapital';
  if (!/[a-z]/.test(password)) return 'Password harus mengandung minimal 1 huruf kecil';
  if (!/[0-9]/.test(password)) return 'Password harus mengandung minimal 1 angka';
  return null;
}

async function handleUsers(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      if (req.method === 'GET') {
        // Bab 12 follow-up: dibutuhkan approver non-SUPER_ADMIN (Sales
        // Manager / Master Data Admin) untuk mengisi dropdown penugasan PIC
        // sales rep di Distributor/Store -- serializeUser() sudah membuang
        // passwordHash, jadi aman diperluas ke role approval ini.
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER', 'MASTER_DATA_ADMIN']);
        const users = await prisma.user.findMany({ where: user.role==='SALES_MANAGER' ? {id:{in:teamIds(user)}} : {}, orderBy: { createdAt: 'desc' } });
        res.status(200).json({ success: true, data: users.map(serializeUser) });
        return;
      }

      if (req.method === 'POST') {
        requireRole(user, ['SUPER_ADMIN']);
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.email || !body.name || !body.role || !body.password) {
          res.status(400).json({ success: false, error: 'email, name, role, dan password wajib diisi' });
          return;
        }
        if (!validRole(body.role) || typeof body.email !== 'string' || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(body.email.trim()) || typeof body.name !== 'string' || !body.name.trim() ||
            (body.isActive !== undefined && typeof body.isActive !== 'boolean'))
          return res.status(400).json({success:false,error:'Nama, status atau role tidak valid.'});
        const passwordError = validatePassword(body.password);
        if (passwordError) {
          res.status(400).json({ success: false, error: passwordError });
          return;
        }
        const passwordHash = await hashPassword(body.password as string);
        const created = await prisma.$transaction(async tx => {
          await verifyAdmin(tx,user.id,extractBearerToken(req.headers.authorization)!);
          const created = await tx.user.create({
            data: {
              email: (body.email as string).trim().toLowerCase(),
              name: (body.name as string).trim(),
              managerId: await validateManager(tx,body.role as Role,body.managerId),
              role: body.role as Role,
              passwordHash,
              isActive: (body.isActive as boolean) ?? true,
            },
          });
          await tx.auditLogEntry.create({data:{actorId:user.id,action:'user.create',entityType:'User',entityId:created.id,
            afterJson:{email:created.email,role:created.role,managerId:created.managerId}}});
          return created;
        });
        res.status(201).json({ success: true, data: serializeUser(created) });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    requireRole(user, ['SUPER_ADMIN']);

    if (req.method === 'GET') {
      const found = await prisma.user.findUnique({ where: { id } });
      if (!found) {
        res.status(404).json({ success: false, error: 'User not found' });
        return;
      }
      res.status(200).json({ success: true, data: serializeUser(found) });
      return;
    }

    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;

      // Safety guard: a Super Admin can't deactivate their own account --
      // avoids a self-inflicted lockout with no one left to undo it.
      if (id === user.id && body.isActive === false) {
        res.status(400).json({ success: false, error: 'Tidak bisa menonaktifkan akun sendiri' });
        return;
      }

      if ((body.role !== undefined && !validRole(body.role)) ||
          (body.isActive !== undefined && typeof body.isActive !== 'boolean') ||
          (body.name !== undefined && (typeof body.name !== 'string' || !body.name.trim())))
        return res.status(400).json({success:false,error:'Nama, status atau role tidak valid.'});
      const data: Parameters<typeof changeAccount>[3] = {};
      if (body.managerId !== undefined) data.managerId = body.managerId as string | null;
      if (typeof body.name === 'string') data.name = body.name.trim();
      if (validRole(body.role)) data.role = body.role;
      if (typeof body.isActive === 'boolean') data.isActive = body.isActive;
      if (body.password !== undefined) {
        const passwordError = validatePassword(body.password);
        if (passwordError) {
          res.status(400).json({ success: false, error: passwordError });
          return;
        }
        data.passwordHash = await hashPassword(body.password as string);
      }

      const updated = await changeAccount(user.id, extractBearerToken(req.headers.authorization)!, id, data);
      res.status(200).json({ success: true, data: serializeUser(updated) });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Email sudah dipakai user lain' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'User not found' });
      return;
    }
    console.error('[api/users] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/audit-logs -- GET only, read-only surface over the AuditLogEntry
// rows written by logAudit() above. Restricted to Super Admin, matching
// menuConfig.ts's client-side gate on the Admin System menu item that
// AdminSystem.tsx's "Audit & Security" tab lives under.
// ---------------------------------------------------------------------

async function handleAuditLogs(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireRole(user, ['SUPER_ADMIN']);

    if (req.method !== 'GET') {
      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    const cursor = getParam(req, 'before');
    const entries = await prisma.auditLogEntry.findMany({
      ...(cursor && {cursor:{id:cursor},skip:1}),
      orderBy: [{createdAt:'desc'}, {id:'desc'}],
      take: 100,
      include: { actor: { select: { name: true, email: true } } },
    });
    res.status(200).json({ success: true, data: entries });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/audit-logs] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/ai-chat -- Bab 14 Fase C: AI Assistant SUNGGUHAN, panggilan nyata
// ke Gemini API (bukan AI_KNOWLEDGE_BASE hardcoded seperti sebelumnya di
// AIChatAssistant.tsx). Konteks bisnis (opportunity terbuka, kunjungan
// toko terlewat, produk stok menipis) diambil langsung dari Prisma dan
// disuntikkan ke system prompt, supaya model menjawab berdasarkan data
// nyata -- bukan mengarang. GEMINI_API_KEY HANYA dibaca di sini
// (server-side), tidak pernah dikirim ke client. Pakai fetch mentah ke
// REST API (bukan SDK) supaya tidak menambah dependency baru untuk satu
// endpoint ini.
//
// 23 Sep 2026: awalnya pakai Anthropic Messages API, diganti ke Gemini
// karena akun Anthropic yang dipakai belum ada credit billing-nya (dan
// key generic sempat kena error "not scoped to a workspace" sebelum
// itu) -- Gemini API punya free tier yang lebih mudah diakses. Kode
// buildAiBusinessContext() dan system prompt tidak berubah, cuma bagian
// pemanggilan API-nya.
// ---------------------------------------------------------------------

const AI_MODEL_ID = process.env.AI_MODEL_ID || 'gemini-3.8-flash';
const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_API_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

async function buildAiBusinessContext(user: Actor): Promise<string> {
  const now = new Date();


  const [openOpps, overdueVisits, lowStockProducts] = await Promise.all([
    prisma.opportunity.findMany({
      where: { status: 'OPEN', ...ownedSales(user) },
      orderBy: { closeDate: 'asc' },
      take: 15,
      select: { name: true, clientName: true, totalValue: true, stage: true, closeDate: true, ownerName: true },
    }),
    prisma.task.findMany({
      where: {
        type: 'VISIT',
        checkInAt: null,
        dueDate: { lt: now },
        ...ownedSales(user),
      },
      orderBy: { dueDate: 'asc' },
      take: 15,
      include: { store: { select: { name: true } } },
    }),
    prisma.product.findMany({
      where: { stock: { lte: 10 } },
      orderBy: { stock: 'asc' },
      take: 10,
      select: { name: true, sku: true, stock: true, sold: true },
    }),
  ]);

  const lines: string[] = [];
  lines.push(`Tanggal hari ini: ${now.toISOString().slice(0, 10)}`);
  lines.push('');
  lines.push(`## Opportunity terbuka (${openOpps.length} ditampilkan, urut target close terdekat)`);
  if (openOpps.length === 0) lines.push('(tidak ada opportunity terbuka)');
  for (const o of openOpps) {
    lines.push(
      `- ${o.name} | Klien: ${o.clientName} | Nilai: Rp${Number(o.totalValue).toLocaleString('id-ID')} | Stage: ${o.stage} | Target close: ${o.closeDate.toISOString().slice(0, 10)} | Owner: ${o.ownerName}`
    );
  }
  lines.push('');
  lines.push(`## Kunjungan toko terlewat (belum check-in, sudah lewat jadwal) (${overdueVisits.length} ditampilkan)`);
  if (overdueVisits.length === 0) lines.push('(tidak ada kunjungan yang terlewat)');
  for (const t of overdueVisits) {
    lines.push(`- ${t.title} | Toko: ${t.store?.name ?? '-'} | Jadwal: ${t.dueDate ? t.dueDate.toISOString().slice(0, 10) : '-'}`);
  }
  lines.push('');
  lines.push(`## Produk stok menipis (<=10 unit) (${lowStockProducts.length} ditampilkan)`);
  if (lowStockProducts.length === 0) lines.push('(tidak ada produk dengan stok menipis)');
  for (const p of lowStockProducts) {
    lines.push(`- ${p.name} (${p.sku}) | Stok: ${p.stock} | Terjual: ${p.sold}`);
  }

  return lines.join('\n');
}

async function handleAiChat(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);

    if (req.method !== 'POST') {
      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    if (!GEMINI_API_KEY) {
      res.status(503).json({
        success: false,
        error: 'AI Assistant belum aktif: GEMINI_API_KEY belum di-set di environment variables.',
      });
      return;
    }

    const body = (req.body ?? {}) as {
      message?: string;
      history?: Array<{ role: 'user' | 'assistant'; content: string }>;
    };
    const message = (body.message ?? '').trim();
    if (!message) {
      res.status(400).json({ success: false, error: 'message wajib diisi' });
      return;
    }
    // Batasi 10 giliran terakhir supaya prompt tidak membengkak tanpa batas.
    const history = Array.isArray(body.history) ? body.history.slice(-10) : [];

    const context = await buildAiBusinessContext(user);
    const systemPrompt = [
      'Kamu adalah AI Sales Assistant untuk Sales Monitoring & CRM. Sesuaikan jawaban dengan produk dan layanan yang tercatat di CRM.',
      'Jawab dalam Bahasa Indonesia, singkat dan actionable, HANYA berdasarkan data bisnis nyata di bawah ini -- jangan mengarang angka, nama, atau tanggal yang tidak ada di data ini.',
      'Kalau data yang tersedia tidak cukup untuk menjawab pertanyaan, katakan terus terang bahwa datanya belum ada, jangan menebak.',
      '',
      `User yang bertanya: ${user.name} (${user.role}).`,
      '',
      'Data bisnis terkini:',
      context,
    ].join('\n');

    // Gemini pakai role "model" untuk giliran AI (bukan "assistant" seperti
    // Anthropic), dan tiap giliran percakapan dibungkus { parts: [{ text }] }
    // bukan { content: string } polos.
    const geminiContents = [
      ...history.map((turn) => ({
        role: turn.role === 'assistant' ? 'model' : 'user',
        parts: [{ text: turn.content }],
      })),
      { role: 'user', parts: [{ text: message }] },
    ];

    const geminiRes = await fetch(
      `${GEMINI_API_URL}/${encodeURIComponent(AI_MODEL_ID)}:generateContent?key=${GEMINI_API_KEY}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: geminiContents,
          systemInstruction: { parts: [{ text: systemPrompt }] },
          generationConfig: { maxOutputTokens: 1024 },
        }),
      }
    );

    if (!geminiRes.ok) {
      const errText = await geminiRes.text();
      console.error('[api/ai-chat] Gemini API error:', geminiRes.status, errText);
      res.status(502).json({ success: false, error: 'AI Assistant sedang bermasalah, coba lagi sebentar lagi.' });
      return;
    }

    const data = (await geminiRes.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const reply = data.candidates?.[0]?.content?.parts?.find((p) => typeof p.text === 'string')?.text ?? '';

    res.status(200).json({ success: true, data: { reply } });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/ai-chat] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// Top-level dispatch
// ---------------------------------------------------------------------

// ---------------------------------------------------------------------
// /api/contracts, /api/contracts/:id
//
// Bab 30 lanjutan (24 Sep 2026, hasil deep review + smoke test grup menu
// Sales Pipeline) -- lihat catatan desain lengkap di prisma/schema.prisma
// dekat model Contract. Menggantikan contractsApi (src/services/api.ts,
// cuma baca localStorage, tidak punya method create/update/delete sama
// sekali) dan ContractFormModal yang selama ini submit ke URL
// mock-project-id.supabase.co yang jelas-jelas tidak pernah dijawab.
function salesNumber(value: unknown): number {
  if (typeof value === 'number') return value;
  return typeof value === 'string' && value.trim() ? Number(value) : NaN;
}

function validContractPeriod(start: unknown, end: unknown) {
  const timestamp = (value: unknown) => value instanceof Date ? value.getTime()
    : typeof value === 'string' ? Date.parse(value) : NaN;
  return timestamp(start) <= timestamp(end);
}

async function checkContractLink(tx:import('@prisma/client').Prisma.TransactionClient,
    user:Actor, id:string|null, value:number, clientId?:string|null) {
  if(!id) return;
  await tx.$queryRaw`SELECT id FROM opportunities WHERE id = ${id} FOR UPDATE`;
  const opp=await tx.opportunity.findUnique({where:{id},include:{
    quotations:{where:{status:{in:['APPROVED','SENT','DRAFT']}},select:{status:true,totalAmount:true,clientId:true}}
  }});
  if(opp) requireOwnerOrRole(user,opp.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
  if(!opp || Number(opp.totalValue)!==value)
    throw new QuoteConflict('Nilai kontrak harus sama dengan nilai peluang.');
  const approved=opp.quotations.find(q=>q.status==='APPROVED');
  if(opp.quotations.length && (!approved || Number(approved.totalAmount)!==value))
    throw new QuoteConflict('Gunakan nilai penawaran yang sudah disetujui.');
  if(clientId && [opp.clientId,approved?.clientId].some(c=>c && c!==clientId))
    throw new QuoteConflict('Klien kontrak berbeda dari klien peluang atau penawaran.');
}

function contractScope(user: Actor): Prisma.ContractWhereInput {
  if (managesSales(user)) return {};
  return { OR: [
    { opportunity: { ownerId: {in:teamIds(user)} } },
    { opportunityId: null, createdById: {in:teamIds(user)} },
  ] };
}

async function handleContracts(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/contracts
      requireAuth(user);

      if (req.method === 'GET') {
        const contracts = await prisma.contract.findMany({
          where: contractScope(user), orderBy: { createdAt: 'desc' } });
        res.status(200).json({ success: true, data: contracts });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.contractNumber || !body.clientName || !body.company || !body.startDate || !body.endDate) {
          res.status(400).json({
            success: false,
            error: 'contractNumber, clientName, company, startDate, dan endDate wajib diisi',
          });
          return;
        }
        if (!validContractPeriod(body.startDate, body.endDate)) {
          return res.status(400).json({ success: false, error: 'Tanggal kontrak tidak valid atau terbalik.' });
        }
        const value = salesNumber(body.value);
        if (!Number.isFinite(value) || value < 0) {
          res.status(400).json({ success: false, error: 'value harus berupa angka >= 0' });
          return;
        }
        await checkClient(user, body.clientId);
        const contract = await prisma.$transaction(async tx=>{
          await checkContractLink(tx,user,body.opportunityId as string|null,value,body.clientId as string|null);
          return tx.contract.create({
          data: {
            createdById: user.id,
            contractNumber: body.contractNumber as string,
            clientId: (body.clientId as string) ?? null,
            clientName: body.clientName as string,
            company: body.company as string,
            opportunityId: (body.opportunityId as string) ?? null,
            product: (body.product as string) ?? '',
            value,
            startDate: new Date(body.startDate as string),
            endDate: new Date(body.endDate as string),
            status: (body.status as 'DRAFT' | 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED') ?? 'DRAFT',
            signedBy: (body.signedBy as string) ?? '',
            salesPerson: (body.salesPerson as string) ?? user.name,
          },
        });
        });
        res.status(201).json({ success: true, data: contract });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/contracts/:id
    if (req.method === 'GET') {
      requireAuth(user);
      const contract = await prisma.contract.findFirst({ where: { id, ...contractScope(user) } });
      if (!contract) {
        res.status(404).json({ success: false, error: 'Contract not found' });
        return;
      }
      res.status(200).json({ success: true, data: contract });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;
      await checkClient(user, body.clientId);
      if (body.value !== undefined && !(Number.isFinite(salesNumber(body.value)) && salesNumber(body.value) >= 0)) {
        return res.status(400).json({ success: false, error: 'Nilai kontrak harus berupa angka minimal 0.' });
      }
      if (body.startDate !== undefined || body.endDate !== undefined) {
        const current = await prisma.contract.findFirstOrThrow({ where: { id, ...contractScope(user) } });
        const start = body.startDate === undefined ? current.startDate : body.startDate;
        const end = body.endDate === undefined ? current.endDate : body.endDate;
        if (!validContractPeriod(start, end)) {
          return res.status(400).json({ success: false, error: 'Tanggal kontrak tidak valid atau terbalik.' });
        }
      }
      const contract = await prisma.$transaction(async tx=>{
        const old=await tx.contract.findFirstOrThrow({where:{id,...contractScope(user)}});
        if(old.opportunityId && body.opportunityId!==undefined && old.opportunityId!==body.opportunityId)
          throw new QuoteConflict('Tautan peluang pada kontrak tidak dapat diganti.');
        await checkContractLink(tx,user,(body.opportunityId as string|undefined)??old.opportunityId,
          Number(body.value??old.value),(body.clientId as string|undefined)??old.clientId);
        return tx.contract.update({
        where: { id,updatedAt:old.updatedAt },
        data: {
          ...(body.contractNumber !== undefined && { contractNumber: body.contractNumber as string }),
          ...(body.clientId !== undefined && { clientId: body.clientId as string | null }),
          ...(body.clientName !== undefined && { clientName: body.clientName as string }),
          ...(body.company !== undefined && { company: body.company as string }),
          ...(body.opportunityId !== undefined && { opportunityId: body.opportunityId as string | null }),
          ...(body.product !== undefined && { product: body.product as string }),
          ...(body.value !== undefined && { value: Number(body.value) }),
          ...(body.startDate !== undefined && { startDate: new Date(body.startDate as string) }),
          ...(body.endDate !== undefined && { endDate: new Date(body.endDate as string) }),
          ...(body.status !== undefined && {
            status: body.status as 'DRAFT' | 'PENDING' | 'ACTIVE' | 'EXPIRED' | 'TERMINATED',
          }),
          ...(body.signedBy !== undefined && { signedBy: body.signedBy as string }),
          ...(body.salesPerson !== undefined && { salesPerson: body.salesPerson as string }),
        },
      });
      });
      res.status(200).json({ success: true, data: contract });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.contract.delete({ where: { id, AND: contractScope(user) } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if(err instanceof QuoteConflict) return res.status(409).json({success:false,error:err.message});
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(404).json({ success: false, error: 'Contract not found' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Nomor kontrak sudah digunakan' });
      return;
    }
    console.error('[api/contracts] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/quotations, /api/quotations/:id
//
// Bab 30 lanjutan (24 Sep 2026, hasil deep review + smoke test grup menu
// Sales Pipeline) -- lihat catatan desain lengkap di prisma/schema.prisma
// dekat model Quotation/QuotationItem. Menggantikan DUA fitur frontend-
// only yang tidak sadar satu sama lain (ConfigurePriceQuote.tsx's
// useState<Quote[]> dan QuotationManagement.tsx's hardcoded QUOTATIONS
// array) dengan satu backend sungguhan.
//
// subtotal/totalAmount SENGAJA dihitung ulang di server dari items[],
// tidak dipercaya dari body -- ini yang memperbaiki bug "Additional
// Discount (%)" di ConfigurePriceQuote.tsx yang selama ini di-capture
// tapi tidak pernah benar-benar mengurangi totalAmount yang disimpan.
function validQuoteInput(items: unknown, additional: number) {
  const percent = (n: number) => n >= 0 && n <= 100 && Number(n.toFixed(2))===n;
  return percent(additional) && Array.isArray(items) && items.every(item => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    const quantity = salesNumber(item.quantity === undefined ? 1 : item.quantity);
    const price = salesNumber(item.unitPrice === undefined ? 0 : item.unitPrice);
    const discount = salesNumber(item.discountPercent === undefined ? 0 : item.discountPercent);
    return Number.isInteger(quantity) && quantity > 0 && quantity <= 2147483647 &&
      Number.isFinite(price) && price >= 0 && percent(discount);
  });
}

const quoteInputError = 'Jumlah harus bilangan bulat positif, harga minimal 0 dan diskon antara 0–100%.';

function computeQuotationTotals(
  items: Array<{ quantity: number; unitPrice: number; discountPercent: number }>,
  additionalDiscountPercent: number,
) {
  const subtotal = items.reduce((sum, item) => {
    const lineGross = item.quantity * item.unitPrice;
    const lineDiscount = (lineGross * item.discountPercent) / 100;
    return sum + (lineGross - lineDiscount);
  }, 0);
  const totalAmount = subtotal - (subtotal * additionalDiscountPercent) / 100;
  return { subtotal, totalAmount };
}

async function checkQuoteOwner(user:import('../lib/auth.js').AuthedUser, opportunityId:unknown) {
  if (!opportunityId) return;
  const opportunity=await prisma.opportunity.findUnique({
    where:{id:String(opportunityId)},select:{ownerId:true,status:true}
  });
  if(!opportunity || opportunity.status!=='OPEN') throw new QuoteConflict('Pilih peluang yang masih terbuka.');
  requireOwnerOrRole(user,opportunity.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
}

async function handleQuotations(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));

    if (!id) {
      // GET/POST /api/quotations
      requireAuth(user);

      if (req.method === 'GET') {
        const quotations = await prisma.quotation.findMany({
          where: createdScope(user),
          include: quoteDetails,
          orderBy: { createdAt: 'desc' },
        });
        res.status(200).json({ success: true, data: quotations.map(quoteView) });
        return;
      }

      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.clientName) {
          res.status(400).json({ success: false, error: 'clientName wajib diisi' });
          return;
        }
        const additionalDiscountPercent = salesNumber(body.additionalDiscountPercent === undefined ? 0 : body.additionalDiscountPercent);
        if (!validQuoteInput(body.items === undefined ? [] : body.items, additionalDiscountPercent)) {
          return res.status(400).json({ success: false, error: quoteInputError });
        }
        const rawItems = Array.isArray(body.items) ? (body.items as Record<string, unknown>[]) : [];
        const items = rawItems.map((it) => ({
          productId: (it.productId as string) ?? null,
          productName: (it.productName as string) ?? '',
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          discountPercent: Number(it.discountPercent) || 0,
        }));
        const { subtotal, totalAmount } = computeQuotationTotals(items, additionalDiscountPercent);

        if (body.status && body.status !== 'DRAFT')
          throw new QuoteConflict('Simpan penawaran sebagai draft terlebih dahulu.');
        await checkClient(user, body.clientId);
        await checkQuoteOwner(user,body.opportunityId);
        const quotation = await prisma.quotation.create({
          data: {
            quoteNumber: (body.quoteNumber as string) || `QTN-${Date.now()}`,
            clientId: (body.clientId as string) ?? null,
            clientName: body.clientName as string,
            clientCompany: (body.clientCompany as string) ?? null,
            clientEmail: (body.clientEmail as string) ?? null,
            opportunityId: (body.opportunityId as string) ?? null,
            subtotal,
            additionalDiscountPercent,
            totalAmount,
            status: (body.status as 'DRAFT' | 'SENT' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED') ?? 'DRAFT',
            validUntil: body.validUntil ? new Date(body.validUntil as string) : null,
            notes: (body.notes as string) ?? null,
            createdById: user.id,
            items: {
              create: items.map((it) => ({
                productId: it.productId,
                productName: it.productName,
                quantity: it.quantity,
                unitPrice: it.unitPrice,
                discountPercent: it.discountPercent,
                lineTotal: it.quantity * it.unitPrice - (it.quantity * it.unitPrice * it.discountPercent) / 100,
              })),
            },
          },
          include: quoteDetails,
        });
        res.status(201).json({ success: true, data: quoteView(quotation) });
        return;
      }

      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // GET/PUT/DELETE /api/quotations/:id
    if (req.method === 'GET') {
      requireAuth(user);
      const quotation = await prisma.quotation.findFirst({ where: { id, ...(createdScope(user)) }, include: quoteDetails });
      if (!quotation) {
        res.status(404).json({ success: false, error: 'Quotation not found' });
        return;
      }
      res.status(200).json({ success: true, data: quoteView(quotation) });
      return;
    }

    if (req.method === 'PUT') {
      requireAuth(user);
      const body = (req.body ?? {}) as Record<string, unknown>;

      const target = await prisma.quotation.findUnique({where:{id},include:quoteDetails});
      if (!target) return res.status(404).json({success:false,error:'Penawaran tidak ditemukan.'});
      requireOwnerOrRole(user,target.createdById,['SUPER_ADMIN','SALES_MANAGER']);
      if (body.opportunityId!==undefined && body.opportunityId!==target.opportunityId)
        await checkQuoteOwner(user,body.opportunityId);
      const view=quoteView(target);
      const version={id, updatedAt:target.updatedAt, AND:{discountApprovalId:target.discountApprovalId}};
      if (body.action === 'requestDiscount') {
        if (target.status!=='DRAFT' || !view.discountBlocked ||
            (target.discountApproval?.status==='PENDING' && !view.approvalExpired))
          throw new QuoteConflict('Penawaran tidak memerlukan pengajuan baru.');
        if(body.version!==target.updatedAt.toISOString()) throw new QuoteConflict('Penawaran berubah. Muat ulang.');
        const opportunityId=target.opportunityId || String(body.opportunityId || '');
        const opp=await prisma.opportunity.findUnique({where:{id:opportunityId}});
        if(!opp || opp.status!=='OPEN') throw new QuoteConflict('Pilih peluang yang masih terbuka.');
        requireOwnerOrRole(user,opp.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
        if(![target.clientName,target.clientCompany].some(n=>n?.trim().toLowerCase()===opp.clientName.trim().toLowerCase()))
          throw new QuoteConflict('Nama perusahaan harus sesuai dengan klien peluang.');
        const gross=target.items.reduce((sum,i)=>sum+i.quantity*Number(i.unitPrice),0);
        const final=Number(target.totalAmount), cost=salesNumber(body.hpp);
        const reason=String(body.reason||'').trim();
        const originalMargin=100*(1-cost/gross), proposedMargin=100*(1-cost/final);
        if(!reason || !(cost>0 && gross>0 && final>0 && proposedMargin>=-999.99))
          throw new QuoteConflict('Periksa alasan, HPP total dan nilai akhir positif.');
        if(target.validUntil && target.validUntil.toISOString().slice(0,10)<new Date(Date.now()+25200000).toISOString().slice(0,10))
          throw new QuoteConflict('Perbarui masa berlaku penawaran.');
        const level=discountLevelForPercent(view.peakDiscount);
        const result=await prisma.$transaction(async tx=>{
          const request=await tx.discountApprovalRequest.create({data:{
            requestNumber:generateDiscountRequestNumber(),clientName:target.clientCompany||target.clientName,
            opportunityId, productName:target.quoteNumber+' · '+target.items.map(i=>i.quantity+' × '+i.productName).join(', '),
            originalPrice:gross,discountPercent:100*(gross-final)/gross,discountAmount:gross-final,
            finalPrice:final,originalMargin,proposedMargin,requestedById:user.id,requestedByName:user.name,
            reason:'Diskon tertinggi per produk '+view.peakDiscount+'% · '+reason,
            approvalLevel:2,currentApprover:discountLevelLabel(2),validUntil:target.validUntil,
            steps:{create:Array.from({length:level},(_,i)=>({
              level:i+1,approverRole:discountLevelLabel(i+1),approverName:i===0?user.name:'',
              action:i===0?'APPROVED' as const:'PENDING' as const,decidedAt:i===0?new Date():null
            }))}
          }});
          return tx.quotation.update({where:version,data:{opportunityId,discountApprovalId:request.id},include:quoteDetails});
        });
        return res.status(200).json({success:true,data:quoteView(result)});
      }
      await checkClient(user, body.clientId);
      const edit=['items','additionalDiscountPercent','quoteNumber','clientId','clientName','clientCompany','clientEmail','opportunityId','validUntil','notes'].some(k=>body[k]!==undefined);
      if(edit && (target.status!=='DRAFT' || (body.status && body.status!=='DRAFT') ||
          (target.discountApproval?.status==='PENDING' && !view.approvalExpired)))
        throw new QuoteConflict('Hanya draft tanpa pengajuan berjalan yang dapat diubah.');
      if(body.status!==undefined){
        const allowed:Record<string,string[]>={DRAFT:['DRAFT','SENT','CANCELLED','EXPIRED'],SENT:['APPROVED','REJECTED','CANCELLED','EXPIRED']};
        if(!allowed[target.status]?.includes(String(body.status))) throw new QuoteConflict('Urutan status penawaran tidak sesuai.');
        if((body.status==='SENT'||body.status==='APPROVED') && view.discountBlocked)
          throw new QuoteConflict('Persetujuan diskon penawaran ini belum lengkap atau sudah kedaluwarsa.');
      }
      // Editing items/discount recomputes subtotal+totalAmount server-side
      // (same reasoning as POST); a pure status change (Send/Cancel/
      // Approve/Reject from QuotationManagement.tsx) sends neither and
      // just updates status, leaving totals untouched.
      if (body.items !== undefined && !Array.isArray(body.items)) {
        return res.status(400).json({ success: false, error: 'Rincian produk tidak valid.' });
      }
      let replacement: import('@prisma/client').Prisma.QuotationItemUncheckedCreateWithoutQuotationInput[] | undefined;
      let totals: { subtotal: number; totalAmount: number; additionalDiscountPercent: number } | undefined;
      if (body.items !== undefined || body.additionalDiscountPercent !== undefined) {
        const current = await prisma.quotation.findUnique({ where: { id }, include: quoteDetails });
        if (!current) {
          res.status(404).json({ success: false, error: 'Quotation not found' });
          return;
        }
        const rawItems = Array.isArray(body.items)
          ? (body.items as Record<string, unknown>[])
          : current.items.map((it: { productId: string | null; productName: string; quantity: number; unitPrice: unknown; discountPercent: unknown }) => ({
              productId: it.productId,
              productName: it.productName,
              quantity: it.quantity,
              unitPrice: Number(it.unitPrice),
              discountPercent: Number(it.discountPercent),
            }));
        const additionalDiscountPercent =
          body.additionalDiscountPercent !== undefined
            ? salesNumber(body.additionalDiscountPercent)
            : Number(current.additionalDiscountPercent);
        if (!validQuoteInput(rawItems, additionalDiscountPercent)) {
          return res.status(400).json({ success: false, error: quoteInputError });
        }
        const items = rawItems.map((it: Record<string, unknown>) => ({
          productId: (it.productId as string) ?? null,
          productName: (it.productName as string) ?? '',
          quantity: Number(it.quantity) || 1,
          unitPrice: Number(it.unitPrice) || 0,
          discountPercent: Number(it.discountPercent) || 0,
        }));
        const computed = computeQuotationTotals(items, additionalDiscountPercent);
        totals = { ...computed, additionalDiscountPercent };

        if (body.items !== undefined) {
          const estimate = 'Estimasi Awal (detail menyusul)';
          if (current.items.some(i => i.productId || i.productName !== estimate) &&
              (!items.length || items.every(i => !i.productId && i.productName === estimate))) {
            return res.status(409).json({ success: false, error: 'Rincian produk tidak boleh diganti estimasi. Muat ulang halaman.' });
          }
          replacement = items.map(it => ({
            ...it, lineTotal: it.quantity * it.unitPrice * (1 - it.discountPercent / 100),
          }));
        }
      }

      const quotation = await prisma.$transaction(async tx=>{
        if(body.status==='APPROVED' && target.opportunityId){
          const oid=target.opportunityId;
          await tx.$queryRaw`SELECT id FROM opportunities WHERE id = ${oid} FOR UPDATE`;
          const opp=await tx.opportunity.findUniqueOrThrow({where:{id:oid}});
          requireOwnerOrRole(user,opp.ownerId,['SUPER_ADMIN','SALES_MANAGER']);
          if((opp.clientId && target.clientId && opp.clientId!==target.clientId) ||
            ![target.clientName,target.clientCompany].some(n=>n?.trim().toLowerCase()===opp.clientName.trim().toLowerCase()))
            throw new QuoteConflict('Klien tidak sesuai dengan peluang.');
          if(opp.status!=='OPEN' || await tx.quotation.count({where:{opportunityId:oid,status:'APPROVED'}}))
            throw new QuoteConflict('Peluang sudah ditutup atau memiliki penawaran disetujui.');
          if(await tx.contract.count({where:{opportunityId:oid,value:{not:target.totalAmount},status:{not:'TERMINATED'}}}))
            throw new QuoteConflict('Nilai kontrak berbeda dari penawaran.');
          await tx.opportunity.update({where:{id:oid},data:{totalValue:target.totalAmount,
            products:{deleteMany:{},create:netProducts(target)}}});
        }
        return tx.quotation.update({
        where: version,
        data: {
          ...(edit && {discountApprovalId:null}),
          ...(replacement && { items: { deleteMany: {}, create: replacement } }),
          ...(body.quoteNumber !== undefined && { quoteNumber: body.quoteNumber as string }),
          ...(body.clientId !== undefined && { clientId: body.clientId as string | null }),
          ...(body.clientName !== undefined && { clientName: body.clientName as string }),
          ...(body.clientCompany !== undefined && { clientCompany: body.clientCompany as string | null }),
          ...(body.clientEmail !== undefined && { clientEmail: body.clientEmail as string | null }),
          ...(body.opportunityId !== undefined && { opportunityId: body.opportunityId as string | null }),
          ...(body.status !== undefined && {
            status: body.status as 'DRAFT' | 'SENT' | 'APPROVED' | 'REJECTED' | 'EXPIRED' | 'CANCELLED',
          }),
          ...(body.validUntil !== undefined && {
            validUntil: body.validUntil ? new Date(body.validUntil as string) : null,
          }),
          ...(body.notes !== undefined && { notes: body.notes as string | null }),
          ...(totals !== undefined && {
            subtotal: totals.subtotal,
            additionalDiscountPercent: totals.additionalDiscountPercent,
            totalAmount: totals.totalAmount,
          }),
        },
        include: quoteDetails,
        });
      });
      res.status(200).json({ success: true, data: quoteView(quotation) });
      return;
    }

    if (req.method === 'DELETE') {
      requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
      await prisma.quotation.delete({ where: { id, ...createdScope(user), AND:{discountApprovalId:null}, status:'DRAFT' } });
      res.status(200).json({ success: true });
      return;
    }

    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if(err instanceof QuoteConflict) return res.status(409).json({success:false,error:err.message});
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2025') {
      res.status(409).json({ success: false, error: 'Penawaran berubah atau terkunci. Muat ulang.' });
      return;
    }
    if (typeof err === 'object' && err !== null && (err as { code?: string }).code === 'P2002') {
      res.status(409).json({ success: false, error: 'Nomor quotation sudah digunakan' });
      return;
    }
    console.error('[api/quotations] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/demos — CRUD untuk jadwal demo (data nyata di DB, bukan localStorage)
// ---------------------------------------------------------------------
const articleSummary = {
  id: true,
  title: true,
  category: true,
  type: true,
  views: true,
  updatedAt: true,
} as const;

async function handleKnowledge(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  const fail = (status: number, error: string) => res.status(status).json({ success: false, error });
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    const repo = prisma.knowledgeArticle;
    if (!id && req.method === 'GET') {
      const data = await repo.findMany({
        select: articleSummary,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      });
      return res.status(200).json({ success: true, data });
    }
    if (id && req.method === 'GET') {
      const row = await repo.findUnique({ where: { id } });
      if (!row) return fail(404, 'Konten tidak ditemukan');
      const { file, createdBy, ...data } = row;
      return res
        .status(200)
        .json({ success: true, data: { ...data, file: file ? Buffer.from(file).toString('base64') : null } });
    }
    if (id && req.method === 'PATCH') {
      const [row] = await prisma.$queryRaw<
        { views: number }[]
      >`UPDATE knowledge_articles SET views=views+1 WHERE id=${id} RETURNING views`;
      if (!row) return fail(404, 'Konten tidak ditemukan');
      return res.status(200).json({ success: true, data: row });
    }
    requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
    if (id && req.method === 'DELETE') {
      await repo.delete({ where: { id }, select: { id: true } });
      await logAudit(user.id, 'knowledge.delete', 'KnowledgeArticle', id);
      return res.status(200).json({ success: true });
    }
    if (req.method !== (id ? 'PUT' : 'POST')) return fail(405, 'Metode tidak tersedia');
    const body = (req.body ?? {}) as Record<string, unknown>;
    const { type, file } = body;
    const text = (k: string) => (typeof body[k] === 'string' ? body[k].trim() : '');
    const title = text('title'),
      category = text('category'),
      content = text('content'),
      url = text('url') || null;
    if (
      !title ||
      title.length > 160 ||
      !category ||
      category.length > 80 ||
      content.length > 30000 ||
      (type !== 'document' && type !== 'faq' && type !== 'video') ||
      (!content && !url && !file) ||
      (type === 'faq' && !content)
    )
      return fail(400, 'Periksa judul, kategori, jenis dan isi konten.');
    if (url && (url.length > 2048 || !URL.canParse(url) || new URL(url).protocol !== 'https:'))
      return fail(400, 'Tautan harus HTTPS.');
    let bytes = null;
    if (file != null) {
      if (typeof file !== 'string' || file.length > 6990508 || type === 'faq')
        return fail(400, 'Lampiran tidak valid.');
      const decoded = Buffer.from(file, 'base64');
      if (
        decoded.length > 5242880 ||
        decoded.toString('base64') !== file ||
        (type === 'document'
          ? decoded.subarray(0, 5).toString() !== '%PDF-'
          : decoded.subarray(4, 8).toString() !== 'ftyp')
      )
        return fail(400, 'Gunakan PDF atau MP4 sesuai jenis konten, maksimal 5 MB.');
      bytes = new Uint8Array(decoded);
    }
    const fields = { title, category, type, content, url, file: bytes };
    const data = id
      ? await repo.update({ where: { id }, data: fields, select: articleSummary })
      : await repo.create({ data: { ...fields, createdBy: user.id }, select: articleSummary });
    await logAudit(user.id, id ? 'knowledge.update' : 'knowledge.create', 'KnowledgeArticle', data.id);
    return res.status(id ? 200 : 201).json({ success: true, data });
  } catch (e) {
    if (e instanceof UnauthorizedError || e instanceof ForbiddenError) return fail(e.status, e.message);
    if ((e as { code?: string }).code === 'P2025') return fail(404, 'Konten tidak ditemukan');
    return fail(500, 'Gagal memproses konten.');
  }
}

async function handleDemos(id: string | undefined, req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);

    if (!id) {
      if (req.method === 'GET') {
        const demos = await prisma.demo.findMany({ where:createdScope(user), orderBy: { date: 'asc' } });
        res.status(200).json({ success: true, data: demos });
        return;
      }
      if (req.method === 'POST') {
        const body = (req.body ?? {}) as Record<string, unknown>;
        if (!body.title || !body.date) {
          res.status(400).json({ success: false, error: 'title dan date wajib diisi' });
          return;
        }
        const demo = await prisma.demo.create({
          data: {
            createdById:user.id,
            title: body.title as string,
            leadName: (body.leadName as string) ?? '',
            company: (body.company as string) ?? '',
            clientName: (body.clientName as string) ?? null,
            date: new Date(body.date as string),
            time: (body.time as string) ?? '',
            duration: Number(body.duration) || 60,
            presenter: (body.presenter as string) ?? '',
            product: (body.product as string) ?? '',
            status: (body.status as string) ?? 'scheduled',
            meetingLink: (body.meetingLink as string) ?? '',
            notes: (body.notes as string) ?? '',
            attendees: (body.attendees as object) ?? undefined,
            resources: (body.resources as object) ?? undefined,
            bufferTime: (body.bufferTime as object) ?? undefined,
            rating: body.rating != null ? Number(body.rating) : null,
            reviewText: (body.reviewText as string) ?? null,
            reviewerName: (body.reviewerName as string) ?? null,
            reviewDate: body.reviewDate ? new Date(body.reviewDate as string) : null,
          },
        });
        res.status(201).json({ success: true, data: demo });
        return;
      }
      if (req.method === 'DELETE') {
        requireRole(user, ['SUPER_ADMIN', 'SALES_MANAGER']);
        await prisma.demo.deleteMany({where:createdScope(user)});
        res.status(200).json({ success: true });
        return;
      }
      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    // /api/demos/:id
    if (req.method === 'GET') {
      const demo = await prisma.demo.findUnique({ where: { id, ...createdScope(user) } });
      if (!demo) { res.status(404).json({ success: false, error: 'Demo not found' }); return; }
      res.status(200).json({ success: true, data: demo });
      return;
    }
    if (req.method === 'PUT') {
      const body = (req.body ?? {}) as Record<string, unknown>;
      const updateData: Record<string, unknown> = {};
      if (body.title) updateData.title = body.title as string;
      if (body.leadName != null) updateData.leadName = body.leadName as string;
      if (body.company != null) updateData.company = body.company as string;
      if (body.clientName != null) updateData.clientName = body.clientName as string;
      if (body.date) updateData.date = new Date(body.date as string);
      if (body.time != null) updateData.time = body.time as string;
      if (body.duration != null) updateData.duration = Number(body.duration);
      if (body.presenter != null) updateData.presenter = body.presenter as string;
      if (body.product != null) updateData.product = body.product as string;
      if (body.status) updateData.status = body.status as string;
      if (body.meetingLink != null) updateData.meetingLink = body.meetingLink as string;
      if (body.notes != null) updateData.notes = body.notes as string;
      if (body.attendees !== undefined) updateData.attendees = body.attendees as object;
      if (body.resources !== undefined) updateData.resources = body.resources as object;
      if (body.bufferTime !== undefined) updateData.bufferTime = body.bufferTime as object;
      if (body.rating != null) updateData.rating = Number(body.rating);
      if (body.reviewText != null) updateData.reviewText = body.reviewText as string;
      if (body.reviewerName != null) updateData.reviewerName = body.reviewerName as string;
      if (body.reviewDate != null) updateData.reviewDate = new Date(body.reviewDate as string);
      if (body.rescheduleHistory !== undefined) updateData.rescheduleHistory = body.rescheduleHistory as object;
      const demo = await prisma.demo.update({ where: { id, ...createdScope(user) }, data: updateData as any });
      res.status(200).json({ success: true, data: demo });
      return;
    }
    if (req.method === 'DELETE') {
      await prisma.demo.delete({ where: { id, ...createdScope(user) } });
      res.status(200).json({ success: true });
      return;
    }
    res.status(405).json({ success: false, error: 'Method not allowed' });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    if ((err as {code?:string}).code==='P2025') return res.status(404).json({success:false,error:'Demo tidak ditemukan'});
    console.error('[api/demos] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/analytics — data nyata untuk AdvancedAnalytics dashboard
// ---------------------------------------------------------------------
async function handleAnalytics(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    if (req.method !== 'GET') {
      res.status(405).json({ success: false, error: 'Method not allowed' });
      return;
    }

    const months = Number(getParam(req, 'months') || '12');
    if (![1, 3, 6, 12].includes(months))
      return res.status(400).json({ success: false, error: 'Periode tidak valid' });
    const territoryId = getParam(req, 'territory') || undefined;
    const offset = 7 * 3600000;
    const now = new Date();
    const local = new Date(now.getTime() + offset);
    const first = Date.UTC(local.getUTCFullYear(), local.getUTCMonth() - months + 1, 1);
    const start = new Date(first - offset);
    const calendarMonth = (date: Date) => new Date(date.getTime() + offset).toISOString().slice(0, 7);
    const rows = Array.from({ length: months }, (_, i) => {
      const date = new Date(first);
      date.setUTCMonth(date.getUTCMonth() + i);
      return {
        key: date.toISOString().slice(0, 7),
        month: date.toLocaleString('id-ID', { month: 'short', year: '2-digit', timeZone: 'UTC' }),
        revenue: 0,
        target: 0,
        deals: 0,
        leads: 0,
        converted: 0,
      };
    });
    const byMonth = new Map(rows.map((row) => [row.key, row]));
    const [opps, leads, territories, targets, totalLeadsCount] = await Promise.all([
      prisma.opportunity.findMany({
        where: { territoryId, ...ownedSales(user) },
        select: {
          ownerName: true,
          ownerId: true,
          stage: true,
          status: true,
          actualCloseDate: true,
          totalValue: true,
          territoryId: true,
        },
      }),
      prisma.lead.findMany({
        where: { territoryId, ...leadScope(user), createdAt: { gte: start, lte: now } },
        select: {
          createdAt: true,
          source: true,
          opportunities: {
            where: { ...ownedSales(user), status: 'WON', actualCloseDate: { lte: now } },
            select: { id: true },
            take: 1,
          },
        },
      }),
      prisma.territory.findMany({ where: territoryScope(user), select: { id: true, name: true }, orderBy: { name: 'asc' } }),
      prisma.performanceTarget.findMany({
        where: {
          period: { gte: new Date(first), lte: new Date(local) },
          ...(territoryId ? { territoryId, territory: territoryScope(user) } :
            managesSales(user) ? { salesRepId: { not: null } } : { salesRep: { email: {in:teamEmails(user)} } }),
        },
        select: { target: true, period: true },
      }),
      prisma.lead.count({ where: { territoryId, ...leadScope(user) } }),
    ]);
    for (const t of targets) {
      const row = byMonth.get(t.period.toISOString().slice(0, 7));
      if (row) row.target += Number(t.target) / 1e6;
    }
    const sources = new Map<string, { name: string; leads: number; converted: number }>();
    for (const l of leads) {
      const name = l.source || 'Lainnya';
      const source = sources.get(name) ?? { name, leads: 0, converted: 0 };
      const row = byMonth.get(calendarMonth(l.createdAt))!;
      source.leads++;
      row.leads++;
      if (l.opportunities.length) {
        source.converted++;
        row.converted++;
      }
      sources.set(name, source);
    }
    const bySource = [...sources.values()]
      .map((s) => ({ ...s, value: Math.round((100 * s.leads) / leads.length) }))
      .sort((a, b) => b.leads - a.leads);
    const names = new Map(territories.map((t) => [t.id, t.name]));
    const regions = new Map<string, { region: string; deals: number; revenue: number }>();
    const teams = new Map<
      string,
      { name: string; closed: number; lost: number; inProgress: number; revenue: number }
    >();
    const stages = new Map<string, number>();
    let pipeline = 0;
    for (const o of opps) {
      stages.set(o.stage, (stages.get(o.stage) || 0) + 1);
      const key = o.ownerId || o.ownerName;
      const team = teams.get(key) ?? {
        name: o.ownerName || 'Tanpa pemilik',
        closed: 0,
        lost: 0,
        inProgress: 0,
        revenue: 0,
      };
      const value = Number(o.totalValue) / 1e6;
      if (o.status === 'OPEN') {
        team.inProgress++;
        pipeline += value;
      } else {
        if (!o.actualCloseDate || o.actualCloseDate < start || o.actualCloseDate > now) continue;
        if (o.status === 'WON') {
          team.closed++;
          team.revenue += value;
          const row = byMonth.get(calendarMonth(o.actualCloseDate))!;
          row.deals++;
          row.revenue += value;
          const id = o.territoryId || '';
          const region = regions.get(id) ?? { region: names.get(id) || 'Lainnya', deals: 0, revenue: 0 };
          region.deals++;
          region.revenue += value;
          regions.set(id, region);
        } else if (o.status === 'LOST') team.lost++;
      }
      teams.set(key, team);
    }
    const grouped = await prisma.opportunityProduct.groupBy({
      by: ['productName'],
      where: { opportunity: { territoryId, ...ownedSales(user), status: 'WON', actualCloseDate: { gte: start, lte: now } } },
      _sum: { quantity: true, totalPrice: true },
    });
    const products = grouped
      .map((p) => ({
        name: p.productName,
        units: p._sum.quantity ?? 0,
        revenue: Number(p._sum.totalPrice) / 1e6,
      }))
      .sort((a, b) => b.revenue - a.revenue);
    const monthly = rows.map((r) => ({
      ...r,
      conversion: r.leads ? Math.round((100 * r.converted) / r.leads) : 0,
    }));
    const funnel = [
      { stage: 'Total Leads', count: totalLeadsCount },
      ...['Prospecting', 'Proposal', 'Negotiation', 'Closed Won'].map((stage) => ({
        stage,
        count: stages.get(stage.toUpperCase().replace(' ', '_')) || 0,
      })),
    ];
    const byTeam = [...teams.values()].sort((a, b) => b.revenue - a.revenue);
    const byRegion = [...regions.values()].sort((a, b) => b.revenue - a.revenue);
    res
      .status(200)
      .json({
        success: true,
        data: { monthly, funnel, byTeam, byRegion, bySource, products, pipeline, territories },
      });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/analytics] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/leaderboard — ranking sales reps berdasarkan revenue & target
// ---------------------------------------------------------------------

async function handleLeaderboard(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    if (req.method !== 'GET') { res.status(405).json({ success: false, error: 'Method not allowed' }); return; }

    const period = getParam(req,'period') ?? new Date(Date.now() + 7 * 3600000).toISOString().slice(0, 7);
    if (!/^[1-9][0-9]{3}-(0[1-9]|1[0-2])$/.test(period)) return res.status(400).json({success:false,error:'Periode tidak valid'});
    const month = new Date(period + '-01T00:00:00Z');
    const start = new Date(period + '-01T00:00:00+07:00');
    const end = new Date(Date.UTC(month.getUTCFullYear(), month.getUTCMonth()+1, 1, -7));
    const [salesReps, wonOpps, targets] = await Promise.all([
      prisma.salesRep.findMany({ where:managesSales(user)?{}:{email:{in:teamEmails(user)}}, select: { id: true, name: true, email: true } }),
      prisma.opportunity.findMany({
        where: { ...ownedSales(user), status: 'WON', actualCloseDate: { gte: start, lt: end } },
        select: { owner: { select: { email: true } }, totalValue: true },
      }),
      prisma.performanceTarget.findMany({
        where: { ...targetsScope(user), salesRepId: { not: null }, period: month },
        select: { id: true, salesRepId: true, target: true },
      }),
    ]);

    // Opportunity.ownerId references User, while quotas reference SalesRep.
    // Use the shared work email only when it maps to one profile.
    const byEmail = new Map<string, string | null>();
    for (const rep of salesReps) {
      const key = rep.email.trim().toLowerCase();
      byEmail.set(key, byEmail.has(key) ? null : rep.id);
    }
    const revenueByOwner = new Map<string, number>();
    const dealsByOwner = new Map<string, number>();
    let unmatchedRevenue = 0;
    for (const o of wonOpps) {
      const repId = byEmail.get(o.owner?.email.trim().toLowerCase() || '');
      if (!repId) { unmatchedRevenue += Number(o.totalValue); continue; }
      revenueByOwner.set(repId, (revenueByOwner.get(repId) ?? 0) + Number(o.totalValue));
      dealsByOwner.set(repId, (dealsByOwner.get(repId) ?? 0) + 1);
    }

    const targetIds = new Map(targets.map(t => [t.salesRepId, t.id]));
    const quotaByRep = new Map<string, number>();
    for (const t of targets) {
      if (!t.salesRepId) continue;
      quotaByRep.set(t.salesRepId, (quotaByRep.get(t.salesRepId) ?? 0) + Number(t.target));
    }

    const entries = salesReps.map((rep) => {
      const revenue = revenueByOwner.get(rep.id) ?? 0;
      const quota = quotaByRep.get(rep.id) ?? 0;
      const deals = dealsByOwner.get(rep.id) ?? 0;
      const pct = quota > 0 ? Math.round((revenue / quota) * 100) : 0;
      return { rank: 0, targetId: targetIds.get(rep.id) ?? null, employee_id: rep.id, employee_name: rep.name, actual_revenue: revenue, target_achieved_percent: pct, total_closings: deals, territory: '', quota };
    }).sort((a, b) => b.actual_revenue - a.actual_revenue).map((e, i) => ({ ...e, rank: i + 1 }));

    const totalRevenue = entries.reduce((s, e) => s + e.actual_revenue, 0);
    const avgPct = entries.length > 0 ? Math.round(entries.reduce((s, e) => s + e.target_achieved_percent, 0) / entries.length) : 0;
    const summary = {
      period, unmatchedRevenue,
      total_sales_team: entries.length,
      total_revenue_achieved: totalRevenue + unmatchedRevenue,
      average_achievement: avgPct,
      top_performer: entries[0] ?? null,
    };

    res.status(200).json({ success: true, data: { entries, summary } });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/leaderboard] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

// ---------------------------------------------------------------------
// /api/send-email — kirim email notifikasi via SMTP (nodemailer)
// ---------------------------------------------------------------------
async function handleSendEmail(req: ApiRequest, res: ApiResponse) {
  try {
    const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
    requireAuth(user);
    if (req.method !== 'POST') { res.status(405).json({ success: false, error: 'Method not allowed' }); return; }

    const { to, subject, body: emailBody } = (req.body ?? {}) as { to?: string; subject?: string; body?: string };
    if (!to || !subject || !emailBody) {
      res.status(400).json({ success: false, error: 'to, subject, dan body wajib diisi' });
      return;
    }

    const smtpHost = process.env.SMTP_HOST;
    const smtpPort = Number(process.env.SMTP_PORT) || 587;
    const smtpUser = process.env.SMTP_USER;
    const smtpPass = process.env.SMTP_PASS;
    const smtpFrom = process.env.SMTP_FROM ?? smtpUser;

    if (!smtpHost || !smtpUser || !smtpPass) {
      res.status(503).json({ success: false, error: 'Email service belum dikonfigurasi (SMTP_HOST, SMTP_USER, SMTP_PASS)' });
      return;
    }

    const nodemailer = await import('nodemailer');
    const transporter = nodemailer.createTransport({
      host: smtpHost, port: smtpPort, secure: smtpPort === 465,
      auth: { user: smtpUser, pass: smtpPass },
    });
    await transporter.sendMail({ from: smtpFrom, to, subject, text: emailBody });

    res.status(200).json({ success: true });
  } catch (err) {
    if (err instanceof UnauthorizedError || err instanceof ForbiddenError) {
      res.status(err.status).json({ success: false, error: err.message });
      return;
    }
    console.error('[api/send-email] unexpected error:', err);
    res.status(500).json({ success: false, error: 'Internal server error' });
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  // Bab 51 (26 Sep 2026): ditemukan lewat Vercel request logs -- SEMUA
  // GET /api/* (quotations, contracts, opportunities, tasks, dst)
  // mengembalikan 304 Not Modified, bukan 200, meskipun datanya di
  // database sudah berubah (root cause laporan user "semua menu masih
  // kosong padahal sudah Load Dummy Data & tidak ada error"). Tanpa
  // Cache-Control eksplisit di sini, platform/browser boleh melakukan
  // conditional-GET caching (If-None-Match/If-Modified-Since) terhadap
  // response API yang sifatnya dinamis -- begitu ETag pertama kali
  // ter-cache (mis. saat database masih kosong), request berikutnya
  // dari browser yang sama terus menerus mendapat 304 + body kosong
  // dari cache lama, walau data sungguhan sudah bertambah. Endpoint API
  // di aplikasi ini semuanya dinamis (baca langsung dari Postgres tiap
  // request), jadi tidak pernah aman untuk di-cache atau di-conditional-
  // GET oleh browser/CDN mana pun -- no-store mencegah ini terjadi lagi
  // untuk SEMUA resource sekaligus (satu titik, bukan per-handler).
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');

  const resource = getParam(req, 'resource');
  const sub = getParam(req, 'id'); // for resource === 'auth', this is the action

  switch (resource) {
    case 'auth':
      await handleAuth(sub, req, res);
      return;
    case 'distributors':
      await handleDistributors(sub, req, res);
      return;
    case 'clients':
      await handleClients(sub, req, res);
      return;
    case 'sales-reps':
      await handleSalesReps(sub, req, res);
      return;
    case 'employees':
      await handleEmployees(sub, req, res);
      return;
    case 'performance-targets':
      await handlePerformanceTargets(sub, req, res);
      return;
    case 'territories':
      await handleTerritories(sub, req, res);
      return;
    case 'users':
      await handleUsers(sub, req, res);
      return;
    case 'audit-logs':
      await handleAuditLogs(req, res);
      return;
    case 'commissions':
      await handleCommissions(sub, req, res);
      return;
    case 'discount-approvals':
      await handleDiscountApprovals(sub, req, res);
      return;
    case 'leads':
      await handleLeads(sub, req, res);
      return;
    case 'opportunities':
      await handleOpportunities(sub, req, res);
      return;
    case 'contracts':
      await handleContracts(sub, req, res);
      return;
    case 'quotations':
      await handleQuotations(sub, req, res);
      return;
    case 'products':
      await handleProducts(sub, req, res);
      return;
    case 'stores':
      await handleStores(sub, req, res);
      return;
    case 'tasks':
      await handleTasks(sub, req, res);
      return;
    case 'client-contacts':
      await handleClientContacts(sub, req, res);
      return;
    case 'client-intelligence':
      await handleClientIntelligence(sub, req, res);
      return;
    case 'client-communications':
      await handleClientCommunications(sub, req, res);
      return;
    case 'ai-chat':
      await handleAiChat(req, res);
      return;
    case 'preferences': {
      try {
        const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
        requireAuth(user);
        if (sub !== 'branding' && sub !== 'quotes') return res.status(404).json({success:false});
        const key = sub === 'branding' ? 'branding' : 'quotes:' + user.id;
        if (req.method === 'GET') {
          const row = await prisma.uiPreference.findUnique({where:{key}});
          return res.status(200).json({success:true,data:row?.value ?? null});
        }
        if (req.method !== 'PUT') return res.status(405).json({success:false});
        const {color,logo,compact,dark,days,prefix} = (req.body ?? {}) as Record<string,unknown>;
        let value;
        if (sub === 'branding') {
          requireRole(user,['SUPER_ADMIN']);
          if (typeof color !== 'string' || !/^#[a-f0-9]{6}$/i.test(color) ||
              typeof logo !== 'string' || logo.length > 700000 ||
              (logo && !/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(logo)) ||
              typeof compact !== 'boolean' || typeof dark !== 'boolean')
            return res.status(400).json({success:false,error:'Warna atau logo tidak valid.'});
          value = {color,logo,compact,dark};
        } else {
          if (typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365 || typeof prefix !== 'string' || !/^[A-Z0-9]{1,12}$/.test(prefix))
            return res.status(400).json({success:false,error:'Masukkan 1–365 hari dan awalan 1–12 huruf atau angka.'});
          value = {days,prefix};
        }
        await prisma.uiPreference.upsert({where:{key},create:{key,value},update:{value}});
        return res.status(200).json({success:true,data:value});
      } catch (e) {
        const status = e instanceof UnauthorizedError || e instanceof ForbiddenError ? e.status : 500;
        return res.status(status).json({success:false,error:'Pengaturan tidak dapat diproses.'});
      }
    }
    case 'workspace': {
      try {
        const user = await getUserFromToken(extractBearerToken(req.headers.authorization));
        requireAuth(user);
        const method = req.method || 'GET';
        const data = await workspace(user, method, sub, getParam(req,'scope'), (req.body ?? {}) as Record<string, unknown>);
        if (method !== 'GET' && 'id' in data && data.id) await logAudit(user.id, 'workspace.'+method.toLowerCase(), 'WorkspaceItem', data.id);
        res.status(method==='POST'?201:200).json({success:true,data});
      } catch(e) {
        if(e instanceof WorkspaceError || e instanceof UnauthorizedError || e instanceof ForbiddenError) {
          res.status(e.status).json({success:false,error:e.message});
        } else if ((e as {code?:string}).code==='P2025') {
          res.status(409).json({success:false,error:'Data berubah. Muat ulang halaman.'});
        } else res.status(500).json({success:false,error:'Gagal memproses permintaan.'});
      }
      return;
    }
    case 'knowledge':
      await handleKnowledge(sub, req, res);
      return;
    case 'demos':
      await handleDemos(sub, req, res);
      return;
    case 'analytics':
      await handleAnalytics(req, res);
      return;
    case 'leaderboard':
      await handleLeaderboard(req, res);
      return;
    case 'send-email':
      await handleSendEmail(req, res);
      return;
    default:
      res.status(404).json({ success: false, error: 'Not found' });
  }
}
