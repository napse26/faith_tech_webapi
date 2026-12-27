import { prisma } from '../../src/config/database';
import {
  buildSupabaseStorageUri,
  parseSupabaseStorageUri,
  StorageNotConfiguredError,
  supabaseStorageService,
} from '../../src/common/storage/supabase-storage.service';
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  maskUpiId,
} from '../../src/modules/astrologers/kyc-masking.util';
import { adminKycService } from '../../src/modules/astrologers/admin-kyc.service';
import { adminAuditService } from '../../src/modules/audit/admin-audit.service';

describe('T-0101: Private Supabase Storage, Masked Aadhaar Guard & Audited Signed-URL Viewer', () => {
  const mockReq = {
    user: { userId: 1n, mobileNumber: '+919999999999' },
    ip: '127.0.0.1',
    headers: { 'user-agent': 'jest-test' },
  } as any;

  afterEach(() => {
    jest.restoreAllMocks();
    delete process.env.SUPABASE_URL;
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
  });

  it('masks PAN, Aadhaar (XXXX-XXXX-last4), bank account, and UPI cleanly', () => {
    expect(maskPan('ABCDE1234F')).toBe('ABXXXX234F');
    expect(maskAadhaar('123456789012')).toBe('XXXX-XXXX-9012');
    expect(maskAadhaar('XXXX-XXXX-4321')).toBe('XXXX-XXXX-4321');
    expect(maskBankAccount('123456789012')).toBe('XXXXXXXX9012');
    expect(maskUpiId('sharma@oksbi')).toBe('sh***@oksbi');
  });

  it('parses supabase:// URIs and fails closed with 503 when storage credentials are missing', async () => {
    const uri = buildSupabaseStorageUri('kyc-documents', 'astrologers/10/cheque.png');
    expect(uri).toBe('supabase://kyc-documents/astrologers/10/cheque.png');
    expect(parseSupabaseStorageUri(uri)).toEqual({
      bucket: 'kyc-documents',
      objectKey: 'astrologers/10/cheque.png',
    });

    await expect(
      supabaseStorageService.createSignedUrl({
        bucket: 'kyc-documents',
        objectKey: 'astrologers/10/cheque.png',
      })
    ).rejects.toThrow(StorageNotConfiguredError);
  });

  it('getSignedDocumentUrl returns short-lived Supabase signed URL and records kyc.document_viewed audit log', async () => {
    jest.spyOn(prisma.astrologer_documents, 'findFirst').mockResolvedValue({
      document_id: 'doc-uuid-1',
      astrologer_id: 22n,
      document_type: 'PAN',
      document_name: 'pan_card.pdf',
      file_url: 'supabase://kyc-documents/astrologers/22/pan.pdf',
      mime_type: 'application/pdf',
    } as any);

    const signSpy = jest
      .spyOn(supabaseStorageService, 'createSignedUrl')
      .mockResolvedValue({
        signedUrl: 'https://proj.supabase.co/storage/v1/object/sign/kyc-documents/pan.pdf?token=abc',
        expiresInSeconds: 120,
      });

    const auditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    const res = await adminKycService.getSignedDocumentUrl(mockReq, 22n, 'doc-uuid-1');

    expect(signSpy).toHaveBeenCalledWith({
      bucket: 'kyc-documents',
      objectKey: 'astrologers/22/pan.pdf',
      expiresInSeconds: 120,
    });
    expect(res.storageProvider).toBe('SUPABASE_PRIVATE');
    expect(res.expiresInSeconds).toBe(120);
    expect(auditSpy).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({
        module: 'kyc',
        action: 'kyc.document_viewed',
        entityId: 'doc-uuid-1',
      })
    );
  });

  it('getUnmaskedKyc returns masked-only Aadhaar (never raw) and records kyc.unmasked_viewed audit log', async () => {
    jest.spyOn(prisma.astrologer_kyc, 'findFirst').mockResolvedValue({
      astrologer_kyc_id: 88n,
      astrologer_id: 22n,
      pan_number: 'ABCDE1234F',
      pan_verification_status: 'PENDING',
      aadhaar_number: '999988887777',
      aadhaar_masked: null,
      account_holder_name: 'Pandit Sharma',
      account_number: '112233445566',
      bank_name: 'SBI',
      ifsc_code: 'SBIN0001234',
      payout_method: 'BANK_TRANSFER',
      upi_id: 'pandit@sbi',
      cancelled_cheque_name: 'cheque.jpg',
      cancelled_cheque_url: null,
      verification_status: 'PENDING',
      digilocker_verified: false,
    } as any);

    const auditSpy = jest.spyOn(adminAuditService, 'record').mockResolvedValue(undefined as any);

    const res = await adminKycService.getUnmaskedKyc(mockReq, 22n);

    expect(res.panNumber).toBe('ABCDE1234F');
    expect(res.aadhaarMasked).toBe('XXXX-XXXX-7777');
    expect((res as any).aadhaarNumber).toBeUndefined();
    expect(auditSpy).toHaveBeenCalledWith(
      mockReq,
      expect.objectContaining({
        module: 'kyc',
        action: 'kyc.unmasked_viewed',
        entityId: '88',
      })
    );
  });
});
