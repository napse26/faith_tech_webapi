import { sanitizeAuditPayload, extractAdminAuditContext, adminAuditService } from '../../src/modules/audit/admin-audit.service';
import { prisma } from '../../src/config/database';

describe('T-0041: Immutable admin_audit_logs Capture & Secret Redaction (Rule 4, D-0013)', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('recursively redacts passwords, tokens, and TOTP secrets and converts BigInt/Date safely', () => {
    const sanitized = sanitizeAuditPayload({
      userId: 42n,
      email: 'ops@dharmadarshan.com',
      password: 'plain-password-123',
      password_hash: 'scrypt$salt$hash',
      nested: {
        totpSecret: 'JBSWY3DPEHPK3PXP',
        refreshToken: 'opaque-refresh',
        createdAt: new Date('2026-12-16T00:00:00.000Z'),
        safeField: 'ACTIVE',
      },
    }) as Record<string, any>;

    expect(sanitized.userId).toBe('42');
    expect(sanitized.email).toBe('ops@dharmadarshan.com');
    expect(sanitized.password).toBe('[REDACTED]');
    expect(sanitized.password_hash).toBe('[REDACTED]');
    expect(sanitized.nested.totpSecret).toBe('[REDACTED]');
    expect(sanitized.nested.refreshToken).toBe('[REDACTED]');
    expect(sanitized.nested.createdAt).toBe('2026-12-16T00:00:00.000Z');
    expect(sanitized.nested.safeField).toBe('ACTIVE');
  });

  it('extracts IP, User-Agent, traceId, and actor from Express Request', () => {
    const req: any = {
      headers: {
        'x-forwarded-for': '203.0.113.9, 10.0.0.1',
        'user-agent': 'Mozilla/5.0 AdminBrowser',
      },
      ip: '127.0.0.1',
      method: 'POST',
      traceId: 'trace-xyz',
      user: {
        id: '7',
        userId: 7n,
        mobileNumber: '+919999900001',
      },
    };

    const ctx = extractAdminAuditContext(req);
    expect(ctx).toEqual({
      adminUserId: 7n,
      actorIdentifier: '+919999900001',
      ipAddress: '203.0.113.9',
      userAgent: 'Mozilla/5.0 AdminBrowser',
      traceId: 'trace-xyz',
    });
  });

  it('writes sanitized admin_audit_logs row inside provided transaction', async () => {
    const createMock = jest.fn().mockResolvedValue({ audit_id: 'audit-1' });
    const fakeTx: any = { admin_audit_logs: { create: createMock } };

    await adminAuditService.record(
      {
        adminUserId: 1n,
        actorIdentifier: 'admin@dharmadarshan.com',
        ipAddress: '10.1.2.3',
        userAgent: 'Vitest',
        traceId: 'tr-100',
      },
      {
        module: 'rbac',
        action: 'rbac.admin_user_created',
        entityType: 'user',
        entityId: 88n,
        before: null,
        after: { email: 'staff@dharmadarshan.com', passwordHash: 'secret' },
        reason: 'New support executive',
      },
      fakeTx
    );

    expect(createMock).toHaveBeenCalledWith({
      data: expect.objectContaining({
        admin_user_id: 1n,
        actor_identifier: 'admin@dharmadarshan.com',
        module: 'rbac',
        action: 'rbac.admin_user_created',
        entity_type: 'user',
        entity_id: '88',
        ip_address: '10.1.2.3',
        user_agent: 'Vitest',
        trace_id: 'tr-100',
        after_json: { email: 'staff@dharmadarshan.com', passwordHash: '[REDACTED]' },
      }),
    });
  });
});
