import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/config/database';
import { mockSmsProvider } from '../../src/integrations/sms/mock-sms-provider';
import { hashAdminPassword } from '../../src/modules/admin-auth/admin-password.util';

const RUN_PREFIX = `92${Date.now().toString().slice(-6)}`;
const mkPhone = (suffix: string) => ({
  mobileNumber: `${RUN_PREFIX}${suffix}`,
  countryCode: '+91',
  e164: `+91${RUN_PREFIX}${suffix}`,
});

describe('3-App Strict Authentication Isolation (Customer vs Astrologer vs Admin)', () => {
  const createdUserIds: bigint[] = [];

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.users.deleteMany({
        where: { user_id: { in: createdUserIds } },
      });
    }
    mockSmsProvider.clear();
  });

  it('strictly isolates Customer, Astrologer, and Admin tokens across their respective API surfaces', async () => {
    // 1. Create & login Customer via Customer Login API (/api/v1/auth)
    const custPhone = mkPhone('01');
    const custSend = await request(app)
      .post('/api/v1/auth/send-otp')
      .send({ mobileNumber: custPhone.mobileNumber, countryCode: '+91', purpose: 'LOGIN' });
    expect(custSend.status).toBe(200);
    const custVerify = await request(app)
      .post('/api/v1/auth/verify-otp')
      .send({ challengeId: custSend.body.data.challengeId, otp: '1234' });
    expect(custVerify.status).toBe(200);
    const customerToken = custVerify.body.data.accessToken;
    createdUserIds.push(BigInt(custVerify.body.data.user.customerId));

    // 2. Create & login Approved Astrologer via Astrologer Login API (/api/v1/astrologer/auth)
    const astroPhone = mkPhone('02');
    const astroUser = await prisma.users.create({
      data: {
        mobile_no: astroPhone.e164,
        country_code: '+91',
        full_name: 'Isolation Test Astrologer',
        status: 'ACTIVE',
        is_active: true,
        is_mobile_verified: true,
      },
    });
    createdUserIds.push(astroUser.user_id);
    await prisma.user_roles.create({ data: { user_id: astroUser.user_id, role_id: 2 } });
    await prisma.astrologers.create({
      data: {
        user_id: astroUser.user_id,
        display_name: 'Isolation Test Astrologer',
        onboarding_status: 'APPROVED',
        is_verified: true,
      },
    });

    const astroLogin = await request(app)
      .post('/api/v1/astrologer/auth/login')
      .send({ mobileNumber: astroPhone.mobileNumber, countryCode: '+91', deviceId: 'iso-astro-1' });
    expect(astroLogin.status).toBe(200);
    const astroVerify = await request(app)
      .post('/api/v1/astrologer/auth/verify-otp')
      .send({
        mobileNumber: astroPhone.mobileNumber,
        countryCode: '+91',
        otp: '1234',
        deviceId: 'iso-astro-1',
      });
    expect(astroVerify.status).toBe(200);
    const astrologerToken = astroVerify.body.data.accessToken;

    // 3. Create & login Admin via Admin Login API (/api/v1/admin/auth/login with email/username + password)
    const adminPhone = mkPhone('03');
    const adminEmail = `iso_admin_${RUN_PREFIX}@dharma.com`;
    const adminEmpCode = `ISO-ADM-${RUN_PREFIX.slice(-4)}`;
    const adminPassword = 'StrongAdmin@2026';
    const adminPasswordHash = await hashAdminPassword(adminPassword);

    const adminUser = await prisma.users.create({
      data: {
        mobile_no: adminPhone.e164,
        country_code: '+91',
        email: adminEmail,
        password_hash: adminPasswordHash,
        full_name: 'Isolation Test Admin',
        status: 'ACTIVE',
        is_active: true,
        is_mobile_verified: true,
      },
    });
    createdUserIds.push(adminUser.user_id);
    await prisma.user_roles.create({ data: { user_id: adminUser.user_id, role_id: 3 } });
    await prisma.admin_details.create({
      data: {
        user_id: adminUser.user_id,
        employee_code: adminEmpCode,
        first_name: 'Isolation',
        last_name: 'Admin',
        designation: 'Admin',
        is_super_admin: false,
      },
    });

    // Wrong password rejected
    const badPwd = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ username: adminEmail, password: 'WrongPassword123' });
    expect(badPwd.status).toBe(401);
    expect(badPwd.body.errorCode).toBe('INVALID_CREDENTIALS');

    // Login by email passed in username + password succeeds
    const adminEmailLogin = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ username: adminEmail, password: adminPassword });
    expect(adminEmailLogin.status).toBe(200);
    expect(adminEmailLogin.body.data.accessToken).toBeTruthy();

    // Login by employee_code passed in username + password succeeds
    const adminUsernameLogin = await request(app)
      .post('/api/v1/admin/auth/login')
      .send({ username: adminEmpCode, password: adminPassword });
    expect(adminUsernameLogin.status).toBe(200);
    const adminToken = adminUsernameLogin.body.data.accessToken;

    // ── CUSTOMER TOKEN CHECKS ──────────────────────────────────────────────
    // Allowed on Customer APIs
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${customerToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/wallet/balance').set('Authorization', `Bearer ${customerToken}`)).status
    ).toBe(200);

    // Rejected on Astrologer APIs
    expect(
      (await request(app).post('/api/v1/astrologer/presence/offline').set('Authorization', `Bearer ${customerToken}`).send({})).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/astrologer/chat/requests').set('Authorization', `Bearer ${customerToken}`)).status
    ).toBe(401);

    // Rejected on Admin APIs
    expect(
      (await request(app).get('/api/v1/admin/auth/me').set('Authorization', `Bearer ${customerToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/admin/wallets').set('Authorization', `Bearer ${customerToken}`)).status
    ).toBe(401);

    // ── ASTROLOGER TOKEN CHECKS ────────────────────────────────────────────
    // Allowed on Astrologer APIs
    expect(
      (await request(app).get('/api/v1/astrologer/auth/me').set('Authorization', `Bearer ${astrologerToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).post('/api/v1/astrologer/presence/offline').set('Authorization', `Bearer ${astrologerToken}`).send({ deviceId: 'iso-astro-1' })).status
    ).toBe(200);

    // Rejected on Customer APIs
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${astrologerToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/wallet/balance').set('Authorization', `Bearer ${astrologerToken}`)).status
    ).toBe(401);

    // Rejected on Admin APIs
    expect(
      (await request(app).get('/api/v1/admin/auth/me').set('Authorization', `Bearer ${astrologerToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/admin/wallets').set('Authorization', `Bearer ${astrologerToken}`)).status
    ).toBe(401);

    // ── ADMIN TOKEN CHECKS ─────────────────────────────────────────────────
    // Allowed on Admin APIs
    expect(
      (await request(app).get('/api/v1/admin/auth/me').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(200);
    expect(
      (await request(app).get('/api/v1/admin/wallets').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(200);

    // Rejected on Customer APIs
    expect(
      (await request(app).get('/api/v1/auth/me').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).get('/api/v1/wallet/balance').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(401);

    // Rejected on Astrologer APIs
    expect(
      (await request(app).get('/api/v1/astrologer/auth/me').set('Authorization', `Bearer ${adminToken}`)).status
    ).toBe(401);
    expect(
      (await request(app).post('/api/v1/astrologer/presence/offline').set('Authorization', `Bearer ${adminToken}`).send({})).status
    ).toBe(401);

    // ── CROSS-APP LOGIN REJECTION ──────────────────────────────────────────
    // Customer cannot log into Admin Login API even if they have an email
    await prisma.users.update({
      where: { user_id: BigInt(custVerify.body.data.user.customerId) },
      data: { email: `cust_${RUN_PREFIX}@test.com`, password_hash: adminPasswordHash },
    });
    expect(
      (await request(app).post('/api/v1/admin/auth/login').send({ username: `cust_${RUN_PREFIX}@test.com`, password: adminPassword })).status
    ).toBe(403);
    // Astrologer cannot log into Admin Login API
    await prisma.users.update({
      where: { user_id: astroUser.user_id },
      data: { email: `astro_${RUN_PREFIX}@test.com`, password_hash: adminPasswordHash },
    });
    expect(
      (await request(app).post('/api/v1/admin/auth/login').send({ username: `astro_${RUN_PREFIX}@test.com`, password: adminPassword })).status
    ).toBe(403);
    // Admin cannot log into Astrologer Login API
    expect(
      (await request(app).post('/api/v1/astrologer/auth/login').send({ mobileNumber: adminPhone.mobileNumber, countryCode: '+91' })).status
    ).toBe(404);
  }, 60000);
});
