import jwt from 'jsonwebtoken';
import { sessionService } from '../../src/modules/sessions/session.service';
import { sessionRepository } from '../../src/modules/sessions/session.repository';
import { auditService } from '../../src/modules/audit/audit.service';
import { authenticateCustomer } from '../../src/common/middleware/auth.middleware';
import { getCorsOrigins } from '../../src/realtime/socket';
import { env } from '../../src/config/env';

describe('T-0016: Session Token Isolation, Customer typ Strictness & Admin CORS Allowlist (G-15, G-23)', () => {
  const origAdminUrl = env.FRONTEND_ADMIN_URL;
  const origNodeEnv = env.NODE_ENV;

  afterEach(() => {
    jest.restoreAllMocks();
    (env as any).FRONTEND_ADMIN_URL = origAdminUrl;
    (env as any).NODE_ENV = origNodeEnv;
  });

  it('rejects CUSTOMER session refresh token when exchanged for ADMIN_ACCESS and revokes the session', async () => {
    jest.spyOn(sessionRepository, 'findByTokenHash').mockResolvedValue({
      id: 'sess-cust-1',
      user_id: 42n,
      session_type: 'CUSTOMER',
      device_id: 'dev-1',
      revoked_at: null,
      expires_at: new Date(Date.now() + 86400000)
    } as any);

    const revokeSpy = jest.spyOn(sessionRepository, 'revokeSession').mockResolvedValue({} as any);
    const auditSpy = jest.spyOn(auditService, 'log').mockResolvedValue();

    await expect(
      sessionService.rotateRefreshToken('raw-cust-refresh-token', '1.2.3.4', 'Mozilla', 'ADMIN_ACCESS')
    ).rejects.toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_REFRESH_TOKEN'
    });

    expect(revokeSpy).toHaveBeenCalledWith('sess-cust-1');
    expect(auditSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'auth.refresh_rejected_cross_type',
        status: 'FAILED'
      })
    );
  });

  it('rejects ADMIN session refresh token when exchanged for CUSTOMER_ACCESS', async () => {
    jest.spyOn(sessionRepository, 'findByTokenHash').mockResolvedValue({
      id: 'sess-admin-1',
      user_id: 99n,
      session_type: 'ADMIN',
      device_id: 'web-admin',
      revoked_at: null,
      expires_at: new Date(Date.now() + 86400000)
    } as any);

    const revokeSpy = jest.spyOn(sessionRepository, 'revokeSession').mockResolvedValue({} as any);
    jest.spyOn(auditService, 'log').mockResolvedValue();

    await expect(
      sessionService.rotateRefreshToken('raw-admin-refresh-token', '1.2.3.4', 'Mozilla', 'CUSTOMER_ACCESS')
    ).rejects.toMatchObject({
      statusCode: 401,
      errorCode: 'INVALID_REFRESH_TOKEN'
    });

    expect(revokeSpy).toHaveBeenCalledWith('sess-admin-1');
  });

  it('authenticateCustomer rejects JWT missing typ=CUSTOMER_ACCESS (no undefined typ bypass)', async () => {
    const tokenWithoutTyp = jwt.sign(
      { sub: '10', sid: 'sid-10', jti: 'jti-10' },
      env.JWT_ACCESS_SECRET,
      { algorithm: 'HS256', issuer: env.JWT_ISSUER, audience: env.JWT_AUDIENCE, expiresIn: '1h' }
    );

    const req: any = { headers: { authorization: `Bearer ${tokenWithoutTyp}` } };
    const next = jest.fn();

    await authenticateCustomer(req, {} as any, next);

    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({
        statusCode: 401,
        errorCode: 'INVALID_ACCESS_TOKEN'
      })
    );
  });

  it('includes FRONTEND_ADMIN_URL origins (including comma-separated) in production CORS allowlist', () => {
    (env as any).NODE_ENV = 'production';
    (env as any).FRONTEND_ADMIN_URL = 'http://localhost:3001, https://admin.dharmadarshan.com';

    const origins = getCorsOrigins();
    expect(Array.isArray(origins)).toBe(true);
    expect(origins).toContain('http://localhost:3001');
    expect(origins).toContain('https://admin.dharmadarshan.com');
  });
});
