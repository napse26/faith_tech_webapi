import { Request } from 'express';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/app-error';
import {
  parseSupabaseStorageUri,
  supabaseStorageService,
} from '../../common/storage/supabase-storage.service';
import { adminAuditService } from '../audit/admin-audit.service';
import { maskAadhaar } from './kyc-masking.util';

export class AdminKycService {
  async getSignedDocumentUrl(
    req: Request,
    astrologerId: bigint,
    docId: string
  ): Promise<{
    documentId: string;
    astrologerId: string;
    documentType: string;
    documentName: string;
    mimeType: string | null;
    storageProvider: 'SUPABASE_PRIVATE' | 'LEGACY_LOCAL' | 'EXTERNAL';
    signedUrl: string;
    expiresInSeconds: number;
  }> {
    const doc = await prisma.astrologer_documents.findFirst({
      where: {
        document_id: docId,
        astrologer_id: astrologerId,
      },
    });

    if (!doc) {
      throw new NotFoundError('Astrologer document not found.', 'DOCUMENT_NOT_FOUND');
    }

    const parsed = parseSupabaseStorageUri(doc.file_url);
    let signedUrl = doc.file_url;
    let expiresInSeconds = 120;
    let storageProvider: 'SUPABASE_PRIVATE' | 'LEGACY_LOCAL' | 'EXTERNAL' = 'EXTERNAL';

    if (parsed) {
      const signed = await supabaseStorageService.createSignedUrl({
        bucket: parsed.bucket,
        objectKey: parsed.objectKey,
        expiresInSeconds: 120,
      });
      signedUrl = signed.signedUrl;
      expiresInSeconds = signed.expiresInSeconds;
      storageProvider = 'SUPABASE_PRIVATE';
    } else if (doc.file_url.startsWith('/uploads/')) {
      storageProvider = 'LEGACY_LOCAL';
      expiresInSeconds = 0;
    }

    await adminAuditService.record(req, {
      module: 'kyc',
      action: 'kyc.document_viewed',
      entityType: 'astrologer_document',
      entityId: doc.document_id,
      metadata: {
        astrologerId: astrologerId.toString(),
        documentType: doc.document_type,
        storageProvider,
        expiresInSeconds,
      },
    });

    return {
      documentId: doc.document_id,
      astrologerId: astrologerId.toString(),
      documentType: doc.document_type,
      documentName: doc.document_name,
      mimeType: doc.mime_type,
      storageProvider,
      signedUrl,
      expiresInSeconds,
    };
  }

  async getUnmaskedKyc(req: Request, astrologerId: bigint) {
    const kyc = await prisma.astrologer_kyc.findFirst({
      where: { astrologer_id: astrologerId },
      orderBy: { created_on: 'desc' },
    });

    if (!kyc) {
      throw new NotFoundError('KYC record not found for astrologer.', 'KYC_NOT_FOUND');
    }

    let cancelledChequeSignedUrl: string | null = kyc.cancelled_cheque_url;
    if (kyc.cancelled_cheque_url) {
      const parsed = parseSupabaseStorageUri(kyc.cancelled_cheque_url);
      if (parsed) {
        const signed = await supabaseStorageService.createSignedUrl({
          bucket: parsed.bucket,
          objectKey: parsed.objectKey,
          expiresInSeconds: 120,
        });
        cancelledChequeSignedUrl = signed.signedUrl;
      }
    }

    // Never expose raw Aadhaar (B-0007): always return masked-only format
    const aadhaarMasked = maskAadhaar(kyc.aadhaar_masked || kyc.aadhaar_number);

    await adminAuditService.record(req, {
      module: 'kyc',
      action: 'kyc.unmasked_viewed',
      entityType: 'astrologer_kyc',
      entityId: kyc.astrologer_kyc_id.toString(),
      metadata: {
        astrologerId: astrologerId.toString(),
        fieldsViewed: ['pan_number', 'account_number', 'ifsc_code', 'upi_id'],
      },
    });

    return {
      kycId: kyc.astrologer_kyc_id.toString(),
      astrologerId: astrologerId.toString(),
      panNumber: kyc.pan_number,
      panVerificationStatus: kyc.pan_verification_status,
      aadhaarMasked,
      accountHolderName: kyc.account_holder_name,
      accountNumber: kyc.account_number,
      bankName: kyc.bank_name,
      ifscCode: kyc.ifsc_code,
      payoutMethod: kyc.payout_method,
      upiId: kyc.upi_id,
      cancelledChequeName: kyc.cancelled_cheque_name,
      cancelledChequeSignedUrl,
      verificationStatus: kyc.verification_status,
      digilockerVerified: Boolean(kyc.digilocker_verified),
    };
  }
}

export const adminKycService = new AdminKycService();
