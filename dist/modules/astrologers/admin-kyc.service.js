"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminKycService = exports.AdminKycService = void 0;
exports.computeKycSla = computeKycSla;
exports.getMissingMandatoryDocTypes = getMissingMandatoryDocTypes;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const supabase_storage_service_1 = require("../../common/storage/supabase-storage.service");
const admin_audit_service_1 = require("../audit/admin-audit.service");
const push_notification_service_1 = require("../notifications/push-notification.service");
const kyc_masking_util_1 = require("./kyc-masking.util");
function computeKycSla(submittedAt, nowMs = Date.now()) {
    const ageHours = Math.max(0, Math.round(((nowMs - submittedAt.getTime()) / 3_600_000) * 10) / 10);
    const slaStatus = ageHours >= 48 ? 'BREACHED' : ageHours >= 24 ? 'WARNING' : 'ON_TRACK';
    return { ageHours, slaStatus };
}
function getMissingMandatoryDocTypes(docTypes) {
    const upper = new Set(docTypes.map((d) => d.toUpperCase()));
    const missing = [];
    if (!upper.has('BANK_PROOF') && !upper.has('CANCELLED_CHEQUE')) {
        missing.push('CANCELLED_CHEQUE');
    }
    return missing;
}
class AdminKycService {
    async listKycQueue(query) {
        const page = Math.max(1, Number(query.page || 1));
        const limit = Math.min(100, Math.max(1, Number(query.limit || 20)));
        const where = {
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
        const rows = await database_1.prisma.astrologers.findMany({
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
            const pendingDocs = docs.filter((d) => (d.verification_status || 'PENDING_REVIEW') === 'PENDING_REVIEW');
            const verifiedDocs = docs.filter((d) => d.verification_status === 'VERIFIED');
            const rejectedDocs = docs.filter((d) => d.verification_status === 'REJECTED');
            const submittedAt = pendingDocs[0]?.created_at ||
                kyc?.updated_on ||
                kyc?.created_on ||
                docs[0]?.created_at ||
                a.created_on ||
                new Date(nowMs);
            const { ageHours, slaStatus } = computeKycSla(submittedAt, nowMs);
            const effectiveStatus = kyc?.verification_status || 'PENDING';
            const missingMandatoryDocs = getMissingMandatoryDocTypes(docs.map((d) => d.document_type));
            return {
                astrologerId: a.astrologer_id.toString(),
                userId: a.user_id.toString(),
                displayName: a.display_name || a.users_astrologers_user_idTousers.full_name || 'Astrologer',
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
            if (query.status && item.kycStatus !== query.status)
                return false;
            if (query.slaStatus && item.slaStatus !== query.slaStatus)
                return false;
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
    async getMaskedKycDetail(astrologerId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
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
            throw new app_error_1.NotFoundError('Astrologer not found.', 'ASTROLOGER_NOT_FOUND');
        }
        const kyc = astrologer.astrologer_kyc[0] ?? null;
        const docs = astrologer.astrologer_documents || [];
        const submittedAt = docs.find((d) => d.verification_status === 'PENDING_REVIEW')?.created_at ||
            kyc?.updated_on ||
            kyc?.created_on ||
            astrologer.created_on ||
            new Date();
        const { ageHours, slaStatus } = computeKycSla(submittedAt);
        return {
            astrologer: {
                astrologerId: astrologer.astrologer_id.toString(),
                userId: astrologer.user_id.toString(),
                displayName: astrologer.display_name || astrologer.users_astrologers_user_idTousers.full_name,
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
                    panMasked: (0, kyc_masking_util_1.maskPan)(kyc.pan_number),
                    panVerificationStatus: kyc.pan_verification_status || 'PENDING',
                    panRejectionReason: kyc.pan_rejection_reason,
                    aadhaarMasked: (0, kyc_masking_util_1.maskAadhaar)(kyc.aadhaar_masked || kyc.aadhaar_number),
                    accountHolderName: kyc.account_holder_name,
                    accountNumberMasked: (0, kyc_masking_util_1.maskBankAccount)(kyc.account_number),
                    bankName: kyc.bank_name,
                    ifscCode: kyc.ifsc_code,
                    payoutMethod: kyc.payout_method,
                    upiIdMasked: (0, kyc_masking_util_1.maskUpiId)(kyc.upi_id),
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
    async getSignedDocumentUrl(req, astrologerId, docId) {
        const doc = await database_1.prisma.astrologer_documents.findFirst({
            where: {
                document_id: docId,
                astrologer_id: astrologerId,
            },
        });
        if (!doc) {
            throw new app_error_1.NotFoundError('Astrologer document not found.', 'DOCUMENT_NOT_FOUND');
        }
        const parsed = (0, supabase_storage_service_1.parseSupabaseStorageUri)(doc.file_url);
        let signedUrl = doc.file_url;
        let expiresInSeconds = 120;
        let storageProvider = 'EXTERNAL';
        if (parsed) {
            const signed = await supabase_storage_service_1.supabaseStorageService.createSignedUrl({
                bucket: parsed.bucket,
                objectKey: parsed.objectKey,
                expiresInSeconds: 120,
            });
            signedUrl = signed.signedUrl;
            expiresInSeconds = signed.expiresInSeconds;
            storageProvider = 'SUPABASE_PRIVATE';
        }
        else if (doc.file_url.startsWith('/uploads/')) {
            storageProvider = 'LEGACY_LOCAL';
            expiresInSeconds = 0;
        }
        await admin_audit_service_1.adminAuditService.record(req, {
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
    async getUnmaskedKyc(req, astrologerId) {
        const kyc = await database_1.prisma.astrologer_kyc.findFirst({
            where: { astrologer_id: astrologerId },
            orderBy: { created_on: 'desc' },
        });
        if (!kyc) {
            throw new app_error_1.NotFoundError('KYC record not found for astrologer.', 'KYC_NOT_FOUND');
        }
        let cancelledChequeSignedUrl = kyc.cancelled_cheque_url;
        if (kyc.cancelled_cheque_url) {
            const parsed = (0, supabase_storage_service_1.parseSupabaseStorageUri)(kyc.cancelled_cheque_url);
            if (parsed) {
                const signed = await supabase_storage_service_1.supabaseStorageService.createSignedUrl({
                    bucket: parsed.bucket,
                    objectKey: parsed.objectKey,
                    expiresInSeconds: 120,
                });
                cancelledChequeSignedUrl = signed.signedUrl;
            }
        }
        // Never expose raw Aadhaar (B-0007): always return masked-only format
        const aadhaarMasked = (0, kyc_masking_util_1.maskAadhaar)(kyc.aadhaar_masked || kyc.aadhaar_number);
        await admin_audit_service_1.adminAuditService.record(req, {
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
    async verifyDocument(req, astrologerId, docId, input) {
        const doc = await database_1.prisma.astrologer_documents.findFirst({
            where: { document_id: docId, astrologer_id: astrologerId },
        });
        if (!doc) {
            throw new app_error_1.NotFoundError('Astrologer document not found.', 'DOCUMENT_NOT_FOUND');
        }
        const adminUserId = req.user.userId;
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const row = await tx.astrologer_documents.update({
                where: { document_id: docId },
                data: {
                    verification_status: input.status,
                    rejection_reason: input.status === 'REJECTED' ? input.rejectionReason ?? null : null,
                    verified_by: adminUserId,
                    verified_at: new Date(),
                },
            });
            await tx.partner_notifications.create({
                data: {
                    astrologer_id: astrologerId,
                    category: 'KYC',
                    title: input.status === 'VERIFIED'
                        ? `Document Verified: ${doc.document_type}`
                        : `Document Action Required: ${doc.document_type}`,
                    body: input.status === 'VERIFIED'
                        ? `Your ${doc.document_type} document has been verified.`
                        : `Your ${doc.document_type} was rejected: ${input.rejectionReason}. Please upload a clear replacement.`,
                    deep_link: '/partner/kyc',
                    metadata: {
                        documentId: docId,
                        documentType: doc.document_type,
                        status: input.status,
                    },
                },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'kyc',
                action: input.status === 'VERIFIED'
                    ? 'kyc.document_verified'
                    : 'kyc.document_rejected',
                entityType: 'astrologer_document',
                entityId: docId,
                before: {
                    verificationStatus: doc.verification_status,
                    rejectionReason: doc.rejection_reason,
                },
                after: {
                    verificationStatus: row.verification_status,
                    rejectionReason: row.rejection_reason,
                },
                reason: input.rejectionReason ?? null,
            }, tx);
            return row;
        });
        return {
            documentId: updated.document_id,
            documentType: updated.document_type,
            verificationStatus: updated.verification_status,
            rejectionReason: updated.rejection_reason,
            verifiedAt: updated.verified_at,
        };
    }
    async verifyKycRecord(req, astrologerId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } },
                astrologer_documents: true,
            },
        });
        if (!astrologer || astrologer.astrologer_kyc.length === 0) {
            throw new app_error_1.NotFoundError('KYC record not found for astrologer.', 'KYC_NOT_FOUND');
        }
        const kyc = astrologer.astrologer_kyc[0];
        const docs = astrologer.astrologer_documents || [];
        if (input.target === 'OVERALL' && input.status === 'VERIFIED') {
            const missing = getMissingMandatoryDocTypes(docs.map((d) => d.document_type));
            const unverifiedDocs = docs.filter((d) => d.verification_status !== 'VERIFIED');
            if (missing.length > 0 || unverifiedDocs.length > 0) {
                throw new app_error_1.ConflictError(`Cannot mark overall KYC VERIFIED while documents are missing (${missing.join(', ') || 'none'}) or unverified (${unverifiedDocs.length}).`, 'KYC_DOCUMENTS_INCOMPLETE');
            }
        }
        const adminUserId = req.user.userId;
        const updateData = { updated_on: new Date() };
        if (input.target === 'PAN') {
            updateData.pan_verification_status = input.status;
            updateData.pan_rejection_reason =
                input.status === 'REJECTED' ? input.rejectionReason ?? null : null;
        }
        else {
            updateData.verification_status = input.status;
            updateData.approved_by = adminUserId;
            updateData.approved_on = new Date();
        }
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const row = await tx.astrologer_kyc.update({
                where: { astrologer_kyc_id: kyc.astrologer_kyc_id },
                data: updateData,
            });
            await tx.partner_notifications.create({
                data: {
                    astrologer_id: astrologerId,
                    category: 'KYC',
                    title: input.status === 'VERIFIED'
                        ? `KYC ${input.target} Verified`
                        : `KYC ${input.target} Rejected`,
                    body: input.status === 'VERIFIED'
                        ? `Your ${input.target} verification is complete.`
                        : `Your ${input.target} verification was rejected: ${input.rejectionReason}. Please update and resubmit.`,
                    deep_link: '/partner/kyc',
                    metadata: {
                        kycId: kyc.astrologer_kyc_id.toString(),
                        target: input.target,
                        status: input.status,
                    },
                },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'kyc',
                action: input.status === 'VERIFIED' ? 'kyc.record_verified' : 'kyc.record_rejected',
                entityType: 'astrologer_kyc',
                entityId: kyc.astrologer_kyc_id.toString(),
                before: {
                    target: input.target,
                    verificationStatus: kyc.verification_status,
                    panVerificationStatus: kyc.pan_verification_status,
                },
                after: {
                    target: input.target,
                    verificationStatus: row.verification_status,
                    panVerificationStatus: row.pan_verification_status,
                },
                reason: input.rejectionReason ?? null,
            }, tx);
            return row;
        });
        return {
            kycId: updated.astrologer_kyc_id.toString(),
            target: input.target,
            verificationStatus: updated.verification_status,
            panVerificationStatus: updated.pan_verification_status,
            panRejectionReason: updated.pan_rejection_reason,
        };
    }
    async verifyQualification(req, astrologerId, qualId, input) {
        const qual = await database_1.prisma.astrologer_qualifications.findFirst({
            where: { qualification_id: qualId, astrologer_id: astrologerId },
        });
        if (!qual) {
            throw new app_error_1.NotFoundError('Qualification not found.', 'QUALIFICATION_NOT_FOUND');
        }
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const row = await tx.astrologer_qualifications.update({
                where: { qualification_id: qualId },
                data: {
                    verification_status: input.status,
                    verified_by: req.user.userId,
                    verified_on: new Date(),
                },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'kyc',
                action: input.status === 'VERIFIED'
                    ? 'kyc.qualification_verified'
                    : 'kyc.qualification_rejected',
                entityType: 'astrologer_qualification',
                entityId: qualId,
                before: { verificationStatus: qual.verification_status },
                after: { verificationStatus: row.verification_status },
                reason: input.rejectionReason ?? null,
            }, tx);
            return row;
        });
        return {
            qualificationId: updated.qualification_id,
            verificationStatus: updated.verification_status,
            verifiedOn: updated.verified_on,
        };
    }
    async approveGoLive(req, astrologerId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } },
                astrologer_documents: true,
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer not found.', 'ASTROLOGER_NOT_FOUND');
        }
        const kyc = astrologer.astrologer_kyc[0];
        if (!kyc || kyc.verification_status !== 'VERIFIED') {
            throw new app_error_1.ConflictError('Overall KYC must be VERIFIED before approving Go-Live.', 'KYC_NOT_VERIFIED');
        }
        const docs = astrologer.astrologer_documents || [];
        const missing = getMissingMandatoryDocTypes(docs.map((d) => d.document_type));
        const unverifiedDocs = docs.filter((d) => d.verification_status !== 'VERIFIED');
        if (missing.length > 0 || unverifiedDocs.length > 0) {
            throw new app_error_1.ConflictError('All mandatory KYC documents must be VERIFIED before Go-Live.', 'KYC_DOCUMENTS_INCOMPLETE');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'SELECTED',
                    is_verified: true,
                    go_live_approved: true,
                    go_live_approved_at: new Date(),
                    updated_on: new Date(),
                },
            });
            await tx.partner_notifications.create({
                data: {
                    astrologer_id: astrologerId,
                    category: 'KYC',
                    title: 'You are approved to Go Live!',
                    body: 'Your KYC and documents are verified. You can now go online and accept consultations.',
                    deep_link: '/partner/dashboard',
                },
            });
            await admin_audit_service_1.adminAuditService.record(req, {
                module: 'kyc',
                action: 'kyc.go_live_approved',
                entityType: 'astrologer',
                entityId: astrologerId.toString(),
                before: { onboardingStatus: astrologer.onboarding_status },
                after: { onboardingStatus: 'SELECTED' },
            }, tx);
        });
        void push_notification_service_1.pushNotificationService.sendToUser(astrologer.user_id, {
            title: 'You are approved to Go Live!',
            body: 'Your KYC and documents are verified. You can now go online and accept consultations.',
            channelId: 'alerts',
            priority: 'high',
            data: {
                type: 'KYC_GO_LIVE',
                astrologerId: astrologerId.toString(),
            },
        });
        return {
            astrologerId: astrologerId.toString(),
            onboardingStatus: 'SELECTED',
        };
    }
}
exports.AdminKycService = AdminKycService;
exports.adminKycService = new AdminKycService();
