"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.astrologerService = exports.AstrologerService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const application_token_1 = require("../../common/utils/application-token");
const cache_1 = require("../../common/utils/cache");
const presence_service_1 = require("../astrologer-presence/services/presence.service");
const pricing_service_1 = require("../astrologer-pricing/services/pricing.service");
const chat_service_1 = require("../chat/chat.service");
class AstrologerService {
    // Helper: Find astrologer by userId
    async getAstrologerByUserId(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId }
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer profile not found for this account', 'ASTROLOGER_NOT_FOUND');
        }
        return astrologer;
    }
    // 1. PROFILE & PHOTOS (Onboarding application lifecycle is handled by PartnerService under /api/v1/partner/*)
    async getProfile(userId) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_specializations: { include: { specializations: true } },
                astrologer_languages: { include: { languages: true } },
                astrologer_services: { include: { service_master: true } },
                astrologer_qualifications: true
            }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer profile not found', 'PROFILE_NOT_FOUND');
        }
        return astro;
    }
    async updateProfile(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astro.astrologer_id },
            data: {
                display_name: dto.displayName ?? astro.display_name,
                legal_name: dto.legalName ?? astro.legal_name,
                gender: dto.gender ?? astro.gender,
                experience_years: dto.experienceYears ?? astro.experience_years,
                qualification: dto.qualification ?? astro.qualification,
                about_me: dto.aboutMe ?? astro.about_me,
                astrology_tradition: dto.astrologyTradition ?? astro.astrology_tradition,
                city: dto.city ?? astro.city,
                state: dto.state ?? astro.state,
                country: dto.country ?? astro.country,
                timezone: dto.timezone ?? astro.timezone,
                updated_on: new Date()
            }
        });
        return updated;
    }
    async updatePhoto(userId, photoType, photoUrl) {
        const astro = await this.getAstrologerByUserId(userId);
        const field = photoType === 'PROFILE' ? 'profile_image' : 'cover_image';
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astro.astrologer_id },
            data: {
                [field]: photoUrl,
                updated_on: new Date()
            }
        });
        return {
            astrologerId: updated.astrologer_id,
            photoType,
            photoUrl
        };
    }
    async deletePhoto(userId, photoType) {
        const astro = await this.getAstrologerByUserId(userId);
        const field = photoType === 'PROFILE' ? 'profile_image' : 'cover_image';
        await database_1.prisma.astrologers.update({
            where: { astrologer_id: astro.astrologer_id },
            data: {
                [field]: null,
                updated_on: new Date()
            }
        });
        return {
            astrologerId: astro.astrologer_id,
            message: `${photoType} photo deleted successfully`
        };
    }
    // Gallery Management (Astrologer Self)
    async getMyGallery(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const images = await database_1.prisma.astrologer_gallery.findMany({
            where: { astrologer_id: astro.astrologer_id },
            orderBy: [
                { display_order: 'asc' },
                { created_at: 'desc' }
            ]
        });
        return {
            astrologer_id: Number(astro.astrologer_id),
            total_images: images.length,
            images: images.map(img => ({
                id: Number(img.id),
                image_url: img.image_url,
                caption: img.caption ?? null,
                title: img.title ?? null,
                display_order: img.display_order ?? 0,
                is_active: img.is_active ?? true,
                created_at: img.created_at
            }))
        };
    }
    async uploadGalleryImage(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const imageUrl = dto.imageUrl || dto.image_url;
        if (!imageUrl) {
            throw new app_error_1.BadRequestError('Image URL is required', 'IMAGE_URL_REQUIRED');
        }
        const created = await database_1.prisma.astrologer_gallery.create({
            data: {
                astrologer_id: astro.astrologer_id,
                image_url: imageUrl,
                caption: dto.caption || null,
                title: dto.title || null,
                display_order: dto.displayOrder ?? dto.display_order ?? 0,
                is_active: true
            }
        });
        return {
            id: Number(created.id),
            astrologer_id: Number(created.astrologer_id),
            image_url: created.image_url,
            caption: created.caption ?? null,
            title: created.title ?? null,
            display_order: created.display_order ?? 0,
            is_active: created.is_active ?? true,
            created_at: created.created_at
        };
    }
    async deleteGalleryImage(userId, imageId) {
        const astro = await this.getAstrologerByUserId(userId);
        const image = await database_1.prisma.astrologer_gallery.findFirst({
            where: {
                id: imageId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!image) {
            throw new app_error_1.NotFoundError('Gallery image not found', 'IMAGE_NOT_FOUND');
        }
        await database_1.prisma.astrologer_gallery.delete({
            where: { id: imageId }
        });
        return {
            id: Number(imageId),
            message: 'Gallery image deleted successfully'
        };
    }
    // 3. EXPERTISE & SERVICES & PRICING
    async getExpertise(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const specs = await database_1.prisma.astrologer_specializations.findMany({
            where: { astrologer_id: astro.astrologer_id },
            include: { specializations: true }
        });
        const langs = await database_1.prisma.astrologer_languages.findMany({
            where: { astrologer_id: astro.astrologer_id },
            include: { languages: true }
        });
        return {
            astrologerId: astro.astrologer_id,
            specializations: specs.map(s => s.specializations),
            languages: langs.map(l => l.languages)
        };
    }
    async updateExpertise(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        await database_1.prisma.$transaction(async (tx) => {
            // Replace specializations
            await tx.astrologer_specializations.deleteMany({
                where: { astrologer_id: astro.astrologer_id }
            });
            if (dto.specializationIds.length > 0) {
                await tx.astrologer_specializations.createMany({
                    data: dto.specializationIds.map(specId => ({
                        astrologer_id: astro.astrologer_id,
                        specialization_id: specId
                    }))
                });
            }
            // Replace languages
            await tx.astrologer_languages.deleteMany({
                where: { astrologer_id: astro.astrologer_id }
            });
            if (dto.languageIds.length > 0) {
                await tx.astrologer_languages.createMany({
                    data: dto.languageIds.map(langId => ({
                        astrologer_id: astro.astrologer_id,
                        language_id: langId
                    }))
                });
            }
        });
        return this.getExpertise(userId);
    }
    async getServices(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const services = await database_1.prisma.astrologer_services.findMany({
            where: { astrologer_id: astro.astrologer_id },
            include: { service_master: true }
        });
        return services;
    }
    async createService(userId, serviceMasterId, status = 1) {
        const astro = await this.getAstrologerByUserId(userId);
        const existing = await database_1.prisma.astrologer_services.findFirst({
            where: {
                astrologer_id: astro.astrologer_id,
                service_master_id: serviceMasterId
            }
        });
        if (existing) {
            throw new app_error_1.BadRequestError('Service already added to astrologer profile', 'SERVICE_ALREADY_EXISTS');
        }
        const created = await database_1.prisma.astrologer_services.create({
            data: {
                astrologer_id: astro.astrologer_id,
                service_master_id: serviceMasterId,
                status,
                created_by: userId
            },
            include: { service_master: true }
        });
        return created;
    }
    async updateService(userId, serviceId, status) {
        const astro = await this.getAstrologerByUserId(userId);
        const service = await database_1.prisma.astrologer_services.findFirst({
            where: {
                astrologer_service_id: serviceId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!service) {
            throw new app_error_1.NotFoundError('Astrologer service not found', 'SERVICE_NOT_FOUND');
        }
        const updated = await database_1.prisma.astrologer_services.update({
            where: { astrologer_service_id: serviceId },
            data: { status }
        });
        return updated;
    }
    async deleteService(userId, serviceId) {
        const astro = await this.getAstrologerByUserId(userId);
        const service = await database_1.prisma.astrologer_services.findFirst({
            where: {
                astrologer_service_id: serviceId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!service) {
            throw new app_error_1.NotFoundError('Astrologer service not found', 'SERVICE_NOT_FOUND');
        }
        await database_1.prisma.astrologer_services.delete({
            where: { astrologer_service_id: serviceId }
        });
        return { message: 'Service removed successfully' };
    }
    async getPricing(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const servicePricing = astro.onboarding_status === 'APPROVED' || astro.onboarding_status === 'SELECTED'
            ? await pricing_service_1.astrologerPricingService.getAstrologerCurrentPricing(userId)
            : [];
        return {
            astrologerId: astro.astrologer_id,
            chatRate: astro.chat_rate,
            callRate: astro.call_rate,
            videoRate: astro.video_rate,
            commissionPercentage: astro.commission_percentage,
            services: servicePricing
        };
    }
    async updatePricing(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astro.astrologer_id },
            data: {
                chat_rate: dto.chatRate !== undefined ? dto.chatRate : astro.chat_rate,
                call_rate: dto.callRate !== undefined ? dto.callRate : astro.call_rate,
                video_rate: dto.videoRate !== undefined ? dto.videoRate : astro.video_rate,
                updated_on: new Date()
            }
        });
        // Sync updated base prices into astrologer_service_pricing with audit history
        await pricing_service_1.astrologerPricingService.syncBaseRatesFromProfile(astro.astrologer_id, userId, {
            chatRate: dto.chatRate,
            callRate: dto.callRate,
            videoRate: dto.videoRate
        });
        return {
            astrologerId: updated.astrologer_id,
            chatRate: updated.chat_rate,
            callRate: updated.call_rate,
            videoRate: updated.video_rate,
            commissionPercentage: updated.commission_percentage
        };
    }
    // 4. QUALIFICATIONS
    async getQualifications(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const quals = await database_1.prisma.astrologer_qualifications.findMany({
            where: { astrologer_id: astro.astrologer_id },
            orderBy: { created_at: 'desc' }
        });
        return quals.map(q => ({
            qualificationId: q.qualification_id,
            astrologerId: q.astrologer_id,
            qualificationName: q.qualification_name,
            institution: q.institution,
            yearOfCompletion: q.year_of_completion,
            description: q.description,
            certificateUrl: q.certificate_url,
            verificationStatus: q.verification_status,
            createdAt: q.created_at
        }));
    }
    async addQualification(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const qual = await database_1.prisma.astrologer_qualifications.create({
            data: {
                astrologer_id: astro.astrologer_id,
                qualification_name: dto.qualificationName,
                institution: dto.institution,
                year_of_completion: dto.yearOfCompletion,
                description: dto.description,
                certificate_url: dto.certificateUrl,
                verification_status: 'PENDING'
            }
        });
        return {
            qualificationId: qual.qualification_id,
            astrologerId: qual.astrologer_id,
            qualificationName: qual.qualification_name,
            institution: qual.institution,
            yearOfCompletion: qual.year_of_completion,
            description: qual.description,
            certificateUrl: qual.certificate_url,
            verificationStatus: qual.verification_status,
            createdAt: qual.created_at
        };
    }
    async updateQualification(userId, qualId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const existing = await database_1.prisma.astrologer_qualifications.findFirst({
            where: {
                qualification_id: qualId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Qualification not found', 'QUALIFICATION_NOT_FOUND');
        }
        const updated = await database_1.prisma.astrologer_qualifications.update({
            where: { qualification_id: qualId },
            data: {
                qualification_name: dto.qualificationName ?? existing.qualification_name,
                institution: dto.institution ?? existing.institution,
                year_of_completion: dto.yearOfCompletion ?? existing.year_of_completion,
                description: dto.description ?? existing.description,
                certificate_url: dto.certificateUrl ?? existing.certificate_url,
                updated_at: new Date()
            }
        });
        return updated;
    }
    async deleteQualification(userId, qualId) {
        const astro = await this.getAstrologerByUserId(userId);
        const existing = await database_1.prisma.astrologer_qualifications.findFirst({
            where: {
                qualification_id: qualId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Qualification not found', 'QUALIFICATION_NOT_FOUND');
        }
        await database_1.prisma.astrologer_qualifications.delete({
            where: { qualification_id: qualId }
        });
        return { message: 'Qualification deleted successfully' };
    }
    // 5. DOCUMENTS
    async getDocuments(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const docs = await database_1.prisma.astrologer_documents.findMany({
            where: { astrologer_id: astro.astrologer_id },
            orderBy: { created_at: 'desc' }
        });
        return docs.map(d => ({
            documentId: d.document_id,
            astrologerId: d.astrologer_id,
            documentType: d.document_type,
            documentName: d.document_name,
            fileUrl: d.file_url,
            fileSize: d.file_size,
            mimeType: d.mime_type,
            verificationStatus: d.verification_status,
            rejectionReason: d.rejection_reason,
            createdAt: d.created_at
        }));
    }
    async uploadDocument(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const doc = await database_1.prisma.astrologer_documents.create({
            data: {
                astrologer_id: astro.astrologer_id,
                document_type: dto.documentType,
                document_name: dto.documentName,
                file_url: dto.fileUrl,
                file_size: dto.fileSize,
                mime_type: dto.mimeType,
                verification_status: 'PENDING_REVIEW'
            }
        });
        return {
            documentId: doc.document_id,
            astrologerId: doc.astrologer_id,
            documentType: doc.document_type,
            documentName: doc.document_name,
            fileUrl: doc.file_url,
            fileSize: doc.file_size,
            mimeType: doc.mime_type,
            verificationStatus: doc.verification_status,
            rejectionReason: doc.rejection_reason,
            createdAt: doc.created_at
        };
    }
    async getDocument(userId, docId) {
        const astro = await this.getAstrologerByUserId(userId);
        const doc = await database_1.prisma.astrologer_documents.findFirst({
            where: {
                document_id: docId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!doc) {
            throw new app_error_1.NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
        }
        return {
            documentId: doc.document_id,
            astrologerId: doc.astrologer_id,
            documentType: doc.document_type,
            documentName: doc.document_name,
            fileUrl: doc.file_url,
            fileSize: doc.file_size,
            mimeType: doc.mime_type,
            verificationStatus: doc.verification_status,
            rejectionReason: doc.rejection_reason,
            createdAt: doc.created_at
        };
    }
    async deleteDocument(userId, docId) {
        const astro = await this.getAstrologerByUserId(userId);
        const doc = await database_1.prisma.astrologer_documents.findFirst({
            where: {
                document_id: docId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!doc) {
            throw new app_error_1.NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
        }
        if (doc.verification_status === 'VERIFIED') {
            throw new app_error_1.ForbiddenError('Verified documents cannot be deleted directly. Contact admin.', 'DOCUMENT_VERIFIED');
        }
        await database_1.prisma.astrologer_documents.delete({
            where: { document_id: docId }
        });
        return { message: 'Document deleted successfully' };
    }
    // 6. BANK & PAYOUT DETAILS
    async getPayoutDetails(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const kyc = await database_1.prisma.astrologer_kyc.findFirst({
            where: { astrologer_id: astro.astrologer_id }
        });
        if (!kyc) {
            return {
                astrologerId: astro.astrologer_id,
                payoutMethod: 'BANK_TRANSFER',
                verificationStatus: 'PENDING',
                accountHolderName: null,
                accountNumberMasked: null,
                bankName: null,
                ifscCode: null,
                panNumberMasked: null,
                aadhaarNumberMasked: null,
                upiId: null
            };
        }
        // Mask sensitive numbers for security / VAPT compliance
        const maskString = (val, visibleEnd = 4) => {
            if (!val)
                return null;
            if (val.length <= visibleEnd)
                return '****';
            return '*'.repeat(val.length - visibleEnd) + val.slice(-visibleEnd);
        };
        return {
            astrologerId: astro.astrologer_id,
            payoutMethod: kyc.payout_method || 'BANK_TRANSFER',
            verificationStatus: kyc.verification_status,
            accountHolderName: kyc.account_holder_name,
            accountNumberMasked: maskString(kyc.account_number, 4),
            bankName: kyc.bank_name,
            ifscCode: kyc.ifsc_code,
            panNumberMasked: maskString(kyc.pan_number, 4),
            aadhaarNumberMasked: maskString(kyc.aadhaar_number, 4),
            upiId: kyc.upi_id
        };
    }
    async updatePayoutDetails(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        let kyc = await database_1.prisma.astrologer_kyc.findFirst({
            where: { astrologer_id: astro.astrologer_id }
        });
        if (!kyc) {
            kyc = await database_1.prisma.astrologer_kyc.create({
                data: {
                    astrologer_id: astro.astrologer_id,
                    verification_status: 'PENDING'
                }
            });
        }
        const updated = await database_1.prisma.astrologer_kyc.update({
            where: { astrologer_kyc_id: kyc.astrologer_kyc_id },
            data: {
                payout_method: dto.payoutMethod ?? kyc.payout_method,
                pan_number: dto.panNumber ?? kyc.pan_number,
                aadhaar_number: dto.aadhaarNumber ?? kyc.aadhaar_number,
                account_holder_name: dto.accountHolderName ?? kyc.account_holder_name,
                account_number: dto.accountNumber ?? kyc.account_number,
                bank_name: dto.bankName ?? kyc.bank_name,
                ifsc_code: dto.ifscCode ?? kyc.ifsc_code,
                upi_id: dto.upiId ?? kyc.upi_id,
                verification_status: 'PENDING' // Resets verification status on detail change
            }
        });
        return this.getPayoutDetails(userId);
    }
    // 7. AVAILABILITY & SCHEDULE
    async getAvailability(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        const slots = await database_1.prisma.astrologer_availability.findMany({
            where: { astrologer_id: astro.astrologer_id },
            orderBy: [{ day_of_week: 'asc' }, { start_time: 'asc' }]
        });
        const exceptions = await database_1.prisma.astrologer_availability_exceptions.findMany({
            where: { astrologer_id: astro.astrologer_id },
            orderBy: { exception_date: 'asc' }
        });
        return {
            astrologerId: astro.astrologer_id,
            timezone: astro.timezone,
            weeklySchedule: slots,
            exceptions
        };
    }
    async setWeeklyAvailability(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        await database_1.prisma.$transaction(async (tx) => {
            // Clear previous weekly schedule
            await tx.astrologer_availability.deleteMany({
                where: { astrologer_id: astro.astrologer_id }
            });
            // Insert new schedule
            if (dto.slots.length > 0) {
                await tx.astrologer_availability.createMany({
                    data: dto.slots.map(s => ({
                        astrologer_id: astro.astrologer_id,
                        day_of_week: s.dayOfWeek,
                        start_time: s.startTime,
                        end_time: s.endTime,
                        slot_duration_minutes: s.slotDurationMinutes ?? 15,
                        timezone: dto.timezone ?? astro.timezone ?? 'Asia/Kolkata',
                        is_active: s.isActive ?? true
                    }))
                });
            }
            if (dto.timezone && dto.timezone !== astro.timezone) {
                await tx.astrologers.update({
                    where: { astrologer_id: astro.astrologer_id },
                    data: { timezone: dto.timezone }
                });
            }
        });
        return this.getAvailability(userId);
    }
    async addDateException(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        const exceptionDate = new Date(dto.exceptionDate);
        // Delete existing exception for the same day if any
        await database_1.prisma.astrologer_availability_exceptions.deleteMany({
            where: {
                astrologer_id: astro.astrologer_id,
                exception_date: exceptionDate
            }
        });
        const created = await database_1.prisma.astrologer_availability_exceptions.create({
            data: {
                astrologer_id: astro.astrologer_id,
                exception_date: exceptionDate,
                is_available: dto.isAvailable,
                start_time: dto.startTime,
                end_time: dto.endTime,
                reason: dto.reason
            }
        });
        return created;
    }
    async deleteDateException(userId, exceptionId) {
        const astro = await this.getAstrologerByUserId(userId);
        const exc = await database_1.prisma.astrologer_availability_exceptions.findFirst({
            where: {
                exception_id: exceptionId,
                astrologer_id: astro.astrologer_id
            }
        });
        if (!exc) {
            throw new app_error_1.NotFoundError('Availability exception not found', 'EXCEPTION_NOT_FOUND');
        }
        await database_1.prisma.astrologer_availability_exceptions.delete({
            where: { exception_id: exceptionId }
        });
        return { message: 'Date exception deleted successfully' };
    }
    // 8. ONLINE STATUS & DASHBOARD
    async getOnlineStatus(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        if (astro.onboarding_status === 'APPROVED' || astro.onboarding_status === 'SELECTED') {
            const own = await presence_service_1.presenceService.getOwnPresence(userId);
            return {
                astrologerId: astro.astrologer_id,
                onboardingStatus: astro.onboarding_status,
                status: own.status,
                connectionStatus: own.connectionStatus,
                isOnline: own.status !== 'OFFLINE',
                isBusy: own.status === 'BUSY' || own.status === 'ON_CHAT' || own.status === 'ON_CALL',
                isAvailable: own.isAvailable,
                canAcceptChat: own.canAcceptChat,
                canAcceptCall: own.canAcceptCall,
                connectedDeviceCount: own.connectedDeviceCount
            };
        }
        return {
            astrologerId: astro.astrologer_id,
            onboardingStatus: astro.onboarding_status,
            isOnline: astro.is_online,
            isBusy: astro.is_busy
        };
    }
    async setOnlineStatus(userId, dto) {
        const astro = await this.getAstrologerByUserId(userId);
        if (astro.onboarding_status !== 'APPROVED' && astro.onboarding_status !== 'SELECTED') {
            throw new app_error_1.ForbiddenError('Only approved astrologers can toggle online/operational status', 'NOT_APPROVED_ASTROLOGER');
        }
        // Security rule: frontend cannot directly assign BUSY/ON_CHAT/ON_CALL
        if (dto.isBusy !== undefined) {
            throw new app_error_1.ForbiddenError('Busy status is controlled exclusively by backend consultation lifecycle events', 'BUSY_STATUS_READ_ONLY');
        }
        const result = dto.isOnline
            ? await presence_service_1.presenceService.goOnline(userId, {})
            : await presence_service_1.presenceService.goOffline(userId, { allDevices: true });
        return {
            astrologerId: astro.astrologer_id,
            status: result.status,
            isOnline: result.status !== 'OFFLINE',
            isBusy: result.status === 'BUSY' || result.status === 'ON_CHAT' || result.status === 'ON_CALL',
            isAvailable: result.isAvailable
        };
    }
    async getDashboard(userId) {
        const astro = await this.getAstrologerByUserId(userId);
        // Get total upcoming appointments / bookings
        const upcomingAppointmentsCount = await database_1.prisma.appointments.count({
            where: {
                astrologer_id: astro.astrologer_id,
                appointment_date: { gte: new Date() },
                status: { in: ['CONFIRMED', 'PENDING'] }
            }
        });
        return {
            astrologerId: astro.astrologer_id,
            displayName: astro.display_name,
            onboardingStatus: astro.onboarding_status,
            isOnline: astro.is_online,
            isBusy: astro.is_busy,
            metrics: {
                avgRating: astro.avg_rating,
                totalReviews: astro.total_reviews,
                totalEarnings: astro.total_earnings,
                chatMinutes: astro.total_chat_minutes,
                callMinutes: astro.total_call_minutes,
                videoMinutes: astro.total_video_minutes,
                upcomingAppointmentsCount
            },
            rates: {
                chatRate: astro.chat_rate,
                callRate: astro.call_rate,
                videoRate: astro.video_rate
            }
        };
    }
    // 9. PUBLIC DISCOVERY (Customers)
    formatAstrologerCard(astro, livePresence, approvedPricing) {
        const status = livePresence ? livePresence.status : 'OFFLINE';
        const isBusy = status === 'BUSY' || status === 'ON_CHAT' || status === 'ON_CALL';
        const isOnline = status === 'ONLINE' || isBusy;
        const isAvailable = livePresence ? livePresence.isAvailable : false;
        const canAcceptChat = livePresence ? livePresence.canAcceptChat : false;
        const canAcceptCall = livePresence ? livePresence.canAcceptCall : false;
        const lastSeenAt = livePresence ? livePresence.lastSeenAt : null;
        const specializations = (astro.astrologer_specializations || []).map((item) => {
            const s = item.specializations || item;
            return {
                specialization_id: Number(s.specialization_id),
                specialization_name: String(s.specialization_name || '')
            };
        });
        const languages = (astro.astrologer_languages || []).map((item) => {
            const l = item.languages || item;
            return {
                language_id: Number(l.language_id),
                language_name: String(l.language_name || '')
            };
        });
        let profileBadges = [];
        if (Array.isArray(astro.profile_badges)) {
            profileBadges = astro.profile_badges;
        }
        else if (typeof astro.profile_badges === 'string') {
            try {
                profileBadges = JSON.parse(astro.profile_badges);
            }
            catch {
                profileBadges = [];
            }
        }
        const pricingByType = new Map((approvedPricing || []).map((p) => [p.serviceType, p]));
        const fallbackChatBase = astro.chat_rate !== null && astro.chat_rate !== undefined && Number(astro.chat_rate) > 0
            ? Number(astro.chat_rate)
            : 20;
        const fallbackCallBase = astro.call_rate !== null && astro.call_rate !== undefined && Number(astro.call_rate) > 0
            ? Number(astro.call_rate)
            : 25;
        const fallbackVideoBase = astro.video_rate !== null && astro.video_rate !== undefined && Number(astro.video_rate) > 0
            ? Number(astro.video_rate)
            : 40;
        const buildServiceItem = (canonicalType, legacyCode, defaultName, fallbackBase) => {
            const p = pricingByType.get(canonicalType);
            const basePrice = p ? p.basePrice : fallbackBase;
            const isOfferActive = p ? p.isOfferActive : false;
            const offerPrice = p && p.isOfferActive ? p.offerPrice : null;
            const displayPrice = p ? p.displayPrice : fallbackBase;
            const discountAmount = p && p.isOfferActive ? p.discountAmount : 0;
            const discountPercentage = p && p.isOfferActive ? p.discountPercentage : 0;
            const currency = p ? p.currency : 'INR';
            const pricingUnit = p ? p.pricingUnit : 'PER_MINUTE';
            return {
                service_code: legacyCode,
                service_name: p?.serviceName || defaultName,
                base_price: basePrice,
                offer_price: offerPrice,
                display_price: displayPrice,
                discount_amount: discountAmount,
                discount_percentage: isOfferActive ? discountPercentage : 0,
                is_offer_active: isOfferActive,
                currency,
                pricing_unit: pricingUnit,
                is_enabled: p ? p.isActive : true,
                is_available: isAvailable,
                can_join_waitlist: false
            };
        };
        const chatService = buildServiceItem('CHAT', 'CHAT', 'Chat Consultation', fallbackChatBase);
        const callService = buildServiceItem('VOICE_CALL', 'CALL', 'Call Consultation', fallbackCallBase);
        const videoService = buildServiceItem('VIDEO_CALL', 'VIDEO', 'Video Consultation', fallbackVideoBase);
        const extraServices = (approvedPricing || [])
            .filter((p) => !['CHAT', 'VOICE_CALL', 'VIDEO_CALL'].includes(p.serviceType))
            .map((p) => buildServiceItem(p.serviceType, p.serviceCode, p.serviceName, p.basePrice));
        const services = [chatService, callService, videoService, ...extraServices];
        return {
            astrologer_id: Number(astro.astrologer_id),
            display_name: astro.display_name,
            gender: astro.gender ?? null,
            experience_years: astro.experience_years !== null && astro.experience_years !== undefined ? Number(astro.experience_years) : 0,
            qualification: astro.qualification ?? null,
            about_me: astro.about_me ?? null,
            profile_image: astro.profile_image ?? null,
            cover_image: astro.cover_image ?? null,
            avg_rating: astro.avg_rating !== null && astro.avg_rating !== undefined ? Number(Number(astro.avg_rating).toFixed(2)) : 0,
            total_reviews: astro.total_reviews !== null && astro.total_reviews !== undefined ? Number(astro.total_reviews) : 0,
            total_consultations: astro.total_consultations !== null && astro.total_consultations !== undefined ? Number(astro.total_consultations) : null,
            is_verified: astro.is_verified !== null && astro.is_verified !== undefined ? Boolean(astro.is_verified) : null,
            is_recommended: astro.is_recommended !== null && astro.is_recommended !== undefined ? Boolean(astro.is_recommended) : null,
            is_featured: astro.is_featured !== null && astro.is_featured !== undefined ? Boolean(astro.is_featured) : false,
            is_online: isOnline,
            is_busy: isBusy,
            response_time_minutes: astro.response_time_minutes !== null && astro.response_time_minutes !== undefined ? Number(astro.response_time_minutes) : null,
            availability: {
                status,
                is_available: isAvailable,
                can_accept_chat: canAcceptChat,
                can_accept_call: canAcceptCall,
                last_seen_at: lastSeenAt,
                waiting_list_count: astro.waiting_list_count !== null && astro.waiting_list_count !== undefined ? Number(astro.waiting_list_count) : null,
                next_available_at: null
            },
            chat_price: chatService.display_price,
            call_price: callService.display_price,
            profile_badges: profileBadges,
            astrology_tradition: astro.astrology_tradition ?? null,
            city: astro.city ?? null,
            state: astro.state ?? null,
            specializations,
            languages,
            services
        };
    }
    async listPublicAstrologers(query) {
        const page = Math.max(1, query.page || 1);
        const limit = Math.min(50, Math.max(1, query.limit || 10));
        const cacheKey = `astrologers:public:list:${JSON.stringify({
            page,
            limit,
            isOnline: query.isOnline,
            gender: query.gender,
            isFeatured: query.isFeatured,
            isRecommended: query.isRecommended,
            search: query.search?.trim().toLowerCase() || '',
            specializationId: query.specializationId,
            languageId: query.languageId,
            sortBy: query.sortBy || 'default'
        })}`;
        const catalogResult = await cache_1.appCache.getOrSet(cacheKey, 15, async () => {
            const skip = (page - 1) * limit;
            const where = {
                onboarding_status: { in: ['APPROVED', 'SELECTED'] }
            };
            if (query.isOnline !== undefined) {
                where.astrologer_presence = query.isOnline
                    ? { is: { status: { in: ['ONLINE', 'BUSY', 'ON_CHAT', 'ON_CALL'] } } }
                    : { isNot: { status: { in: ['ONLINE', 'BUSY', 'ON_CHAT', 'ON_CALL'] } } };
            }
            if (query.gender) {
                where.gender = query.gender;
            }
            if (query.isFeatured !== undefined) {
                where.is_featured = query.isFeatured;
            }
            if (query.isRecommended !== undefined) {
                where.is_recommended = query.isRecommended;
            }
            if (query.search) {
                where.OR = [
                    { display_name: { contains: query.search, mode: 'insensitive' } },
                    { astrology_tradition: { contains: query.search, mode: 'insensitive' } },
                    { city: { contains: query.search, mode: 'insensitive' } }
                ];
            }
            if (query.specializationId) {
                where.astrologer_specializations = {
                    some: { specialization_id: query.specializationId }
                };
            }
            if (query.languageId) {
                where.astrologer_languages = {
                    some: { language_id: query.languageId }
                };
            }
            let orderBy = [{ is_featured: 'desc' }, { avg_rating: 'desc' }];
            if (query.sortBy === 'experience')
                orderBy = [{ is_featured: 'desc' }, { experience_years: 'desc' }];
            if (query.sortBy === 'price_asc')
                orderBy = [{ is_featured: 'desc' }, { chat_rate: 'asc' }];
            if (query.sortBy === 'price_desc')
                orderBy = [{ is_featured: 'desc' }, { chat_rate: 'desc' }];
            if (query.sortBy === 'rating')
                orderBy = [{ is_featured: 'desc' }, { avg_rating: 'desc' }];
            const [total, list] = await Promise.all([
                database_1.prisma.astrologers.count({ where }),
                database_1.prisma.astrologers.findMany({
                    where,
                    skip,
                    take: limit,
                    orderBy,
                    select: {
                        astrologer_id: true,
                        display_name: true,
                        gender: true,
                        experience_years: true,
                        qualification: true,
                        about_me: true,
                        profile_image: true,
                        cover_image: true,
                        chat_rate: true,
                        call_rate: true,
                        video_rate: true,
                        avg_rating: true,
                        total_reviews: true,
                        total_consultations: true,
                        is_verified: true,
                        is_recommended: true,
                        is_featured: true,
                        response_time_minutes: true,
                        waiting_list_count: true,
                        profile_badges: true,
                        is_online: true,
                        is_busy: true,
                        astrology_tradition: true,
                        city: true,
                        state: true,
                        astrologer_specializations: {
                            select: { specializations: true }
                        },
                        astrologer_languages: {
                            select: { languages: true }
                        }
                    }
                })
            ]);
            const ids = list.map(a => a.astrologer_id);
            const pricingMap = ids.length > 0
                ? await pricing_service_1.astrologerPricingService.getApprovedPricingMapForAstrologers(ids)
                : new Map();
            return {
                astrologers: list.map(a => this.formatAstrologerCard(a, undefined, pricingMap.get(a.astrologer_id.toString()))),
                pagination: {
                    total,
                    page,
                    limit,
                    total_pages: Math.ceil(total / limit)
                }
            };
        });
        // Always overlay LIVE authoritative presence OUTSIDE cache so status is immediate & never stale
        const ids = catalogResult.astrologers.map((a) => BigInt(a.astrologer_id));
        const presenceMap = ids.length > 0
            ? await presence_service_1.presenceService.getEffectivePresenceMap(ids)
            : new Map();
        const enrichedAstrologers = catalogResult.astrologers.map((card) => {
            const live = presenceMap.get(String(card.astrologer_id));
            const liveStatus = live?.status ?? 'OFFLINE';
            const liveIsBusy = liveStatus === 'BUSY' || liveStatus === 'ON_CHAT' || liveStatus === 'ON_CALL';
            const liveIsOnline = liveStatus === 'ONLINE' || liveIsBusy;
            const liveIsAvailable = live?.isAvailable ?? false;
            return {
                ...card,
                is_online: liveIsOnline,
                is_busy: liveIsBusy,
                availability: {
                    ...card.availability,
                    status: liveStatus,
                    is_available: liveIsAvailable,
                    can_accept_chat: live?.canAcceptChat ?? false,
                    can_accept_call: live?.canAcceptCall ?? false,
                    last_seen_at: live?.lastSeenAt ?? null
                },
                services: Array.isArray(card.services)
                    ? card.services.map((s) => ({ ...s, is_available: liveIsAvailable }))
                    : card.services
            };
        });
        return {
            astrologers: query.isOnline === true
                ? enrichedAstrologers.filter((a) => a.is_online)
                : query.isOnline === false
                    ? enrichedAstrologers.filter((a) => !a.is_online)
                    : enrichedAstrologers,
            pagination: catalogResult.pagination
        };
    }
    async getPublicProfile(astrologerId) {
        const cacheKey = `astrologers:public:profile:${astrologerId.toString()}`;
        const cachedCard = await cache_1.appCache.getOrSet(cacheKey, 20, async () => {
            const astro = await database_1.prisma.astrologers.findFirst({
                where: {
                    astrologer_id: astrologerId,
                    onboarding_status: { in: ['APPROVED', 'SELECTED'] }
                },
                select: {
                    astrologer_id: true,
                    display_name: true,
                    gender: true,
                    experience_years: true,
                    qualification: true,
                    about_me: true,
                    profile_image: true,
                    cover_image: true,
                    chat_rate: true,
                    call_rate: true,
                    video_rate: true,
                    avg_rating: true,
                    total_reviews: true,
                    total_consultations: true,
                    is_verified: true,
                    is_recommended: true,
                    is_featured: true,
                    response_time_minutes: true,
                    waiting_list_count: true,
                    profile_badges: true,
                    is_online: true,
                    is_busy: true,
                    astrology_tradition: true,
                    city: true,
                    state: true,
                    astrologer_specializations: {
                        select: { specializations: true }
                    },
                    astrologer_languages: {
                        select: { languages: true }
                    }
                }
            });
            if (!astro) {
                throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
            }
            const pricingMap = await pricing_service_1.astrologerPricingService.getApprovedPricingMapForAstrologers([
                astro.astrologer_id
            ]);
            return this.formatAstrologerCard(astro, undefined, pricingMap.get(astro.astrologer_id.toString()));
        });
        // Always overlay LIVE authoritative presence OUTSIDE cache
        const presenceMap = await presence_service_1.presenceService.getEffectivePresenceMap([astrologerId]);
        const live = presenceMap.get(astrologerId.toString());
        const liveStatus = live?.status ?? 'OFFLINE';
        const liveIsBusy = liveStatus === 'BUSY' || liveStatus === 'ON_CHAT' || liveStatus === 'ON_CALL';
        const liveIsOnline = liveStatus === 'ONLINE' || liveIsBusy;
        const liveIsAvailable = live?.isAvailable ?? false;
        return {
            ...cachedCard,
            is_online: liveIsOnline,
            is_busy: liveIsBusy,
            availability: {
                ...cachedCard.availability,
                status: liveStatus,
                is_available: liveIsAvailable,
                can_accept_chat: live?.canAcceptChat ?? false,
                can_accept_call: live?.canAcceptCall ?? false,
                last_seen_at: live?.lastSeenAt ?? null
            },
            services: Array.isArray(cachedCard.services)
                ? cachedCard.services.map((s) => ({ ...s, is_available: liveIsAvailable }))
                : cachedCard.services
        };
    }
    async getPublicAvailability(astrologerId) {
        const cacheKey = `astrologers:public:availability:${astrologerId.toString()}`;
        return cache_1.appCache.getOrSet(cacheKey, 60, async () => {
            const [astro, slots, exceptions] = await Promise.all([
                database_1.prisma.astrologers.findFirst({
                    where: {
                        astrologer_id: astrologerId,
                        onboarding_status: { in: ['APPROVED', 'SELECTED'] }
                    },
                    select: { astrologer_id: true, timezone: true }
                }),
                database_1.prisma.astrologer_availability.findMany({
                    where: { astrologer_id: astrologerId, is_active: true },
                    orderBy: [{ day_of_week: 'asc' }, { start_time: 'asc' }]
                }),
                database_1.prisma.astrologer_availability_exceptions.findMany({
                    where: {
                        astrologer_id: astrologerId,
                        exception_date: { gte: new Date() }
                    },
                    orderBy: { exception_date: 'asc' }
                })
            ]);
            if (!astro) {
                throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
            }
            return {
                astrologerId: Number(astrologerId),
                timezone: astro.timezone,
                weeklySlots: slots,
                upcomingExceptions: exceptions
            };
        });
    }
    async getPublicGallery(astrologerId) {
        const cacheKey = `astrologers:public:gallery:${astrologerId.toString()}`;
        return cache_1.appCache.getOrSet(cacheKey, 60, async () => {
            const [astro, images] = await Promise.all([
                database_1.prisma.astrologers.findFirst({
                    where: {
                        astrologer_id: astrologerId,
                        onboarding_status: { in: ['APPROVED', 'SELECTED'] }
                    },
                    select: { astrologer_id: true }
                }),
                database_1.prisma.astrologer_gallery.findMany({
                    where: {
                        astrologer_id: astrologerId,
                        is_active: true
                    },
                    orderBy: [
                        { display_order: 'asc' },
                        { created_at: 'desc' }
                    ],
                    select: {
                        id: true,
                        image_url: true,
                        caption: true,
                        title: true,
                        display_order: true,
                        created_at: true
                    }
                })
            ]);
            if (!astro) {
                throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
            }
            return {
                astrologer_id: Number(astrologerId),
                total_images: images.length,
                images: images.map(img => ({
                    id: Number(img.id),
                    image_url: img.image_url,
                    caption: img.caption ?? null,
                    title: img.title ?? null,
                    display_order: img.display_order ?? 0,
                    created_at: img.created_at
                }))
            };
        });
    }
    // 10. ADMIN LIFECYCLE MANAGEMENT
    async adminListApplications(query) {
        const page = Math.max(1, query.page || 1);
        const limit = Math.min(50, Math.max(1, query.limit || 10));
        const skip = (page - 1) * limit;
        const where = {};
        if (query.onboardingStatus) {
            const st = query.onboardingStatus.toUpperCase();
            if (st === 'LIVE') {
                where.onboarding_status = { in: ['SELECTED', 'APPROVED'] };
                where.go_live_approved = true;
            }
            else if (st === 'PENDING_GO_LIVE') {
                where.onboarding_status = { in: ['SELECTED', 'APPROVED'] };
                where.go_live_approved = false;
            }
            else if (st === 'UNDER_EVALUATION') {
                where.onboarding_status = { in: ['UNDER_EVALUATION', 'EVALUATION_COMPLETED'] };
            }
            else {
                where.onboarding_status = st;
            }
        }
        if (query.search) {
            where.OR = [
                { display_name: { contains: query.search, mode: 'insensitive' } },
                { legal_name: { contains: query.search, mode: 'insensitive' } },
                { city: { contains: query.search, mode: 'insensitive' } },
                {
                    users_astrologers_user_idTousers: {
                        is: {
                            OR: [
                                { mobile_no: { contains: query.search, mode: 'insensitive' } },
                                { email: { contains: query.search, mode: 'insensitive' } },
                            ],
                        },
                    },
                },
            ];
        }
        const [total, applications, groupedCounts] = await Promise.all([
            database_1.prisma.astrologers.count({ where }),
            database_1.prisma.astrologers.findMany({
                where,
                skip,
                take: limit,
                orderBy: { created_on: 'desc' },
                include: {
                    users_astrologers_user_idTousers: {
                        select: {
                            user_id: true,
                            mobile_no: true,
                            email: true,
                            full_name: true
                        }
                    },
                    astrologer_specializations: { include: { specializations: true } }
                }
            }),
            database_1.prisma.astrologers.groupBy({
                by: ['onboarding_status', 'go_live_approved'],
                _count: { _all: true },
            }),
        ]);
        const statusCounts = {
            ALL: 0,
            DRAFT: 0,
            SUBMITTED: 0,
            UNDER_REVIEW: 0,
            ACTION_REQUIRED: 0,
            PROFILE_SHORTLISTED: 0,
            UNDER_EVALUATION: 0,
            PENDING_GO_LIVE: 0,
            LIVE: 0,
            REJECTED: 0,
            SUSPENDED: 0,
        };
        for (const row of groupedCounts) {
            const count = row._count._all;
            statusCounts.ALL += count;
            const st = (row.onboarding_status || 'DRAFT').toUpperCase();
            if (st === 'SELECTED' || st === 'APPROVED') {
                if (row.go_live_approved)
                    statusCounts.LIVE += count;
                else
                    statusCounts.PENDING_GO_LIVE += count;
            }
            else if (st === 'UNDER_EVALUATION' || st === 'EVALUATION_COMPLETED') {
                statusCounts.UNDER_EVALUATION += count;
            }
            else if (st in statusCounts) {
                statusCounts[st] += count;
            }
        }
        const astroIds = applications.map((a) => a.astrologer_id);
        const userIds = applications.map((a) => a.user_id);
        const linkedPriests = astroIds.length > 0
            ? await database_1.prisma.priests.findMany({
                where: {
                    OR: [
                        { astrologer_id: { in: astroIds } },
                        { user_id: { in: userIds } },
                    ],
                },
                select: { priest_id: true, astrologer_id: true, user_id: true },
            })
            : [];
        const priestByAstro = new Map();
        const priestByUser = new Map();
        for (const p of linkedPriests) {
            if (p.astrologer_id)
                priestByAstro.set(String(p.astrologer_id), p.priest_id);
            if (p.user_id)
                priestByUser.set(String(p.user_id), p.priest_id);
        }
        return {
            statusCounts,
            applications: applications.map(a => ({
                astrologerId: a.astrologer_id,
                userId: a.user_id,
                linkedPriestId: priestByAstro.get(String(a.astrologer_id)) ??
                    priestByUser.get(String(a.user_id)) ??
                    null,
                displayName: a.display_name,
                legalName: a.legal_name,
                mobileNumber: a.users_astrologers_user_idTousers?.mobile_no,
                email: a.users_astrologers_user_idTousers?.email,
                experienceYears: a.experience_years,
                city: a.city,
                state: a.state,
                onboardingStatus: a.onboarding_status,
                isVerified: a.is_verified,
                isOnline: a.is_online,
                goLiveApproved: Boolean(a.go_live_approved),
                draftStep: a.draft_step ?? 1,
                submittedAt: a.submitted_at,
                reviewedAt: a.reviewed_at,
                goLiveApprovedAt: a.go_live_approved_at,
                createdOn: a.created_on,
                specializations: a.astrologer_specializations.map((s) => s.specializations?.specialization_name)
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
    async adminGetApplicationDetails(astrologerId) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                users_astrologers_user_idTousers: {
                    select: {
                        user_id: true,
                        mobile_no: true,
                        email: true,
                        status: true,
                        created_on: true,
                        full_name: true
                    }
                },
                astrologer_specializations: { include: { specializations: true } },
                astrologer_languages: { include: { languages: true } },
                astrologer_kyc: true,
                astrologer_qualifications: true,
                astrologer_documents: true,
                astrologer_interviews: {
                    orderBy: { created_at: 'desc' }
                },
                astrologer_status_history: {
                    orderBy: { created_at: 'desc' },
                    include: {
                        users: {
                            select: { full_name: true, mobile_no: true }
                        }
                    }
                }
            }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer application not found', 'ASTROLOGER_NOT_FOUND');
        }
        const linkedPriest = await database_1.prisma.priests.findFirst({
            where: {
                OR: [{ astrologer_id: astrologerId }, { user_id: astro.user_id }],
            },
        });
        return {
            ...astro,
            linked_priest: linkedPriest,
        };
    }
    async adminCreateAstrologer(adminUserId, dto) {
        const rawDigits = dto.mobileNumber.replace(/\D/g, '');
        if (rawDigits.length < 10 || rawDigits.length > 15) {
            throw new app_error_1.BadRequestError('Enter a valid 10 to 15 digit mobile number', 'INVALID_MOBILE');
        }
        const e164 = dto.mobileNumber.trim().startsWith('+')
            ? `+${rawDigits}`
            : rawDigits.length === 10
                ? `+91${rawDigits}`
                : `+${rawDigits}`;
        const candidates = Array.from(new Set([e164, rawDigits, rawDigits.slice(-10)]));
        const existingUser = await database_1.prisma.users.findFirst({
            where: { mobile_no: { in: candidates } },
            include: { astrologers_astrologers_user_idTousers: true },
        });
        if (existingUser?.astrologers_astrologers_user_idTousers) {
            throw new app_error_1.ConflictError('An astrologer profile already exists for this mobile number', 'ASTROLOGER_ALREADY_EXISTS');
        }
        const isDirectLive = dto.mode === 'DIRECT_LIVE';
        const now = new Date();
        const created = await (0, application_token_1.withApplicationTokenRetry)((applicationToken) => database_1.prisma.$transaction(async (tx) => {
            let user = existingUser;
            if (!user) {
                const createdUser = await tx.users.create({
                    data: {
                        mobile_no: e164,
                        email: dto.email ?? null,
                        full_name: dto.legalName ?? dto.displayName,
                        status: 'ACTIVE',
                        is_mobile_verified: true,
                    },
                    include: { astrologers_astrologers_user_idTousers: true },
                });
                user = createdUser;
            }
            const existingRole = await tx.user_roles.findFirst({
                where: { user_id: user.user_id, role_id: 2 },
            });
            if (!existingRole) {
                await tx.user_roles.create({
                    data: { user_id: user.user_id, role_id: 2 },
                });
            }
            const astro = await tx.astrologers.create({
                data: {
                    user_id: user.user_id,
                    display_name: dto.displayName.trim(),
                    legal_name: dto.legalName?.trim() || dto.displayName.trim(),
                    gender: dto.gender ?? null,
                    date_of_birth: dto.dateOfBirth ? new Date(dto.dateOfBirth) : null,
                    city: dto.city?.trim() || null,
                    state: dto.state?.trim() || null,
                    country: dto.country?.trim() || 'India',
                    astrology_tradition: dto.astrologyTradition?.trim() || null,
                    experience_years: dto.experienceYears ?? 0,
                    learning_source: dto.learningSource?.trim() || null,
                    qualification: dto.qualification?.trim() || null,
                    institute_or_guru_name: dto.instituteOrGuruName?.trim() || null,
                    about_me: dto.aboutMe?.trim() || null,
                    profile_image: dto.profileImage?.trim() || null,
                    instagram_url: dto.instagramUrl?.trim() || null,
                    youtube_url: dto.youtubeUrl?.trim() || null,
                    daily_hours_available: dto.dailyHoursAvailable ?? 6,
                    preferred_shift: dto.preferredShift ?? 'EVENING',
                    has_full_time_job: dto.hasFullTimeJob ?? false,
                    active_on_another_app: dto.activeOnAnotherApp ?? false,
                    chat_consultations_enabled: dto.chatConsultationsEnabled ?? true,
                    audio_consultations_enabled: dto.audioConsultationsEnabled ?? true,
                    video_consultations_enabled: dto.videoConsultationsEnabled ?? true,
                    chat_rate: dto.chatRate ?? 0,
                    call_rate: dto.callRate ?? 0,
                    video_rate: dto.videoRate ?? 0,
                    commission_percentage: dto.commissionPercentage ?? null,
                    rate_tier_label: dto.rateTierLabel?.trim() || 'Tier 1',
                    is_featured: dto.isFeatured ?? false,
                    is_recommended: dto.isRecommended ?? false,
                    top_specialties: dto.topSpecialties ?? dto.specializationNames ?? [],
                    onboarding_status: 'SELECTED',
                    is_verified: true,
                    verification_date: now,
                    submitted_at: now,
                    reviewed_at: now,
                    reviewed_by: adminUserId,
                    application_token: applicationToken,
                    draft_step: 5,
                    live_welcome_acknowledged: isDirectLive,
                    go_live_approved: isDirectLive,
                    go_live_approved_at: isDirectLive ? now : null,
                    admin_notes: dto.adminNotes?.trim() ||
                        (isDirectLive
                            ? 'Directly added and approved for Go-Live by administrator'
                            : 'Invited by administrator; awaiting post-selection KYC and profile setup'),
                    created_on: now,
                    updated_on: now,
                },
            });
            if (dto.specializationNames && dto.specializationNames.length > 0) {
                const specs = await tx.specializations.findMany({
                    where: { specialization_name: { in: dto.specializationNames } },
                });
                if (specs.length > 0) {
                    await tx.astrologer_specializations.createMany({
                        data: specs.map((s) => ({
                            astrologer_id: astro.astrologer_id,
                            specialization_id: s.specialization_id,
                        })),
                        skipDuplicates: true,
                    });
                }
            }
            if (dto.languageNames && dto.languageNames.length > 0) {
                const langs = await tx.languages.findMany({
                    where: { language_name: { in: dto.languageNames } },
                });
                if (langs.length > 0) {
                    await tx.astrologer_languages.createMany({
                        data: langs.map((l) => ({
                            astrologer_id: astro.astrologer_id,
                            language_id: l.language_id,
                        })),
                        skipDuplicates: true,
                    });
                }
            }
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astro.astrologer_id,
                    from_status: null,
                    to_status: 'SELECTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: isDirectLive
                        ? 'Directly added and approved live by administrator (onboarding bypassed)'
                        : 'Directly invited by administrator (onboarding bypassed; awaiting KYC & rates)',
                },
            });
            return { astro, user };
        }), { prefix: 'ADM' });
        return {
            astrologerId: created.astro.astrologer_id,
            userId: created.user.user_id,
            displayName: created.astro.display_name,
            mobileNumber: created.user.mobile_no,
            applicationToken: created.astro.application_token,
            onboardingStatus: created.astro.onboarding_status,
            goLiveApproved: Boolean(created.astro.go_live_approved),
            mode: dto.mode,
            message: isDirectLive
                ? 'Astrologer added and approved for Go-Live'
                : 'Astrologer invited; they can now log in via OTP to complete KYC & rates',
        };
    }
    async adminMakePriest(astrologerId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { user_id: true, mobile_no: true, email: true },
                },
            },
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const existing = await database_1.prisma.priests.findFirst({
            where: {
                OR: [{ astrologer_id: astrologerId }, { user_id: astro.user_id }],
            },
        });
        const user = astro.users_astrologers_user_idTousers;
        if (existing) {
            const updated = await database_1.prisma.priests.update({
                where: { priest_id: existing.priest_id },
                data: {
                    astrologer_id: astrologerId,
                    user_id: astro.user_id,
                    ...(dto.templeAffiliation !== undefined
                        ? { temple_affiliation: dto.templeAffiliation }
                        : {}),
                    ...(dto.qualification !== undefined ? { qualification: dto.qualification } : {}),
                    ...(dto.experienceYears !== undefined
                        ? { experience_years: dto.experienceYears }
                        : {}),
                    ...(dto.city !== undefined ? { city: dto.city } : {}),
                    ...(dto.verifiedSinceYear !== undefined
                        ? { verified_since_year: dto.verifiedSinceYear }
                        : {}),
                    is_active: true,
                },
            });
            return {
                priestId: updated.priest_id,
                astrologerId,
                fullName: updated.name,
                message: 'Astrologer linked and updated as Priest',
            };
        }
        const created = await database_1.prisma.priests.create({
            data: {
                user_id: astro.user_id,
                astrologer_id: astrologerId,
                name: astro.display_name,
                phone: user?.mobile_no ?? null,
                email: user?.email ?? null,
                qualification: dto.qualification?.trim() || astro.qualification || 'Vedic Acharya',
                temple_affiliation: dto.templeAffiliation?.trim() || null,
                city: dto.city?.trim() || astro.city || null,
                experience_years: dto.experienceYears ?? astro.experience_years ?? 5,
                verified_since_year: dto.verifiedSinceYear ?? new Date().getFullYear(),
                avatar_url: astro.profile_image ?? null,
                is_verified: true,
                is_active: true,
            },
        });
        return {
            priestId: created.priest_id,
            astrologerId,
            fullName: created.name,
            message: 'Astrologer enabled as Priest successfully',
        };
    }
    async adminRequestChanges(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const reason = `Action required: ${dto.notes}. Required fields: ${dto.actionRequiredFields.join(', ')}`;
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'ACTION_REQUIRED',
                    action_required_title: dto.actionRequiredTitle ?? 'Action Required',
                    action_required_fields: dto.actionRequiredFields,
                    rejection_reason: dto.notes,
                    admin_notes: reason,
                    reviewed_by: adminUserId,
                    updated_on: new Date()
                }
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'ACTION_REQUIRED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason
                }
            });
        });
        return {
            astrologerId,
            status: 'ACTION_REQUIRED',
            actionRequiredTitle: dto.actionRequiredTitle ?? 'Action Required',
            actionRequiredFields: dto.actionRequiredFields,
            adminNotes: reason,
            message: 'Change request sent to astrologer'
        };
    }
    async adminShortlistApplication(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const scheduledAt = dto.scheduledAt
            ? new Date(dto.scheduledAt)
            : new Date(Date.now() + 48 * 60 * 60 * 1000);
        const interview = await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'PROFILE_SHORTLISTED',
                    reviewed_by: adminUserId,
                    admin_notes: dto.notes ?? astro.admin_notes,
                    updated_on: new Date()
                }
            });
            const createdInterview = await tx.astrologer_interviews.create({
                data: {
                    astrologer_id: astrologerId,
                    status: dto.scheduledAt ? 'SCHEDULED' : 'SHORTLISTED',
                    scheduled_at: scheduledAt,
                    meeting_url: dto.meetingUrl ?? null,
                    official_caller_nos: dto.officialCallerNumbers ?? [],
                    shortlisted_at: new Date()
                }
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'PROFILE_SHORTLISTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.notes ?? 'Profile shortlisted for interview'
                }
            });
            return createdInterview;
        });
        return {
            astrologerId,
            status: 'PROFILE_SHORTLISTED',
            interview: {
                interviewId: interview.interview_id,
                status: interview.status,
                scheduledAt: interview.scheduled_at,
                meetingUrl: interview.meeting_url,
                officialCallerNumbers: interview.official_caller_nos
            },
            message: 'Application shortlisted for interview'
        };
    }
    async adminMoveToEvaluation(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                astrologer_interviews: { orderBy: { created_at: 'desc' }, take: 1 }
            }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'UNDER_EVALUATION',
                    reviewed_by: adminUserId,
                    admin_notes: dto.notes ?? astro.admin_notes,
                    updated_on: new Date()
                }
            });
            const latestInterview = astro.astrologer_interviews[0];
            if (latestInterview) {
                await tx.astrologer_interviews.update({
                    where: { interview_id: latestInterview.interview_id },
                    data: {
                        status: 'EVALUATION_PENDING',
                        completed_at: latestInterview.completed_at ?? new Date(),
                        updated_at: new Date()
                    }
                });
            }
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'UNDER_EVALUATION',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.notes ?? 'Application moved to final evaluation'
                }
            });
        });
        return {
            astrologerId,
            status: 'UNDER_EVALUATION',
            message: 'Application is now under final evaluation'
        };
    }
    async adminCompleteEvaluation(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: {
                astrologer_interviews: { orderBy: { created_at: 'desc' }, take: 1 }
            }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'EVALUATION_COMPLETED',
                    reviewed_by: adminUserId,
                    admin_notes: dto.notes ?? astro.admin_notes,
                    updated_on: new Date()
                }
            });
            const latestInterview = astro.astrologer_interviews[0];
            if (latestInterview) {
                await tx.astrologer_interviews.update({
                    where: { interview_id: latestInterview.interview_id },
                    data: {
                        status: 'CLEARED',
                        completed_at: latestInterview.completed_at ?? new Date(),
                        updated_at: new Date()
                    }
                });
            }
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'EVALUATION_COMPLETED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.notes ?? 'Evaluation completed; waiting for final selection approval'
                }
            });
        });
        return {
            astrologerId,
            status: 'EVALUATION_COMPLETED',
            message: 'Evaluation completed; application is now waiting for approval'
        };
    }
    async adminApproveApplication(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'SELECTED',
                    is_verified: true,
                    verification_date: new Date(),
                    reviewed_by: adminUserId,
                    reviewed_at: new Date(),
                    action_required_title: null,
                    action_required_fields: [],
                    live_welcome_acknowledged: false,
                    go_live_approved: false,
                    go_live_approved_at: null,
                    admin_notes: dto.notes ?? astro.admin_notes,
                    commission_percentage: dto.commissionPercentage !== undefined ? dto.commissionPercentage : astro.commission_percentage,
                    updated_on: new Date()
                }
            });
            // Assign ASTROLOGER role (role_id: 2) to the user if not already present
            const existingRole = await tx.user_roles.findFirst({
                where: {
                    user_id: astro.user_id,
                    role_id: 2
                }
            });
            if (!existingRole) {
                await tx.user_roles.create({
                    data: {
                        user_id: astro.user_id,
                        role_id: 2
                    }
                });
            }
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'SELECTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.notes ?? 'Application selected/approved by administrator'
                }
            });
        });
        return {
            astrologerId,
            status: 'SELECTED',
            isVerified: true,
            goLiveApproved: false,
            message: 'Astrologer application selected and approved successfully'
        };
    }
    async adminApproveGoLive(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            include: { astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } } }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const now = new Date();
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'SELECTED',
                    is_verified: true,
                    live_welcome_acknowledged: true,
                    go_live_approved: true,
                    go_live_approved_at: now,
                    reviewed_by: adminUserId,
                    admin_notes: dto.notes ?? astro.admin_notes,
                    updated_on: now
                }
            });
            const latestKyc = astro.astrologer_kyc[0];
            if (latestKyc) {
                await tx.astrologer_kyc.update({
                    where: { astrologer_kyc_id: latestKyc.astrologer_kyc_id },
                    data: {
                        verification_status: 'VERIFIED',
                        approved_by: adminUserId,
                        approved_on: now,
                        updated_on: now
                    }
                });
            }
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'SELECTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.notes ?? 'Admin approved completed profile to go Live'
                }
            });
        });
        return {
            astrologerId,
            status: 'SELECTED',
            isVerified: true,
            goLiveApproved: true,
            goLiveApprovedAt: now,
            message: 'Astrologer approved to go Live on the platform'
        };
    }
    async adminRejectApplication(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        const defaultReapplyDate = new Date();
        defaultReapplyDate.setMonth(defaultReapplyDate.getMonth() + 3);
        const reapplyEligibleAfter = dto.reapplyEligibleAfter
            ? new Date(dto.reapplyEligibleAfter)
            : defaultReapplyDate;
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'REJECTED',
                    is_verified: false,
                    is_online: false,
                    rejection_reason: dto.reason,
                    reapply_eligible_after: reapplyEligibleAfter,
                    admin_notes: dto.adminNotes ?? astro.admin_notes,
                    reviewed_by: adminUserId,
                    reviewed_at: new Date(),
                    updated_on: new Date()
                }
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'REJECTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.reason
                }
            });
        });
        return {
            astrologerId,
            status: 'REJECTED',
            rejectionReason: dto.reason,
            reapplyEligibleAfter,
            message: 'Application rejected'
        };
    }
    async adminSuspendAstrologer(astrologerId, adminUserId, dto) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'SUSPENDED',
                    is_online: false,
                    admin_notes: dto.reason,
                    updated_on: new Date()
                }
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'SUSPENDED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: dto.reason
                }
            });
            // Immediately revoke all active astrologer authentication sessions
            await tx.astrologer_sessions.updateMany({
                where: {
                    astrologer_id: astrologerId,
                    revoked_at: null
                },
                data: {
                    revoked_at: new Date(),
                    fcm_token: null,
                    updated_at: new Date()
                }
            });
        });
        // CHAT-017: Safely settle any ACTIVE chats, reject any PENDING requests, and force presence OFFLINE
        const chatImpact = await chat_service_1.chatService
            .handleAstrologerSuspended(astrologerId, adminUserId, dto.reason)
            .catch(() => ({ rejected_pending: 0, ended_active: 0 }));
        await presence_service_1.presenceService
            .adminOverrideAvailability({
            astrologerId,
            adminUserId,
            isAvailable: false,
            forceOffline: true,
            reason: dto.reason || 'Astrologer suspended by admin'
        })
            .catch(() => { });
        return {
            astrologerId,
            status: 'SUSPENDED',
            chatImpact,
            message: 'Astrologer suspended'
        };
    }
    async adminReactivateAstrologer(astrologerId, adminUserId) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId }
        });
        if (!astro) {
            throw new app_error_1.NotFoundError('Astrologer not found', 'ASTROLOGER_NOT_FOUND');
        }
        await database_1.prisma.$transaction(async (tx) => {
            await tx.astrologers.update({
                where: { astrologer_id: astrologerId },
                data: {
                    onboarding_status: 'SELECTED',
                    updated_on: new Date()
                }
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologerId,
                    from_status: astro.onboarding_status,
                    to_status: 'SELECTED',
                    actor_id: adminUserId,
                    actor_role: 'ADMIN',
                    reason: 'Astrologer account reactivated by admin'
                }
            });
        });
        return {
            astrologerId,
            status: 'SELECTED',
            message: 'Astrologer reactivated'
        };
    }
    async adminVerifyDocument(astrologerId, docId, adminUserId, dto) {
        const doc = await database_1.prisma.astrologer_documents.findFirst({
            where: {
                document_id: docId,
                astrologer_id: astrologerId
            }
        });
        if (!doc) {
            throw new app_error_1.NotFoundError('Document not found', 'DOCUMENT_NOT_FOUND');
        }
        const updated = await database_1.prisma.astrologer_documents.update({
            where: { document_id: docId },
            data: {
                verification_status: dto.status,
                rejection_reason: dto.rejectionReason,
                verified_by: adminUserId,
                verified_at: new Date()
            }
        });
        return updated;
    }
    async adminGetAuditHistory(astrologerId) {
        const history = await database_1.prisma.astrologer_status_history.findMany({
            where: { astrologer_id: astrologerId },
            orderBy: { created_at: 'desc' },
            include: {
                users: {
                    select: {
                        user_id: true,
                        full_name: true,
                        mobile_no: true
                    }
                }
            }
        });
        return history;
    }
    /**
     * Read-only performance aggregation for an astrologer across chat sessions & approved reviews.
     */
    async adminGetPerformance(astrologerId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            select: {
                astrologer_id: true,
                avg_rating: true,
                total_reviews: true,
                total_call_minutes: true,
                total_video_minutes: true,
            },
        });
        if (!astrologer) {
            const err = new Error('Astrologer not found');
            err.statusCode = 404;
            throw err;
        }
        const [totalRequested, acceptedCount, completedAgg, reviewAgg] = await Promise.all([
            database_1.prisma.chat_sessions.count({ where: { astrologer_id: astrologerId } }),
            database_1.prisma.chat_sessions.count({
                where: { astrologer_id: astrologerId, accepted_at: { not: null } },
            }),
            database_1.prisma.chat_sessions.aggregate({
                where: {
                    astrologer_id: astrologerId,
                    status: { in: ['COMPLETED', 'ENDED'] },
                },
                _count: { chat_session_id: true },
                _sum: {
                    billable_minutes: true,
                    gross_amount: true,
                    platform_commission: true,
                    astrologer_earning: true,
                },
            }),
            database_1.prisma.common_reviews.aggregate({
                where: { astrologer_id: astrologerId, review_status: 'APPROVED' },
                _count: { review_id: true },
                _avg: { rating: true },
            }),
        ]);
        const totalConsultations = completedAgg._count.chat_session_id ?? 0;
        const chatMinutes = Number(completedAgg._sum.billable_minutes ?? 0);
        const totalMinutes = chatMinutes +
            Number(astrologer.total_call_minutes ?? 0) +
            Number(astrologer.total_video_minutes ?? 0);
        return {
            totalConsultations,
            totalMinutes,
            grossBillingInr: Number(completedAgg._sum.gross_amount ?? 0).toFixed(2),
            platformCommissionInr: Number(completedAgg._sum.platform_commission ?? 0).toFixed(2),
            netEarningsInr: Number(completedAgg._sum.astrologer_earning ?? 0).toFixed(2),
            acceptanceRatePct: totalRequested > 0 ? Math.round((acceptedCount / totalRequested) * 100) : 0,
            avgRating: Number(reviewAgg._avg.rating ?? astrologer.avg_rating ?? 0),
            totalReviews: reviewAgg._count.review_id ?? Number(astrologer.total_reviews ?? 0),
        };
    }
    /**
     * Post-approval edit: per-astrologer commission & rate overrides (no admin cap), featured flag, tier, notes.
     */
    async adminUpdatePostApproval(astrologerId, adminUserId, dto) {
        const existing = await database_1.prisma.astrologers.findUnique({
            where: { astrologer_id: astrologerId },
            select: {
                astrologer_id: true,
                onboarding_status: true,
                commission_percentage: true,
                chat_rate: true,
                call_rate: true,
                video_rate: true,
                is_featured: true,
                rate_tier_label: true,
                admin_notes: true,
            },
        });
        if (!existing) {
            const err = new Error('Astrologer not found');
            err.statusCode = 404;
            throw err;
        }
        const data = {
            updated_on: new Date(),
            reviewed_by: adminUserId,
            reviewed_at: new Date(),
        };
        if (dto.commissionPercentage !== undefined) {
            data.commission_percentage = dto.commissionPercentage;
        }
        if (dto.chatRate !== undefined)
            data.chat_rate = dto.chatRate;
        if (dto.callRate !== undefined)
            data.call_rate = dto.callRate;
        if (dto.videoRate !== undefined)
            data.video_rate = dto.videoRate;
        if (dto.isFeatured !== undefined)
            data.is_featured = dto.isFeatured;
        if (dto.rateTierLabel !== undefined)
            data.rate_tier_label = dto.rateTierLabel;
        if (dto.adminNotes !== undefined)
            data.admin_notes = dto.adminNotes;
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologerId },
            data,
        });
        await database_1.prisma.astrologer_status_history.create({
            data: {
                astrologer_id: astrologerId,
                from_status: existing.onboarding_status,
                to_status: existing.onboarding_status ?? 'PENDING',
                actor_id: adminUserId,
                actor_role: 'ADMIN',
                reason: `Post-approval settings updated (commission=${String(updated.commission_percentage ?? 'default')}, chat=${String(updated.chat_rate ?? '-')}, call=${String(updated.call_rate ?? '-')}, video=${String(updated.video_rate ?? '-')}, featured=${String(updated.is_featured)})`,
            },
        });
        return {
            before: {
                ...existing,
                astrologer_id: String(existing.astrologer_id),
            },
            after: {
                astrologer_id: String(updated.astrologer_id),
                commission_percentage: updated.commission_percentage,
                chat_rate: updated.chat_rate,
                call_rate: updated.call_rate,
                video_rate: updated.video_rate,
                is_featured: updated.is_featured,
                rate_tier_label: updated.rate_tier_label,
                admin_notes: updated.admin_notes,
            },
        };
    }
}
exports.AstrologerService = AstrologerService;
exports.astrologerService = new AstrologerService();
