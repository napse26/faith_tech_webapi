import { Request } from 'express';
import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/app-error';
import {
  parseSupabaseStorageUri,
  supabaseStorageService,
} from '../../common/storage/supabase-storage.service';
import { adminAuditService } from '../audit/admin-audit.service';
import {
  maskAadhaar,
  maskBankAccount,
  maskPan,
  maskUpiId,
} from './kyc-masking.util';

export type KycSlaStatus = 'ON_TRACK' | 'WARNING' | 'BREACHED';

export function computeKycSla(
  submittedAt: Date,
  nowMs = Date.now()
): { ageHours: number; slaStatus: KycSlaStatus } {
  const ageHours = Math.max(
    0,
    Math.round(((nowMs - submittedAt.getTime()) / 3_600_000) * 10) / 10
  );
  const slaStatus: KycSlaStatus =
    ageHours >= 48 ? 'BREACHED' : ageHours >= 24 ? 'WARNING' : 'ON_TRACK';
  return { ageHours, slaStatus };
}

export function getMissingMandatoryDocTypes(docTypes: string[]): string[] {
  const upper = new Set(docTypes.map((d) => d.toUpperCase()));
  const missing: string[] = [];
  if (!upper.has('ID_PROOF')) missing.push('ID_PROOF');
  if (!upper.has('PAN')) missing.push('PAN');
  if (!upper.has('BANK_PROOF') && !upper.has('CANCELLED_CHEQUE')) {
    missing.push('BANK_PROOF');
  }
  if (!upper.has('SELFIE')) missing.push('SELFIE');
  return missing;
}

