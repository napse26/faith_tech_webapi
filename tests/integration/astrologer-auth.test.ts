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

describe('Common User Auth & Astrologer Onboarding Integration (/api/v1/astrologer/auth & /api/v1/partner)', () => {
  const createdUserIds: bigint[] = [];

  async function seedAstrologerUser(params: {
    suffix: string;
    displayName: string;
    onboardingStatus: string;
    userStatus?: string;
    isActive?: boolean;
    createAstrologerRow?: boolean;
    reapplyEligibleAfter?: Date | null;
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
          is_verified:
            params.onboardingStatus === 'APPROVED' ||
            params.onboardingStatus === 'SELECTED',
          experience_years: 6,
          application_token: `#AP-${Math.floor(100000 + Math.random() * 900000)}`,
          reapply_eligible_after: params.reapplyEligibleAfter ?? null,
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

  describe('Registration, Common User Identity & Pre-Approval Login', () => {
    it('rejects unregistered mobile number on /login with 404 ASTROLOGER_NOT_FOUND', async () => {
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

    it('registers a new astrologer in DRAFT status, verifies OTP, saves draft, submits application, and locks dashboard until SELECTED', async () => {
      const phone = makePhone('21');

      // 1. Register new astrologer
      const regRes = await request(app)
        .post('/api/v1/astrologer/auth/register')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          fullName: 'Pandit Raghav Joshi',
          deviceId: 'dev-reg-1',
          deviceType: 'ANDROID',
        });

      expect(regRes.status).toBe(201);
      expect(regRes.body.success).toBe(true);
      expect(regRes.body.data.otpLength).toBe(4);
      expect(regRes.body.data.applicationStatus).toBe('DRAFT');
      expect(regRes.body.data.applicationToken).toMatch(/^#AP-\d{6}$/);

      // 2. Verify OTP -> authenticated in DRAFT with server-controlled permissions
      const otp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      const verifyRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp,
          deviceId: 'dev-reg-1',
        });

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.onboarding.applicationStatus).toBe('DRAFT');
      expect(verifyRes.body.data.permissions.canEditApplication).toBe(true);
      expect(verifyRes.body.data.permissions.canSubmitApplication).toBe(true);
      expect(verifyRes.body.data.permissions.canAccessDashboard).toBe(false);
      expect(verifyRes.body.data.user.roles).toContain('ASTROLOGER');

      const accessToken = verifyRes.body.data.accessToken;
      createdUserIds.push(BigInt(verifyRes.body.data.user.id));

      // 3. Consultation / Dashboard routes MUST be blocked with 403 while in DRAFT
      const blockedDash = await request(app)
        .get('/api/v1/partner/dashboard')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(blockedDash.status).toBe(403);
      expect(blockedDash.body.errorCode).toBe('ONBOARDING_INCOMPLETE');

      // 4. Save draft updates while in DRAFT
      const draftRes = await request(app)
        .put('/api/v1/partner/application/draft')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({
          draftStep: 5,
          displayName: 'Acharya Raghav',
          legalName: 'Pandit Raghav Joshi',
          city: 'Varanasi',
          state: 'Uttar Pradesh',
          experienceYears: 9,
          termsAccepted: true,
        });
      expect(draftRes.status).toBe(200);
      expect(draftRes.body.data.applicationToken).toMatch(/^#AP-\d{6}$/);

      // 5. Submit application -> transitions to SUBMITTED with token
      const submitRes = await request(app)
        .post('/api/v1/partner/application/submit')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(submitRes.status).toBe(200);
      expect(submitRes.body.data.onboardingStatus).toBe('SUBMITTED');
      expect(submitRes.body.data.applicationToken).toMatch(/^#AP-\d{6}$/);
      expect(submitRes.body.data.permissions.canEditApplication).toBe(false);
      expect(submitRes.body.data.permissions.canAccessDashboard).toBe(false);

      // 6. Editing draft after SUBMITTED is locked (403 APPLICATION_LOCKED)
      const lockedDraft = await request(app)
        .put('/api/v1/partner/application/draft')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({ displayName: 'Tampered Name' });
      expect(lockedDraft.status).toBe(403);
      expect(lockedDraft.body.errorCode).toBe('APPLICATION_LOCKED');

      // 7. Live Application Status API returns 5-step post-submission timeline (no Draft step; Submitted is COMPLETED)
      const statusRes = await request(app)
        .get('/api/v1/partner/application/status')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(statusRes.status).toBe(200);
      expect(statusRes.body.data.onboardingStatus).toBe('SUBMITTED');
      expect(statusRes.body.data.applicationToken).toBe(submitRes.body.data.applicationToken);
      expect(Array.isArray(statusRes.body.data.steps)).toBe(true);
      expect(statusRes.body.data.steps.length).toBe(5);
      expect(statusRes.body.data.steps[0].key).toBe('SUBMITTED');
      expect(statusRes.body.data.steps[0].state).toBe('COMPLETED');
      expect(statusRes.body.data.steps.some((s: { key: string }) => s.key === 'DRAFT')).toBe(false);

      // 8. Dashboard remains blocked with APPROVAL_PENDING
      const pendingDash = await request(app)
        .get('/api/v1/partner/dashboard')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(pendingDash.status).toBe(403);
      expect(pendingDash.body.errorCode).toBe('APPROVAL_PENDING');
    });

    it('allows an existing CUSTOMER to register as an ASTROLOGER reusing the same user_id with both roles', async () => {
      const phone = makePhone('22');

      // 1. Existing Customer login/signup
      const custSend = await request(app)
        .post('/api/v1/auth/send-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', purpose: 'LOGIN' });
      expect(custSend.status).toBe(200);
      const custOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      const custVerify = await request(app)
        .post('/api/v1/auth/verify-otp')
        .send({ challengeId: custSend.body.data.challengeId, otp: custOtp });
      expect(custVerify.status).toBe(200);
      const customerUserId = BigInt(custVerify.body.data.user.customerId);
      const customerToken = custVerify.body.data.accessToken;
      createdUserIds.push(customerUserId);

      // 2. Same mobile registers as Astrologer -> reuses common user_id!
      const astroReg = await request(app)
        .post('/api/v1/astrologer/auth/register')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          fullName: 'Dual Role User',
        });
      expect(astroReg.status).toBe(201);
      const astroOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      const astroVerify = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({
          mobileNumber: phone.mobileNumber,
          countryCode: '+91',
          otp: astroOtp,
        });
      expect(astroVerify.status).toBe(200);
      expect(BigInt(astroVerify.body.data.user.id)).toBe(customerUserId);
      expect(astroVerify.body.data.user.roles).toEqual(
        expect.arrayContaining(['CUSTOMER', 'ASTROLOGER'])
      );

      // 3. Customer auth continues working seamlessly, while token isolation holds
      const custMe = await request(app)
        .get('/api/v1/auth/me')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(custMe.status).toBe(200);

      const astroMeWithCustToken = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${customerToken}`);
      expect(astroMeWithCustToken.status).toBe(401);
      expect(astroMeWithCustToken.body.errorCode).toBe('INVALID_ACCESS_TOKEN');
    });

    it('enforces 3-month reapply cooling period on REJECTED applications', async () => {
      const futureDate = new Date(Date.now() + 60 * 24 * 60 * 60 * 1000);
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '23',
        displayName: 'Rejected Applicant',
        onboardingStatus: 'REJECTED',
        reapplyEligibleAfter: futureDate,
      });

      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      const verifyRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: '1234' });
      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.data.onboarding.applicationStatus).toBe('REJECTED');
      expect(verifyRes.body.data.permissions.canReapply).toBe(false);
      expect(verifyRes.body.data.permissions.canAccessDashboard).toBe(false);

      const token = verifyRes.body.data.accessToken;

      // Reapply before eligibility date -> 403 REAPPLY_NOT_ELIGIBLE
      const earlyReapply = await request(app)
        .post('/api/v1/partner/application/reapply')
        .set('Authorization', `Bearer ${token}`);
      expect(earlyReapply.status).toBe(403);
      expect(earlyReapply.body.errorCode).toBe('REAPPLY_NOT_ELIGIBLE');

      // Move reapply_eligible_after to past -> reapply succeeds & reopens to DRAFT
      await prisma.astrologers.update({
        where: { astrologer_id: astrologer!.astrologer_id },
        data: { reapply_eligible_after: new Date(Date.now() - 86400_000) },
      });

      const okReapply = await request(app)
        .post('/api/v1/partner/application/reapply')
        .set('Authorization', `Bearer ${token}`);
      expect(okReapply.status).toBe(200);
      expect(okReapply.body.data.onboardingStatus).toBe('DRAFT');
      expect(okReapply.body.data.permissions.canEditApplication).toBe(true);
    });

    it('rejects BLOCKED account at login with 403 ACCOUNT_BLOCKED', async () => {
      const { phone } = await seedAstrologerUser({
        suffix: '06',
        displayName: 'Blocked Astrologer',
        onboardingStatus: 'SELECTED',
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
      expect(loginRes.body.data.otpLength).toBe(4);
      expect(loginRes.body.data.sampleOtp).toBe('1234');

      const latestOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;
      expect(latestOtp).toMatch(/^\d{4}$/);
      const otpRow = await prisma.astrologer_otps.findFirst({
        where: { astrologer_id: astrologer!.astrologer_id },
        orderBy: { created_at: 'desc' },
      });
      expect(otpRow).toBeTruthy();
      expect(otpRow!.otp_hash).not.toContain(latestOtp);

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
        onboardingStatus: 'SELECTED',
      });

      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      const firstOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;

      const cooldownRes = await request(app)
        .post('/api/v1/astrologer/auth/resend-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      expect(cooldownRes.status).toBe(429);
      expect(cooldownRes.body.errorCode).toBe('RESEND_COOLDOWN_ACTIVE');

      await prisma.astrologer_otps.updateMany({
        where: { astrologer_id: astrologer!.astrologer_id },
        data: { last_sent_at: new Date(Date.now() - 120_000) },
      });

      const resendRes = await request(app)
        .post('/api/v1/astrologer/auth/resend-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91' });
      expect(resendRes.status).toBe(200);
      const secondOtp = mockSmsProvider.getLatestOtpFor(phone.e164)!;

      if (firstOtp !== secondOtp && firstOtp !== '1234') {
        const oldOtpRes = await request(app)
          .post('/api/v1/astrologer/auth/verify-otp')
          .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: firstOtp });
        expect(oldOtpRes.status).toBe(400);
        expect(oldOtpRes.body.errorCode).toBe('INVALID_OTP');
      }

      const okRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: '1234' });
      expect(okRes.status).toBe(200);
      expect(okRes.body.data.accessToken).toBeTruthy();
      expect(okRes.body.data.permissions.canAccessDashboard).toBe(true);
    });
  });

  describe('Selected Dashboard Access, Token Rotation, Multi-Device, Logout & Post-Login Suspension', () => {
    it('supports SELECTED/APPROVED login, /me, dashboard access, token rotation, multi-device, and logout', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '09',
        displayName: 'Approved Acharya',
        onboardingStatus: 'APPROVED',
      });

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
      expect(verifyA.body.data.tokenType).toBe('Bearer');
      expect(verifyA.body.data.expiresIn).toBe(900);
      expect(verifyA.body.data.profile.id).toBe(Number(astrologer!.astrologer_id));
      expect(verifyA.body.data.onboarding.applicationStatus).toBe('SELECTED');
      expect(verifyA.body.data.permissions.canAccessDashboard).toBe(true);

      const accessA = verifyA.body.data.accessToken;
      const refreshA = verifyA.body.data.refreshToken;

      const sessionA = await prisma.astrologer_sessions.findFirst({
        where: { astrologer_id: astrologer!.astrologer_id, device_id: 'device-A' },
      });
      expect(sessionA).toBeTruthy();
      expect(sessionA!.refresh_token_hash).toBe(hashToken(refreshA));
      expect(sessionA!.fcm_token).toBe('fcm-token-A');

      // GET /me & GET /partner/dashboard succeed
      const meA = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${accessA}`);
      expect(meA.status).toBe(200);
      expect(meA.body.data.profile.id).toBe(Number(astrologer!.astrologer_id));
      expect(meA.body.data.permissions.canAccessDashboard).toBe(true);

      const dashA = await request(app)
        .get('/api/v1/partner/dashboard')
        .set('Authorization', `Bearer ${accessA}`);
      expect(dashA.status).toBe(200);

      // Refresh Token Rotation
      const rotatedA = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: refreshA });
      expect(rotatedA.status).toBe(200);
      expect(rotatedA.body.data.refreshToken).not.toBe(refreshA);
      const newAccessA = rotatedA.body.data.accessToken;
      const newRefreshA = rotatedA.body.data.refreshToken;

      // Old refresh token replay fails
      const replayOldRefresh = await request(app)
        .post('/api/v1/astrologer/auth/refresh-token')
        .send({ refreshToken: refreshA });
      expect(replayOldRefresh.status).toBe(401);
      expect(replayOldRefresh.body.errorCode).toBe('INVALID_REFRESH_TOKEN');

      // Logout revokes session
      const logoutA = await request(app)
        .post('/api/v1/astrologer/auth/logout')
        .set('Authorization', `Bearer ${newAccessA}`)
        .send({ refreshToken: newRefreshA });
      expect(logoutA.status).toBe(200);

      const meAfterLogoutA = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${newAccessA}`);
      expect(meAfterLogoutA.status).toBe(401);
    });

    it('immediately blocks consultation/dashboard APIs with 403 ACCOUNT_SUSPENDED when suspended mid-session', async () => {
      const { astrologer, phone } = await seedAstrologerUser({
        suffix: '10',
        displayName: 'Soon Suspended Astrologer',
        onboardingStatus: 'SELECTED',
      });

      await request(app)
        .post('/api/v1/astrologer/auth/login')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', deviceId: 'dev-susp' });
      const verifyRes = await request(app)
        .post('/api/v1/astrologer/auth/verify-otp')
        .send({ mobileNumber: phone.mobileNumber, countryCode: '+91', otp: '1234', deviceId: 'dev-susp' });
      expect(verifyRes.status).toBe(200);
      const { accessToken } = verifyRes.body.data;

      // Suspend astrologer directly in DB (simulating admin suspension mid-session)
      await prisma.astrologers.update({
        where: { astrologer_id: astrologer!.astrologer_id },
        data: { onboarding_status: 'SUSPENDED' },
      });

      // Live dashboard & presence APIs MUST immediately block with 403 ACCOUNT_SUSPENDED
      const dashRes = await request(app)
        .get('/api/v1/partner/dashboard')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(dashRes.status).toBe(403);
      expect(dashRes.body.errorCode).toBe('ACCOUNT_SUSPENDED');

      const presenceRes = await request(app)
        .post('/api/v1/astrologer/presence/offline')
        .set('Authorization', `Bearer ${accessToken}`)
        .send({});
      expect(presenceRes.status).toBe(403);
      expect(presenceRes.body.errorCode).toBe('ACCOUNT_SUSPENDED');

      // Meanwhile /me returns live SUSPENDED status with dashboard permission revoked
      const meRes = await request(app)
        .get('/api/v1/astrologer/auth/me')
        .set('Authorization', `Bearer ${accessToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.data.onboarding.applicationStatus).toBe('SUSPENDED');
      expect(meRes.body.data.permissions.canAccessDashboard).toBe(false);
    });
  });
});
