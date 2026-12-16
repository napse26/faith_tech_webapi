import { Prisma } from '@prisma/client';
import { consultationBillingService } from '../../src/modules/billing/billing.service';
import {
  activeCalls,
  authorizeRtcChannelParticipant,
  resolveCallSessionId,
} from '../../src/modules/calls/calls.routes';
import { partnerService } from '../../src/modules/partner/partner.service';
import { prisma } from '../../src/config/database';
import { env } from '../../src/config/env';

describe('T-0015: Consultation Billing & Agora RTC Call Participant IDOR Hotfixes (G-09)', () => {
  const origAppId = env.AGORA_APP_ID;
  const origAppCert = env.AGORA_APP_CERTIFICATE;

  beforeEach(() => {
    activeCalls.clear();
  });

  afterEach(() => {
    activeCalls.clear();
    jest.restoreAllMocks();
    (env as any).AGORA_APP_ID = origAppId;
    (env as any).AGORA_APP_CERTIFICATE = origAppCert;
  });

  describe('Consultation Billing Participant Ownership', () => {
    const sampleBillingSession = {
      session_id: 'sess-100',
      consultation_type: 'AUDIO',
      customer_user_id: 101n,
      astrologer_id: 50n,
      rate_per_minute: new Prisma.Decimal('20.00'),
      status: 'ACTIVE',
      total_paused_seconds: 0,
      billing_paused_at: null,
      billing_started_at: new Date(),
      created_at: new Date(),
      ended_at: null,
      billable_seconds: 0,
      billable_minutes: 0,
      total_charge: null,
      hold_reference: null,
      astrologers: { user_id: 202n }
    };

    it('allows customer, assigned astrologer, and ADMIN_ACCESS to read billing summary', async () => {
      jest
        .spyOn(prisma.consultation_billing_sessions, 'findUnique')
        .mockResolvedValue(sampleBillingSession as any);

      const asCustomer = await consultationBillingService.getBillingSummary('sess-100', {
        userId: 101n,
        tokenType: 'CUSTOMER_ACCESS'
      });
      const asAstro = await consultationBillingService.getBillingSummary('sess-100', {
        userId: 202n,
        tokenType: 'ASTROLOGER_ACCESS'
      });
      const asAdmin = await consultationBillingService.getBillingSummary('sess-100', {
        userId: 999n,
        tokenType: 'ADMIN_ACCESS'
      });

      expect(asCustomer.session_id).toBe('sess-100');
      expect(asAstro.session_id).toBe('sess-100');
      expect(asAdmin.session_id).toBe('sess-100');
    });

    it('rejects unrelated third-party user (403 BILLING_ACCESS_DENIED) on pause, resume, stop, summary, and entries', async () => {
      jest
        .spyOn(prisma.consultation_billing_sessions, 'findUnique')
        .mockResolvedValue(sampleBillingSession as any);

      const attacker = { userId: 777n, tokenType: 'CUSTOMER_ACCESS' as const };

      await expect(
        consultationBillingService.getBillingSummary('sess-100', attacker)
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'BILLING_ACCESS_DENIED' });

      await expect(
        consultationBillingService.getBillingEntries('sess-100', attacker)
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'BILLING_ACCESS_DENIED' });

      await expect(
        consultationBillingService.pauseBilling('sess-100', attacker)
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'BILLING_ACCESS_DENIED' });

      await expect(
        consultationBillingService.resumeBilling('sess-100', attacker)
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'BILLING_ACCESS_DENIED' });

      await expect(
        consultationBillingService.stopBilling('sess-100', attacker, { reason: 'IDOR attempt' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'BILLING_ACCESS_DENIED' });
    });
  });

  describe('Call Signaling & Agora RTC Token Channel Authorization', () => {
    it('extracts sessionId from explicit sessionId or consultation_<id> channelName and rejects arbitrary channel names', async () => {
      expect(resolveCallSessionId({ sessionId: 'call-1' })).toBe('call-1');
      expect(resolveCallSessionId({ channelName: 'consultation_call-1' })).toBe('call-1');
      expect(resolveCallSessionId({ channelName: 'arbitrary_room_123' })).toBeNull();

      await expect(
        authorizeRtcChannelParticipant({
          userId: 101n,
          channelName: 'arbitrary_room_123'
        })
      ).rejects.toMatchObject({
        statusCode: 400,
        errorCode: 'MISSING_CALL_SESSION_ID'
      });
    });

    it('allows verified customer and assigned astrologer for activeCalls RTC token and blocks eavesdroppers with 403', async () => {
      activeCalls.set('call-abc', {
        sessionId: 'call-abc',
        channelName: 'consultation_call-abc',
        mode: 'AUDIO',
        customerUserId: '101',
        customerName: 'Devotee',
        astrologerId: '50',
        ratePerMinute: 25,
        status: 'ACTIVE',
        expiresAt: new Date(Date.now() + 60000).toISOString()
      });

      const custAuth = await authorizeRtcChannelParticipant({
        userId: 101n,
        sessionId: 'call-abc'
      });
      expect(custAuth).toEqual({
        sessionId: 'call-abc',
        channelName: 'consultation_call-abc',
        role: 'CUSTOMER'
      });

      jest.spyOn(prisma.astrologers, 'findUnique').mockImplementation((async ({ where }: any) => {
        if (where.user_id === 202n) return { astrologer_id: 50n };
        if (where.user_id === 888n) return { astrologer_id: 99n };
        return null;
      }) as any);

      const astroAuth = await authorizeRtcChannelParticipant({
        userId: 202n,
        channelName: 'consultation_call-abc'
      });
      expect(astroAuth).toEqual({
        sessionId: 'call-abc',
        channelName: 'consultation_call-abc',
        role: 'ASTROLOGER'
      });

      // Third-party customer eavesdropper
      await expect(
        authorizeRtcChannelParticipant({ userId: 777n, sessionId: 'call-abc' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'CALL_ACCESS_DENIED' });

      // Third-party astrologer eavesdropper
      await expect(
        authorizeRtcChannelParticipant({ userId: 888n, sessionId: 'call-abc' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'CALL_ACCESS_DENIED' });
    });

    it('enforces assigned astrologer ownership on partnerService.issueRtcToken, acceptCallSession, and endCallSession', async () => {
      (env as any).AGORA_APP_ID = 'agora_test_app_id';
      (env as any).AGORA_APP_CERTIFICATE = 'agora_test_cert';

      activeCalls.set('call-partner-1', {
        sessionId: 'call-partner-1',
        channelName: 'consultation_call-partner-1',
        mode: 'VIDEO',
        customerUserId: '101',
        customerName: 'Devotee',
        astrologerId: '50',
        ratePerMinute: 40,
        status: 'RINGING',
        expiresAt: new Date(Date.now() + 60000).toISOString()
      });

      jest.spyOn(prisma.astrologers, 'findUnique').mockImplementation((async ({ where }: any) => {
        if (where.user_id === 202n) return { astrologer_id: 50n, video_rate: new Prisma.Decimal('40') };
        if (where.user_id === 888n) return { astrologer_id: 99n, video_rate: new Prisma.Decimal('40') };
        return null;
      }) as any);

      // Customer cannot call partner issueRtcToken
      await expect(
        partnerService.issueRtcToken(101n, { sessionId: 'call-partner-1' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'CALL_ACCESS_DENIED' });

      // Wrong astrologer cannot accept or end another astrologer's call
      await expect(
        partnerService.acceptCallSession(888n, 'call-partner-1', { mode: 'VIDEO' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'CALL_ACCESS_DENIED' });

      await expect(
        partnerService.endCallSession(888n, 'call-partner-1', { reason: 'Hijack' })
      ).rejects.toMatchObject({ statusCode: 403, errorCode: 'CALL_ACCESS_DENIED' });

      // Assigned astrologer succeeds
      const rtc = await partnerService.issueRtcToken(202n, { sessionId: 'call-partner-1' });
      expect(rtc.channelName).toBe('consultation_call-partner-1');
    });
  });
});
