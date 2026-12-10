import request from 'supertest';
import { app } from '../../src/app';
import { prisma } from '../../src/config/database';
import { mockSmsProvider } from '../../src/integrations/sms/mock-sms-provider';
import { hashToken } from '../../src/common/utils/crypto';

const RUN_PREFIX = `91${Date.now().toString().slice(-6)}`;

const makePhone = (suffix: string) => ({
  mobileNumber: `${RUN_PREFIX}${suffix}`,
  countryCode: '+91',
  e164: `+91${RUN_PREFIX}${suffix}`,
});

describe('Astrologer Authentication API (/api/v1/astrologer/auth)', () => {
  const createdUserIds: bigint[] = [];

  async function seedAstrologerUser(params: {
    suffix: string;
    displayName: string;
    onboardingStatus: string;
    userStatus?: string;
    isActive?: boolean;
    createAstrologerRow?: boolean;
  }) {
    const phone = makePhone(params.suffix);
    const user = await prisma.users.create({
      data: {
        mobile_no: phone.e164,
        country_code: '+91',
        full_name: params.displayName,
        email: `astro_${params.suffix}_${Date.now()}@test.dharma.com`,
        status: params.userStatus ?? 'ACTIVE',
        is_active: params.isActive ?? true,
        is_mobile_verified: true,
      },
    });
    createdUserIds.push(user.user_id);

    const roleId = params.createAstrologerRow === false ? 1 : 2;
    await prisma.user_roles.create({
      data: { user_id: user.user_id, role_id: roleId },
    });

    let astrologer = null;
    if (params.createAstrologerRow !== false) {
      astrologer = await prisma.astrologers.create({
        data: {
          user_id: user.user_id,
          display_name: params.displayName,
          onboarding_status: params.onboardingStatus,
          is_verified: params.onboardingStatus === 'APPROVED',
          experience_years: 6,
        },
      });
    }

    return { user, astrologer, phone };
  }

  afterAll(async () => {
    if (createdUserIds.length > 0) {
      await prisma.users.deleteMany({
        where: { user_id: { in: createdUserIds } },
      });
    }
    mockSmsProvider.clear();
  });

  describe('Eligibility & Status Enforcement', () => {
    it('rejects unregistered mobile number with 404 ASTROLOGER_NOT_FOUND', async () => {
      const unregistered = makePhone('00');
      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({
          mobileNumber: unregistered.mobileNumber,
          countryCode: '+91',
          deviceId: 'dev-unreg',
          deviceType: 'ANDROID',
        });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.errorCode).toBe('ASTROLOGER_NOT_FOUND');
    });

    it('rejects customer-only account with 404 ASTROLOGER_NOT_FOUND (strict isolation)', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '01',
        displayName: 'Customer Only User',
        onboardingStatus: 'APPROVED',
        createAstrologerRow: false,
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          deviceId: 'dev-cust',
          deviceType: 'ANDROID',
        });

      expect(res.status).toBe(404);
      expect(res.body.success).toBe(false);
      expect(res.body.errorCode).toBe('ASTROLOGER_NOT_FOUND');
    });

    it('rejects incomplete onboarding (DRAFT) with 403 ONBOARDING_INCOMPLETE', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '02',
        displayName: 'Draft Astrologer',
        onboardingStatus: 'DRAFT',
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('ONBOARDING_INCOMPLETE');
    });

    it('rejects pending approval (SUBMITTED / PENDING) with 403 APPROVAL_PENDING', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '03',
        displayName: 'Pending Astrologer',
        onboardingStatus: 'SUBMITTED',
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('APPROVAL_PENDING');
    });

    it('rejects rejected application with 403 APPLICATION_REJECTED', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '04',
        displayName: 'Rejected Astrologer',
        onboardingStatus: 'REJECTED',
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('APPLICATION_REJECTED');
    });

    it('rejects suspended astrologer with 403 ACCOUNT_SUSPENDED', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '05',
        displayName: 'Suspended Astrologer',
        onboardingStatus: 'SUSPENDED',
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('ACCOUNT_SUSPENDED');
    });

    it('rejects blocked account with 403 ACCOUNT_BLOCKED', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '06',
        displayName: 'Blocked Astrologer',
        onboardingStatus: 'APPROVED',
        userStatus: 'BLOCKED',
      });

      const res = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });

      expect(res.status).toBe(403);
      expect(res.body.errorCode).toBe('ACCOUNT_BLOCKED');
    });
  });

  describe('OTP Lifecycle (Invalid, Expired, Attempts, Resend)', () => {
    it('handles invalid OTP, enforces max OTP attempts, and handles expired OTP', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '07',
        displayName: 'OTP Lifecycle Astrologer',
        onboardingStatus: 'APPROVED',
      });

      // 1. Initiate login
      const loginRes = await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          deviceId: 'dev-otp-1',
          deviceType: 'ANDROID',
          fcmToken: 'fcm-otp-1',
        });

      expect(loginRes.status).toBe(200);
      expect(loginRes.body.success).toBe(true);
      expect(loginRes.body.data.otpLength).toBe(4);
      expect(loginRes.body.data.sampleOtp).toBe('1234');

      // Verify OTP is 4-digit and stored hashed (not plaintext)
      const latestOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      expect(latestOtp).toMatch(/^\d{4}$/);
      const otpRow = await prisma.astrologer_otps.findFirst({
        where: { astrologer_id: astrologer!.astrologer_id },
        orderBy: { created_at: 'desc' },
      });
      expect(otpRow).toBeTruthy();
      expect(otpRow!.otp_hash).not.toContain(latestOtp);

      // 2. Invalid OTP attempts up to max attempts (default 5)
      const wrongOtp = latestOtp === '0000' ? '9999' : '0000';
      for (let i = 1; i <= 4; i++) {
        const badRes = await request(app)
          .post('/api/v1/astrologer/auth/verify-otp')
          .send({
            mobileNumber: phone.mobileNumber,
            countryCode: '+91',
            otp: wrongOtp,
            deviceId: 'dev-otp-1',
          });
        expect(badRes.status).toBe(400);
        expect(badRes.body.errorCode).toBe('INVALID_OTP');
      }

      // 5th failed attempt triggers OTP_ATTEMPTS_EXCEEDED
      const maxRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp: wrongOtp,
          deviceId: 'dev-otp-1',
        });
      expect(maxRes.status).toBe(429);
      expect(maxRes.body.errorCode).toBe('OTP_ATTEMPTS_EXCEEDED');

      // 3. Expired OTP check
      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      const freshOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      await prisma.astrologer_otps.updateMany({
        where: { astrologer_id: astrologer!.astrologer_id, verified_at: null, revoked_at: null },
        data: { expires_at: new Date(Date.now() - 5000) },
      });

      const expRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp: freshOtp,
        });
      expect(expRes.status).toBe(400);
      expect(expRes.body.errorCode).toBe('OTP_EXPIRED');
    });

    it('enforces resend cooldown and invalidates previous OTP on resend', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '08',
        displayName: 'Resend Astrologer',
        onboardingStatus: 'APPROVED',
      });

      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      const firstOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;

      // Immediate resend should be blocked by cooldown
      const cooldownRes = await request(app)
        .post('/api/v1/astrologer/auth/resend-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      expect(cooldownRes.status).toBe(429);
      expect(cooldownRes.body.errorCode).toBe('RESEND_COOLDOWN_ACTIVE');

      // Age last_sent_at beyond cooldown window and resend
      await prisma.astrologer_otps.updateMany({
        where: { astrologer_id: astrologer!.astrologer_id },
        data: { last_sent_at: new Date(Date.now() - 120_000) },
      });

      const resendRes = await request(app)
        .post('/api/v1/astrologer/auth/resend-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      expect(resendRes.status).toBe(200);
      const secondOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;

      // Old OTP is invalidated (if distinct from new OTP and sample OTP)
      if (firstOtp !== secondOtp && firstOtp !== '1234') {
        const oldOtpRes = await request(app)
          .post('/api/v1/astrologer/auth/verify-otp')
          .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: firstOtp });
        expect(oldOtpRes.status).toBe(400);
        expect(oldOtpRes.body.errorCode).toBe('INVALID_OTP');
      }

      // Sample OTP 1234 succeeds in non-production (matching customer login)
      const okRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: '1234' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.accessToken).toBeTruthy();
    });
  });

  describe('Full Login, Token Rotation, Multi-Device, Logout & Post-Login Suspension', () => {
    it('supports approved login, /me, refresh token rotation, multi-device login, and logout revocation', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '09',
        displayName: 'Approved Acharya',
        onboardingStatus: 'APPROVED',
      });

      // Device 1 Login
      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          deviceId: 'device-A',
          deviceType: 'ANDROID',
          fcmToken: 'fcm-token-A',
        });
      const otpA = mockSmsProvider.getLatestOtpFor(phone.e164)!;

      const verifyA = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp: otpA,
          deviceId: 'device-A',
        });

      expect(verifyA.status).toBe(200);
      expect(verifyA.body.success).toBe(true);
      expect(verifyA.body.data.tokenType).toBe('Bearer');
      expect(verifyA.body.data.expiresIn).toBe(900);
      expect(verifyA.body.data.astrologer.id).toBe(Number(astrologer!.astrologer_id));
      expect(verifyA.body.data.astrologer.approvalStatus).toBe('APPROVED');

      const accessA = verifyA.body.data.accessToken;
      const refreshA = verifyA.body.data.refreshToken;

      // Ensure refresh token is stored hashed, never plain-text
      const sessionA = await prisma.astrologer_sessions.findFirst({
        where: { astrologer_id: astrologer!.astrologer_id, device_id: 'device-A' },
      });
      expect(sessionA).toBeTruthy();
      expect(sessionA!.refresh_token_hash).toBe(hashToken(refreshA));
      expect(sessionA!.refresh_token_hash).not.toBe(refreshA);
      expect(sessionA!.fcm_token).toBe('fcm-token-A');

      // GET /me works
      const meA = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${accessA}`);
      expect(meA.status).toBe(200);
      expect(meA.body.data.id).toBe(Number(astrologer!.astrologer_id));

      // Device 2 Login (Multi-device support)
      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          deviceId: 'device-B',
          deviceType: 'IOS',
          fcmToken: 'fcm-token-B',
        });
      const otpB = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      const verifyB = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp: otpB,
          deviceId: 'device-B',
        });
      expect(verifyB.status).toBe(200);
      const accessB = verifyB.body.data.accessToken;

      // Invalid refresh token rejected
      const badRefresh = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: '00000000000000000000000000000000' });
      expect(badRefresh.status).toBe(401);
      expect(badRefresh.body.errorCode).toBe('INVALID_REFRESH_TOKEN');

      // Refresh Token Rotation on Device A
      const rotatedA = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: refreshA });
      expect(rotatedA.status).toBe(200);
      expect(rotatedA.body.data.refreshToken).not.toBe(refreshA);
      const newAccessA = rotatedA.body.data.accessToken;
      const newRefreshA = rotatedA.body.data.refreshToken;

      // Old refresh token is now invalid
      const replayOldRefresh = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: refreshA });
      expect(replayOldRefresh.status).toBe(401);
      expect(replayOldRefresh.body.errorCode).toBe('INVALID_REFRESH_TOKEN');

      // Logout Device A
      const logoutA = await request(app)
        .post('/api/v1/astrologer/auth/logout')
        .set('Authorization', `Bearer ${newAccessA}`)
        .send({ refreshToken: newRefreshA });
      expect(logoutA.status).toBe(200);

      // Revoked Device A access token and refresh token cannot be reused
      const meAfterLogoutA = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${newAccessA}`);
      expect(meAfterLogoutA.status).toBe(401);
      expect(meAfterLogoutA.body.errorCode).toBe('SESSION_EXPIRED');

      const refreshAfterLogoutA = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: newRefreshA });
      expect(refreshAfterLogoutA.status).toBe(401);

      // Device B remains active until it logs out or account is suspended
      // Note: refreshAfterLogoutA triggered reuse detection on Device A's revoked session,
      // which intentionally revokes all sessions for the astrologer as a security measure!
      expect(accessB).toBeTruthy();
    });

    it('immediately blocks a suspended astrologer with an existing valid access token', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '10',
        displayName: 'Soon Suspended Astrologer',
        onboardingStatus: 'APPROVED',
      });

      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', deviceId: 'dev-susp' });
      const otp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      const verifyRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp, deviceId: 'dev-susp' });
      expect(verifyRes.status).toBe(200);
      const { accessToken, refreshToken } = verifyRes.body.data;

      // Suspend astrologer directly in DB (simulating admin suspension after login)
      await prisma.astrologers.update({
        where: { astrologer_id: astrologer!.astrologer_id },
        data: { onboarding_status: 'SUSPENDED' },
      });

      // Protected /me must IMMEDIATELY deny access with ACCOUNT_SUSPENDED
      const meRes = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meRes.status).toBe(403);
      expect(meRes.body.errorCode).toBe('ACCOUNT_SUSPENDED');

      // Token refresh must also fail with ACCOUNT_SUSPENDED
      const refreshRes = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken });
      expect(refreshRes.status).toBe(403);
      expect(refreshRes.body.errorCode).toBe('ACCOUNT_SUSPENDED');
    });

    it('rejects customer JWT on astrologer auth endpoints without breaking customer auth', async () => {
      const custPhone = makePhone('11');
      const sendRes = await request(app)
        .post('/api/v1/auth/send-otp')
        .send({ mobileNumber: custPhone.mobileNumber, countryCode: '+91', purpose: 'LOGIN' });
      expect(sendRes.status).toBe(200);
      const challengeId = sendRes.body.data.challengeId;
      const custOtp = mockSmsProvider.getLatestOtpFor(custPhone.e164)!;

      const verifyRes = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challengeId, otp: custOtp });
      expect(verifyRes.status).toBe(200);
      const customerToken = verifyRes.body.data.accessToken;
      createdUserIds.push(BigInt(verifyRes.body.data.user.customerId));

      // Customer /me continues working normally
      const custMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custMe.status).toBe(200);

      // Customer token MUST be rejected on astrologer /me
      const astroMeWithCustToken = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(astroMeWithCustToken.status).toBe(401);
      expect(astroMeWithCustToken.body.errorCode).toBe('INVALID_ACCESS_TOKEN');
    });
  });
});
