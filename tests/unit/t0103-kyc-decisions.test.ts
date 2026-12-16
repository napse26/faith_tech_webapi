import { prisma } from '../../src/config/database';
import { ConflictError } from '../../src/common/errors/app-error';
import {
  verifyDocumentDecisionSchema,
  verifyKycDecisionSchema,
} from '../../src/modules/astrologers/admin-kyc.schemas';
import { adminKycService } from '../../src/modules/astrologers/admin-kyc.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0103: Granular KYC/Document/Qualification Verify, State Machine & Notifications', () => {
  const mockReq = {
    user: { userId: 1n, mobileNumber: '+919999999999' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'jest-test' },
  } as any;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('schemas require rejectionReason when rejecting a document or KYC record', () => {
    expect(verifyDocumentDecisionSchema.safeParse({ status: 'REJECTED' }).success).toBe(false);
    expect(
      verifyDocumentDecisionSchema.safeParse({
        status: 'REJECTED',
        rejectionReason: 'Blurry PAN photo',
      }).success
    ).toBe(true);
    expect(
      verifyKycDecisionSchema.safeParse({ target: 'PAN', status: 'REJECTED' }).success
    ).toBe(false);
  });

  it('verifyDocument updates status, sends partner_notifications, and records admin_audit_logs', async () => {
    jest.spyOn(prisma.astrologer_documents, 'findFirst').mockResolvedValue({
      document_id: 'doc-1',
      astrologer_id: 10n,
      document_type: 'PAN',
      verification_status: 'PENDING_REVIEW',
      rejection_reason: null,
    } as any);

    const notifCreateMock = jest.fn().mockResolvedValue({});
    const auditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        astrologer_documents: {
          update: jest.fn().mockResolvedValue({
            document_id: 'doc-1',
            document_type: 'PAN',
            verification_status: 'REJECTED',
            rejection_reason: 'Name mismatch',
            verified_at: new Date(),
          }),
        },
        partner_notifications: { create: notifCreateMock },
      })
    );

    const res = await adminKycService.verifyDocument(mockReq, 10n, 'doc-1', {
      status: 'REJECTED',
      rejectionReason: 'Name mismatch',
    });

    expect(res.verificationStatus).toBe('REJECTED');
    expect(notifCreateMock).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          astrologer_id: 10n,
          category: 'KYC',
        }),
      })
    );
    expect(auditSpy).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({ action: 'kyc.document_rejected' }),
      expect.anything()
    );
  });

  it('verifyKycRecord blocks OVERALL VERIFIED when mandatory docs are incomplete and approves when complete', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValueOnce({
      astrologer_id: 10n,
      astrologer_kyc: [{ astrologer_kyc_id: 5n, verification_status: 'PENDING' }],
      astrologer_documents: [
        { document_type: 'PAN', verification_status: 'VERIFIED' },
      ],
    } as any);

    await expect(
      adminKycService.verifyKycRecord(mockReq, 10n, {
        target: 'OVERALL',
        status: 'VERIFIED',
      })
    ).rejects.toThrow(ConflictError);

    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValueOnce({
      astrologer_id: 10n,
      astrologer_kyc: [
        {
          astrologer_kyc_id: 5n,
          verification_status: 'PENDING',
          pan_verification_status: 'VERIFIED',
        },
      ],
      astrologer_documents: [
        { document_type: 'ID_PROOF', verification_status: 'VERIFIED' },
        { document_type: 'PAN', verification_status: 'VERIFIED' },
        { document_type: 'CANCELLED_CHEQUE', verification_status: 'VERIFIED' },
        { document_type: 'SELFIE', verification_status: 'VERIFIED' },
      ],
    } as any);

    const notifCreateMock = jest.fn().mockResolvedValue({});
    const auditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        astrologer_kyc: {
          update: jest.fn().mockResolvedValue({
            astrologer_kyc_id: 5n,
            verification_status: 'VERIFIED',
            pan_verification_status: 'VERIFIED',
            pan_rejection_reason: null,
          }),
        },
        partner_notifications: { create: notifCreateMock },
      })
    );

    const verified = await adminKycService.verifyKycRecord(mockReq, 10n, {
      target: 'OVERALL',
      status: 'VERIFIED',
    });
    expect(verified.verificationStatus).toBe('VERIFIED');
    expect(auditSpy).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({ action: 'kyc.record_verified' }),
      expect.anything()
    );
  });

  it('approveGoLive enforces VERIFIED KYC and all mandatory docs, then sets SELECTED + notifies', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValueOnce({
      astrologer_id: 10n,
      onboarding_status: 'APPROVED',
      astrologer_kyc: [{ verification_status: 'PENDING' }],
      astrologer_documents: [],
    } as any);

    await expect(adminKycService.approveGoLive(mockReq, 10n)).rejects.toThrow(
      ConflictError
    );

    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValueOnce({
      astrologer_id: 10n,
      onboarding_status: 'APPROVED',
      astrologer_kyc: [{ verification_status: 'VERIFIED' }],
      astrologer_documents: [
        { document_type: 'ID_PROOF', verification_status: 'VERIFIED' },
        { document_type: 'PAN', verification_status: 'VERIFIED' },
        { document_type: 'BANK_PROOF', verification_status: 'VERIFIED' },
        { document_type: 'SELFIE', verification_status: 'VERIFIED' },
      ],
    } as any);

    const astroUpdateMock = jest.fn().mockResolvedValue({});
    const notifCreateMock = jest.fn().mockResolvedValue({});
    const auditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);
    jest.spyOn(prisma, '$transaction').mockImplementation(async (cb: any) =>
      cb({
        astrologers: { update: astroUpdateMock },
        partner_notifications: { create: notifCreateMock },
      })
    );

    const res = await adminKycService.approveGoLive(mockReq, 10n);
    expect(res.onboardingStatus).toBe('SELECTED');
    expect(notifCreateMock).toHaveBeenCalledTimes(1);
    expect(auditSpy).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({ action: 'kyc.go_live_approved' }),
      expect.anything()
    );
  });
});
