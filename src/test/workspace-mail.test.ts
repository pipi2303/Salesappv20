import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { workspace } from '../../lib/workspace';

const test = vi.hoisted(() => ({
  findFirst: vi.fn(),
  update: vi.fn(),
  sendMail: vi.fn(),
  createTransport: vi.fn(),
}));
vi.mock('../../lib/prisma.js', () => ({ prisma: { workspaceItem: test } }));
vi.mock('nodemailer', () => ({ createTransport: test.createTransport }));

const actor = { id: 'qa', name: 'QA', email: 'qa@example.invalid', role: 'SALES_MANAGER' as const };
const item = {
  id: 'd',
  ownerId: actor.id,
  kind: 'draft',
  name: 'Demo LIS',
  destination: 'test@example.invalid',
  content: 'Agenda demo',
  updatedAt: new Date(0),
  status: 'draft',
};
const action = { action: 'send', confirm: true, version: item.updatedAt.toISOString() };
const submit = (body: Record<string, unknown>) => workspace(actor, 'PATCH', item.id, undefined, body);

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('SMTP_HOST', 'smtp.example.invalid');
  vi.stubEnv('SMTP_PORT', '587');
  vi.stubEnv('SMTP_USER', actor.email);
  vi.stubEnv('SMTP_PASS', 'fixture');
  test.findFirst.mockResolvedValue(item);
  test.createTransport.mockReturnValue({ sendMail: test.sendMail });
  test.update.mockImplementation(async ({ data }) => ({ ...item, ...data }));
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it('requires explicit confirmation and the correct draft version', async () => {
  for (const body of [
    { ...action, confirm: false },
    { ...action, version: 'old' },
  ]) {
    await expect(submit(body)).rejects.toMatchObject({ status: 400 });
  }
  expect(test.sendMail).not.toHaveBeenCalled();
});
it('claims the draft once and records SMTP acceptance', async () => {
  test.sendMail.mockResolvedValue({ accepted: [item.destination] });
  await expect(submit(action)).resolves.toMatchObject({ status: 'sent' });
  expect(test.createTransport).toHaveBeenCalledWith(expect.objectContaining({ requireTLS: true }));
  expect(test.update.mock.calls[0][0]).toMatchObject({
    where: { status: 'draft', updatedAt: item.updatedAt },
    data: { status: 'sending' },
  });
  expect(test.sendMail).toHaveBeenCalledWith(
    expect.objectContaining({ to: [{ address: item.destination, name: '' }], text: item.content }),
  );
  test.findFirst.mockResolvedValue({ ...item, status: 'sent' });
  await expect(submit(action)).rejects.toMatchObject({ status: 409 });
  expect(test.sendMail).toHaveBeenCalledTimes(1);
});
it('keeps an ambiguous delivery out of the retry queue', async () => {
  test.sendMail.mockRejectedValue(new Error('connection closed'));
  await expect(submit(action)).rejects.toMatchObject({ status: 502 });
  expect(test.update).toHaveBeenLastCalledWith({ where: { id: item.id }, data: { status: 'unconfirmed' } });
  test.findFirst.mockResolvedValue({ ...item, status: 'unconfirmed' });
  await expect(submit(action)).rejects.toMatchObject({ status: 409 });
  expect(test.sendMail).toHaveBeenCalledTimes(1);
});

it('requires admin role, explicit approval and an exact server destination for webhook delivery', async () => {
  const url = 'https://crm.example.invalid/preview';
  const admin = { ...actor, role: 'SUPER_ADMIN' as const };
  const hook = {
    ...item,
    kind: 'webhook',
    topic: 'knowledge.',
    destination: url,
    result: [{ action: 'knowledge.create', entityId: 'fixture' }],
  };
  const deliver = (user: typeof actor | typeof admin, confirm = true) =>
    workspace(user, 'PATCH', item.id, undefined, { ...action, action: 'deliver', confirm });
  const mockFetch = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal('fetch', mockFetch);
  try {
    vi.stubEnv('CRM_WEBHOOK_URL', url);
    vi.stubEnv('CRM_WEBHOOK_SECRET', 'test-secret-for-local-mocked-webhook-123');
    test.findFirst.mockResolvedValue(hook);
    await expect(deliver(actor)).rejects.toMatchObject({ status: 403 });
    await expect(deliver(admin, false)).rejects.toMatchObject({ status: 409 });
    test.findFirst.mockResolvedValue({ ...hook, destination: url + '/other' });
    await expect(deliver(admin)).rejects.toMatchObject({ status: 403 });
    expect(mockFetch).not.toHaveBeenCalled();
    test.findFirst.mockResolvedValue(hook);
    await deliver(admin);
    expect(mockFetch).toHaveBeenCalledTimes(1);
    const [target, req] = mockFetch.mock.calls[0];
    expect(target).toBe(url);
    expect(req.redirect).toBe('error');
    expect(req.headers['x-crm-signature']).toMatch(/^sha256=[0-9a-f]{64}$/);
    expect(JSON.parse(req.body)).toEqual({ topic: hook.topic, events: hook.result });
  } finally {
    vi.unstubAllGlobals();
  }
});
