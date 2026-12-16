import fs from 'fs';
import path from 'path';
import { prisma } from '../../src/config/database';
import { ForbiddenError } from '../../src/common/errors/app-error';
import {
  requirePermission,
  requireAnyPermission,
} from '../../src/common/middleware/auth.middleware';
import { requirePricingChecker } from '../../src/modules/astrologer-pricing/middleware/maker-checker.middleware';
import { resolveAdminPermissions } from '../../src/modules/admin-rbac/rbac-resolver.service';
import { adminAuthService } from '../../src/modules/admin-auth/admin-auth.service';
import { registerPresenceSocketHandlers } from '../../src/modules/astrologer-presence/sockets/presence.gateway';
import { SOCKET_ROOMS } from '../../src/modules/astrologer-presence/constants/presence.constants';

describe('T-0032: Group Permission Resolver, requirePermission() & Migrated Admin Routers', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('resolveAdminPermissions returns deduplicated sorted permission keys and active group summaries', async () => {
    jest.spyOn(prisma.admin_user_groups, 'findMany').mockResolvedValue([
      {
        admin_groups: {
          group_id: 'grp-2',
          slug: 'puja-operations',
          name: 'Puja Operations',
          admin_group_permissions: [
            { admin_permissions: { permission_key: 'poojas.read' } },
            { admin_permissions: { permission_key: 'pooja_bookings.read' } },
          ],
        },
      },
      {
        admin_groups: {
          group_id: 'grp-1',
          slug: 'finance-pricing',
          name: 'Finance & Pricing',
          admin_group_permissions: [
            { admin_permissions: { permission_key: 'wallets.read' } },
            { admin_permissions: { permission_key: 'poojas.read' } },
          ],
        },
      },
    ] as any);

    const resolved = await resolveAdminPermissions(10n);

    expect(resolved.groups.map((g) => g.slug)).toEqual([
      'finance-pricing',
      'puja-operations',
    ]);
    expect(resolved.permissions).toEqual([
      'pooja_bookings.read',
      'poojas.read',
      'wallets.read',
    ]);
  });

  it('requirePermission allows when all required keys exist and denies with 403 INSUFFICIENT_PERMISSION when missing', () => {
    const mw = requirePermission('wallets.read', 'wallets.credit');

    const nextAllow = jest.fn();
    mw(
      {
        user: {
          id: '1',
          userId: 1n,
          sessionId: 'sid-1',
          mobileNumber: '+919999999999',
          role: 'ADMIN',
          roles: ['ADMIN'],
          status: 'ACTIVE',
          permissions: ['wallets.read', 'wallets.credit'],
        },
        method: 'POST',
        originalUrl: '/api/v1/admin/wallets/2/credit',
      } as any,
      {} as any,
      nextAllow
    );
    expect(nextAllow).toHaveBeenCalledWith();

    const nextDeny = jest.fn();
    mw(
      {
        user: {
          id: '2',
          userId: 2n,
          sessionId: 'sid-2',
          mobileNumber: '+919999999998',
          role: 'ADMIN',
          roles: ['ADMIN'],
          status: 'ACTIVE',
          permissions: ['wallets.read'],
        },
        method: 'POST',
        originalUrl: '/api/v1/admin/wallets/2/credit',
      } as any,
      {} as any,
      nextDeny
    );
    const err = nextDeny.mock.calls[0][0];
    expect(err).toBeInstanceOf(ForbiddenError);
    expect(err.errorCode).toBe('INSUFFICIENT_PERMISSION');
  });

  it('requireAnyPermission allows when at least one key matches and denies otherwise', () => {
    const mw = requireAnyPermission('audit_logs.read.all', 'audit_logs.read.scoped');

    const nextOk = jest.fn();
    mw(
      {
        user: {
          id: '1',
          userId: 1n,
          sessionId: 's1',
          mobileNumber: '+91',
          role: 'ADMIN',
          roles: ['ADMIN'],
          status: 'ACTIVE',
          permissions: ['audit_logs.read.scoped'],
        },
      } as any,
      {} as any,
      nextOk
    );
    expect(nextOk).toHaveBeenCalledWith();

    const nextFail = jest.fn();
    mw(
      {
        user: {
          id: '1',
          userId: 1n,
          sessionId: 's1',
          mobileNumber: '+91',
          role: 'SUPER_ADMIN',
          roles: ['SUPER_ADMIN'],
          status: 'ACTIVE',
          permissions: ['poojas.read'],
        },
        method: 'GET',
        originalUrl: '/api/v1/admin/audit-logs',
      } as any,
      {} as any,
      nextFail
    );
    expect(nextFail.mock.calls[0][0].errorCode).toBe('INSUFFICIENT_PERMISSION');
  });

  it('requirePricingChecker checks pricing.approve permission instead of hardcoded role names', () => {
    const nextDeniedEvenWithSuperAdminRole = jest.fn();
    requirePricingChecker(
      {
        user: {
          id: '1',
          userId: 1n,
          sessionId: 's1',
          mobileNumber: '+91',
          role: 'SUPER_ADMIN',
          roles: ['SUPER_ADMIN'],
          status: 'ACTIVE',
          permissions: ['pricing.read'],
        },
      } as any,
      {} as any,
      nextDeniedEvenWithSuperAdminRole
    );
    expect(nextDeniedEvenWithSuperAdminRole.mock.calls[0][0].errorCode).toBe(
      'PRICING_CHECKER_FORBIDDEN'
    );

    const nextAllowed = jest.fn();
    requirePricingChecker(
      {
        user: {
          id: '2',
          userId: 2n,
          sessionId: 's2',
          mobileNumber: '+91',
          role: 'ADMIN',
          roles: ['ADMIN'],
          status: 'ACTIVE',
          permissions: ['pricing.approve'],
        },
      } as any,
      {} as any,
      nextAllowed
    );
    expect(nextAllowed).toHaveBeenCalledWith();
  });

  it('adminAuthService.getMe includes groups and sorted permissions', async () => {
    jest.spyOn(prisma.users, 'findUnique').mockResolvedValue({
      user_id: 42n,
      full_name: 'Ops Lead',
      mobile_no: '+919876543210',
      email: 'ops@dharmadarshan.in',
      status: 'ACTIVE',
      is_active: true,
      user_roles: [{ roles: { role_name: 'ADMIN' } }],
      admin_details: {
        admin_detail_id: 7n,
        employee_code: 'EMP-07',
        first_name: 'Ops',
        last_name: 'Lead',
        designation: 'Ops Manager',
        department: 'Operations',
        is_super_admin: false,
      },
    } as any);

    jest.spyOn(prisma.admin_user_groups, 'findMany').mockResolvedValue([
      {
        admin_groups: {
          group_id: 'g-puja',
          slug: 'puja-operations',
          name: 'Puja Operations',
          admin_group_permissions: [
            { admin_permissions: { permission_key: 'poojas.read' } },
            { admin_permissions: { permission_key: 'pooja_bookings.read' } },
          ],
        },
      },
    ] as any);

    const profile = await adminAuthService.getMe(42n);
    expect(profile.groups).toEqual([
      { id: 'g-puja', slug: 'puja-operations', name: 'Puja Operations' },
    ]);
    expect(profile.permissions).toEqual(['pooja_bookings.read', 'poojas.read']);
  });

  it('Socket.IO presence room membership uses presence.read / presence.override permission keys', () => {
    const joinedWithPerm: string[] = [];
    registerPresenceSocketHandlers({
      id: 'sock-1',
      userId: 10n,
      userRoles: ['ADMIN'],
      adminPermissions: ['presence.read'],
      join: (room: string) => joinedWithPerm.push(room),
      on: jest.fn(),
    } as any);
    expect(joinedWithPerm).toContain(SOCKET_ROOMS.adminPresence);

    const joinedWithoutPerm: string[] = [];
    registerPresenceSocketHandlers({
      id: 'sock-2',
      userId: 11n,
      userRoles: ['ADMIN', 'SUPER_ADMIN'],
      adminPermissions: ['poojas.read'],
      join: (room: string) => joinedWithoutPerm.push(room),
      on: jest.fn(),
    } as any);
    expect(joinedWithoutPerm).not.toContain(SOCKET_ROOMS.adminPresence);
  });

  it('all 7 migrated admin routers use requirePermission/requirePricingChecker and zero requireRole', () => {
    const routerFiles = [
      'src/modules/astrologers/admin-astrologer.routes.ts',
      'src/modules/astrologer-presence/routes/admin-presence.routes.ts',
      'src/modules/astrologer-pricing/routes/admin-pricing.routes.ts',
      'src/modules/poojas/admin-pooja.routes.ts',
      'src/modules/poojas/admin-pooja-booking.routes.ts',
      'src/modules/admin-wallet/admin-wallet.routes.ts',
      'src/modules/refunds/routes/admin-refund.routes.ts',
    ];

    for (const rel of routerFiles) {
      const content = fs.readFileSync(path.join(process.cwd(), rel), 'utf8');
      expect(content).not.toMatch(/\brequireRole\b/);
      expect(content).toMatch(/requirePermission\(/);
    }
  });
});
