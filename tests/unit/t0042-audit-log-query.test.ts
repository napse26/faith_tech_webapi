import fs from 'fs';
import path from 'path';
import { prisma } from '../../src/config/database';
import { ForbiddenError } from '../../src/common/errors/app-error';
import { adminAuditQueryService } from '../../src/modules/audit/admin-audit-query.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0042: Audit Log Search, Per-Group Visibility Scoping & Streamed CSV Export', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolveAuditScope returns ALL for audit_logs.read.all and derives allowedModules for audit_logs.read.scoped', () => {
    expect(adminAuditQueryService.resolveAuditScope(['audit_logs.read.all'])).toEqual({
      mode: 'ALL',
      allowedModules: null,
    });

    const scoped = adminAuditQueryService.resolveAuditScope([
      'audit_logs.read.scoped',
      'poojas.read',
      'wallets.read',
    ]);
    expect(scoped).toEqual({
      mode: 'SCOPED',
      allowedModules: ['poojas', 'wallets'],
    });

    expect(() => adminAuditQueryService.resolveAuditScope(['poojas.read'])).toThrow(
      ForbiddenError
    );
  });

  it('listAuditLogs restricts module IN allowedModules when scoped and rejects out-of-scope module filter with 403', async () => {
    const req = {
      user: {
        userId: 5n,
        permissions: ['audit_logs.read.scoped', 'poojas.read'],
      },
    } as any;

    await expect(
      adminAuditQueryService.listAuditLogs(req, {
        page: 1,
        limit: 25,
        sort: 'desc',
        module: 'wallets',
      })
    ).rejects.toThrow(ForbiddenError);

    const countMock = jest.spyOn(prisma.admin_audit_logs, 'count').mockResolvedValue(1);
    const findMock = jest.spyOn(prisma.admin_audit_logs, 'findMany').mockResolvedValue([
      {
        audit_id: 'uuid-1',
        admin_user_id: 5n,
        actor_identifier: 'ops@dharmadarshan.in',
        module: 'poojas',
        action: 'pooja.created',
        entity_type: 'pooja',
        entity_id: '10',
        reason: null,
        ip_address: '127.0.0.1',
        trace_id: 'tr-1',
        created_at: new Date('2026-12-16T10:00:00Z'),
        users: { user_id: 5n, full_name: 'Ops', email: 'ops@dharmadarshan.in' },
      },
    ] as any);

    const result = await adminAuditQueryService.listAuditLogs(req, {
      page: 1,
      limit: 25,
      sort: 'desc',
    });

    expect(countMock).toHaveBeenCalledWith({
      where: { module: { in: ['poojas'] } },
    });
    expect(findMock).toHaveBeenCalledTimes(1);
    expect(result.items[0].module).toBe('poojas');
    expect(result.scopeMode).toBe('SCOPED');
  });

  it('getAuditLogDetail blocks scoped caller from viewing an out-of-scope module audit row', async () => {
    jest.spyOn(prisma.admin_audit_logs, 'findUnique').mockResolvedValue({
      audit_id: 'uuid-secret',
      module: 'wallets',
      action: 'wallet.credited',
    } as any);

    const req = {
      user: {
        userId: 5n,
        permissions: ['audit_logs.read.scoped', 'poojas.read'],
      },
    } as any;

    await expect(
      adminAuditQueryService.getAuditLogDetail(req, 'uuid-secret')
    ).rejects.toThrow(ForbiddenError);
  });

  it('streamAuditLogsCsv writes CSV rows, neutralizes formula injection, and records audit_logs.exported', async () => {
    const req = {
      user: {
        userId: 1n,
        permissions: ['audit_logs.read.all', 'audit_logs.export'],
      },
      ip: '127.0.0.1',
      headers: { 'user-agent': 'jest' },
    } as any;

    const chunks: string[] = [];
    const res = {
      setHeader: jest.fn(),
      write: jest.fn((chunk: string) => chunks.push(chunk)),
      end: jest.fn(),
    } as any;

    jest.spyOn(prisma.admin_audit_logs, 'findMany').mockResolvedValueOnce([
      {
        audit_id: 'a-1',
        created_at: new Date('2026-12-16T10:00:00Z'),
        module: 'wallets',
        action: 'wallets.credit',
        admin_user_id: 1n,
        actor_identifier: 'admin@dharmadarshan.in',
        entity_type: 'wallet',
        entity_id: '42',
        ip_address: '10.0.0.1',
        reason: '=CMD()',
        trace_id: 'tr-99',
        users: { full_name: 'Super Admin' },
      },
    ] as any);

    const auditRecordMock = jest
      .spyOn(adminAuditService, 'record')
      .mockResolvedValue(undefined as any);

    const count = await adminAuditQueryService.streamAuditLogsCsv(req, res, {
      page: 1,
      limit: 25,
      sort: 'desc',
    });

    expect(count).toBe(1);
    expect(res.setHeader).toHaveBeenCalledWith(
      'Content-Type',
      'text/csv; charset=utf-8'
    );
    const fullCsv = chunks.join('');
    expect(fullCsv).toContain("'=CMD()");
    expect(res.end).toHaveBeenCalledTimes(1);
    expect(auditRecordMock).toHaveBeenCalledWith(
      req,
      expect.objectContaining({
        module: 'audit_logs',
        action: 'audit_logs.exported',
      })
    );
  });

  it('admin-audit.routes.ts gates /export with audit_logs.export and / with read permissions', () => {
    const content = fs.readFileSync(
      path.join(process.cwd(), 'src/modules/audit/admin-audit.routes.ts'),
      'utf8'
    );
    expect(content).toContain("requirePermission('audit_logs.export')");
    expect(content).toContain(
      "requireAnyPermission('audit_logs.read.all', 'audit_logs.read.scoped')"
    );
    expect(content.indexOf("'/export'")).toBeLessThan(content.indexOf("'/:auditId'"));
  });
});