export class AdminKycService {
  async listKycQueue(query: {
    page?: number;
    limit?: number;
    status?: string;
    slaStatus?: KycSlaStatus;
    search?: string;
  }) {
    const page = Math.max(1, Number(query.page || 1));
    const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));

    const where: Record<string, unknown> = {
      OR: [
        { astrologer_kyc: { some: {} } },
        { astrologer_documents: { some: {} } },
      ],
    };

    if (query.search?.trim()) {
      const q = query.search.trim();
      where.AND = [
        {
          OR: [
            { display_name: { contains: q, mode: 'insensitive' } },
            { users_astrologers_user_idTousers: { full_name: { contains: q, mode: 'insensitive' } } },
            { users_astrologers_user_idTousers: { email: { contains: q, mode: 'insensitive' } } },
            { users_astrologers_user_idTousers: { mobile_no: { contains: q, mode: 'insensitive' } } },
          ],
        },
      ];
    }

    const rows = await prisma.astrologers.findMany({
      where,
      include: {
        users_astrologers_user_idTousers: {
          select: { user_id: true, full_name: true, email: true, mobile_no: true },
        },
        astrologer_kyc: {
          take: 1,
          orderBy: { created_on: 'desc' },
        },
        astrologer_documents: {
          orderBy: { created_at: 'asc' },
        },
      },
    });

    const nowMs = Date.now();
    const mapped = rows.map((a) => {
      const kyc = a.astrologer_kyc[0] ?? null;
      const docs = a.astrologer_documents || [];
      const pendingDocs = docs.filter(
        (d) => (d.verification_status || 'PENDING_REVIEW') === 'PENDING_REVIEW'
      );
      const verifiedDocs = docs.filter((d) => d.verification_status === 'VERIFIED');
      const rejectedDocs = docs.filter((d) => d.verification_status === 'REJECTED');

      const submittedAt =
        pendingDocs[0]?.created_at ||
        kyc?.updated_on ||
        kyc?.created_on ||
        docs[0]?.created_at ||
        a.created_on ||
        new Date(nowMs);

      const { ageHours, slaStatus } = computeKycSla(submittedAt, nowMs);
      const effectiveStatus = kyc?.verification_status || 'PENDING';
      const missingMandatoryDocs = getMissingMandatoryDocTypes(
        docs.map((d) => d.document_type)
      );

      return {
        astrologerId: a.astrologer_id.toString(),
        userId: a.user_id.toString(),
        displayName:
          a.display_name || a.users_astrologers_user_idTousers.full_name || 'Astrologer',
        email: a.users_astrologers_user_idTousers.email,
        mobileNo: a.users_astrologers_user_idTousers.mobile_no,
        onboardingStatus: a.onboarding_status,
        kycStatus: effectiveStatus,
        panStatus: kyc?.pan_verification_status || 'PENDING',
        digilockerVerified: Boolean(kyc?.digilocker_verified),
        submittedAt,
        ageHours,
        slaStatus,
        totalDocs: docs.length,
        pendingDocsCount: pendingDocs.length,
        verifiedDocsCount: verifiedDocs.length,
        rejectedDocsCount: rejectedDocs.length,
        missingMandatoryDocs,
      };
    });

    // Oldest pending first (SLA priority)
    mapped.sort((a, b) => a.submittedAt.getTime() - b.submittedAt.getTime());

    const slaSummary = {
      onTrack: mapped.filter((m) => m.slaStatus === 'ON_TRACK').length,
      warning: mapped.filter((m) => m.slaStatus === 'WARNING').length,
      breached: mapped.filter((m) => m.slaStatus === 'BREACHED').length,
    };

    const filtered = mapped.filter((item) => {
      if (query.status && item.kycStatus !== query.status) return false;
      if (query.slaStatus && item.slaStatus !== query.slaStatus) return false;
      return true;
    });

    const total = filtered.length;
    const start = (page - 1) * limit;
    const items = filtered.slice(start, start + limit);

    return {
      items,
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      slaSummary,
    };
  }

  async getMaskedKycDetail(astrologerId: bigint) {
    const astrologer = await prisma.astrologers.findUnique({
      where: { astrologer_id: astrologerId },
      include: {
        users_astrologers_user_idTousers: {
          select: { user_id: true, full_name: true, email: true, mobile_no: true },
        },
        astrologer_kyc: {
          take: 1,
          orderBy: { created_on: 'desc' },
        },
        astrologer_documents: {
          orderBy: { created_at: 'desc' },
        },
        astrologer_qualifications: {
          orderBy: { qualification_id: 'asc' },
        },
      },
    });

    if (!astrologer) {
      throw new NotFoundError('Astrologer not found.', 'ASTROLOGER_NOT_FOUND');
    }

    const kyc = astrologer.astrologer_kyc[0] ?? null;
    const docs = astrologer.astrologer_documents || [];
    const submittedAt =
      docs.find((d) => d.verification_status === 'PENDING_REVIEW')?.created_at ||
      kyc?.updated_on ||
      kyc?.created_on ||
      astrologer.created_on ||
      new Date();

    const { ageHours, slaStatus } = computeKycSla(submittedAt);

    return {
      astrologer: {
        astrologerId: astrologer.astrologer_id.toString(),
        userId: astrologer.user_id.toString(),
        displayName:
          astrologer.display_name || astrologer.users_astrologers_user_idTousers.full_name,
        email: astrologer.users_astrologers_user_idTousers.email,
        mobileNo: astrologer.users_astrologers_user_idTousers.mobile_no,
        onboardingStatus: astrologer.onboarding_status,
      },
      sla: {
        submittedAt,
        ageHours,
        slaStatus,
      },
      kyc: kyc
        ? {
            kycId: kyc.astrologer_kyc_id.toString(),
            panMasked: maskPan(kyc.pan_number),
            panVerificationStatus: kyc.pan_verification_status || 'PENDING',
            panRejectionReason: kyc.pan_rejection_reason,
            aadhaarMasked: maskAadhaar(kyc.aadhaar_masked || kyc.aadhaar_number),
            accountHolderName: kyc.account_holder_name,
            accountNumberMasked: maskBankAccount(kyc.account_number),
            bankName: kyc.bank_name,
            ifscCode: kyc.ifsc_code,
            payoutMethod: kyc.payout_method,
            upiIdMasked: maskUpiId(kyc.upi_id),
            cancelledChequeName: kyc.cancelled_cheque_name,
            verificationStatus: kyc.verification_status || 'PENDING',
            digilockerVerified: Boolean(kyc.digilocker_verified),
            approvedOn: kyc.approved_on,
          }
        : null,
      missingMandatoryDocs: getMissingMandatoryDocTypes(docs.map((d) => d.document_type)),
      documents: docs.map((d) => ({
        documentId: d.document_id,
        documentType: d.document_type,
        documentName: d.document_name,
        mimeType: d.mime_type,
        fileSize: d.file_size,
        verificationStatus: d.verification_status || 'PENDING_REVIEW',
        rejectionReason: d.rejection_reason,
        verifiedAt: d.verified_at,
        createdAt: d.created_at,
      })),
      qualifications: astrologer.astrologer_qualifications.map((q) => ({
        qualificationId: q.qualification_id.toString(),
        title: q.qualification_name,
        institution: q.institution,
        yearOfCompletion: q.year_of_completion,
        verificationStatus: q.verification_status || 'PENDING',
        verifiedOn: q.verified_on,
      })),
    };
  }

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
