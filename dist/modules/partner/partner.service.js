"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.partnerService = exports.PartnerService = void 0;
const crypto_1 = require("crypto");
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const agora_token_util_1 = require("./agora-token.util");
const TDS_PERCENTAGE = 10;
const MIN_WITHDRAWAL_INR = 100;
function generateApplicationToken() {
    const num = Math.floor(100000 + Math.random() * 900000);
    return `#AP-${num}`;
}
function maskAccountNumber(accountNumber) {
    if (!accountNumber || accountNumber.length < 4)
        return '••••';
    return `•••• ${accountNumber.slice(-4)}`;
}
function resolveNextRoute(onboardingStatus, liveWelcomeAcknowledged) {
    switch (onboardingStatus) {
        case 'SUBMITTED':
        case 'UNDER_REVIEW':
        case 'SHORTLISTED_UNSCHEDULED':
        case 'INTERVIEW_SCHEDULED':
            return '/(onboarding)/application-status';
        case 'INTERVIEW_PENDING_RESULT':
            return '/(onboarding)/interview-pending';
        case 'NOT_SHORTLISTED':
        case 'REJECTED':
            return '/(review)/not-shortlisted';
        case 'INTERVIEW_CLEARED':
            return '/(review)/interview-cleared';
        case 'FINAL_VERIFICATION_PENDING':
        case 'ACTION_REQUIRED':
            return '/(review)/final-verification';
        case 'APPROVED':
            return liveWelcomeAcknowledged ? '/(tabs)' : '/(review)/verified-live';
        default:
            return '/(onboarding)/basic-identity';
    }
}
class PartnerService {
    async getMasters() {
        const [specializations, languages] = await Promise.all([
            database_1.prisma.specializations.findMany({ orderBy: { specialization_id: 'asc' } }),
            database_1.prisma.languages.findMany({ orderBy: { language_id: 'asc' } }),
        ]);
        return {
            specializations: specializations.map((s) => ({
                specializationId: s.specialization_id,
                name: s.specialization_name,
            })),
            languages: languages.map((l) => ({
                languageId: l.language_id,
                name: l.language_name,
            })),
        };
    }
    async getBootstrap(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_specializations: { include: { specializations: true } },
                astrologer_languages: { include: { languages: true } },
                astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } },
            },
        });
        if (!astrologer) {
            return {
                hasApplication: false,
                astrologerId: null,
                applicationToken: null,
                onboardingStatus: 'DRAFT',
                draftStep: 1,
                isVerified: false,
                liveWelcomeAcknowledged: false,
                nextRoute: '/(onboarding)/basic-identity',
                profile: null,
            };
        }
        const kyc = astrologer.astrologer_kyc[0] ?? null;
        return {
            hasApplication: true,
            astrologerId: Number(astrologer.astrologer_id),
            applicationToken: astrologer.application_token,
            onboardingStatus: astrologer.onboarding_status ?? 'DRAFT',
            draftStep: astrologer.draft_step ?? 1,
            isVerified: Boolean(astrologer.is_verified),
            liveWelcomeAcknowledged: Boolean(astrologer.live_welcome_acknowledged),
            nextRoute: resolveNextRoute(astrologer.onboarding_status, astrologer.live_welcome_acknowledged),
            profile: {
                displayName: astrologer.display_name,
                legalName: astrologer.legal_name,
                gender: astrologer.gender,
                dateOfBirth: astrologer.date_of_birth,
                city: astrologer.city,
                state: astrologer.state,
                experienceYears: astrologer.experience_years ?? 0,
                learningSource: astrologer.learning_source,
                qualification: astrologer.qualification,
                instituteOrGuruName: astrologer.institute_or_guru_name,
                dailyHoursAvailable: astrologer.daily_hours_available ?? 6,
                hasFullTimeJob: Boolean(astrologer.has_full_time_job),
                activeOnAnotherApp: Boolean(astrologer.active_on_another_app),
                profileImage: astrologer.profile_image,
                instagramUrl: astrologer.instagram_url,
                youtubeUrl: astrologer.youtube_url,
                aboutMe: astrologer.about_me,
                topSpecialties: astrologer.top_specialties ?? [],
                skills: astrologer.astrologer_specializations.map((s) => s.specializations.specialization_name),
                languages: astrologer.astrologer_languages.map((l) => l.languages.language_name),
                chatRate: Number(astrologer.chat_rate ?? 0),
                callRate: Number(astrologer.call_rate ?? 0),
                videoRate: Number(astrologer.video_rate ?? 0),
                rateTierLabel: astrologer.rate_tier_label ?? 'Tier 1',
                chatConsultationsEnabled: astrologer.chat_consultations_enabled ?? true,
                audioConsultationsEnabled: astrologer.audio_consultations_enabled ?? true,
                videoConsultationsEnabled: astrologer.video_consultations_enabled ?? true,
                preferredShift: astrologer.preferred_shift ?? 'EVENING',
                isOnline: Boolean(astrologer.is_online),
                kyc: kyc
                    ? {
                        panNumber: kyc.pan_number,
                        aadhaarMasked: kyc.aadhaar_masked,
                        digilockerVerified: Boolean(kyc.digilocker_verified),
                        accountHolderName: kyc.account_holder_name,
                        accountNumberMasked: maskAccountNumber(kyc.account_number),
                        bankName: kyc.bank_name,
                        ifscCode: kyc.ifsc_code,
                        pennyDropStatus: kyc.penny_drop_status ?? 'PENDING',
                        verificationStatus: kyc.verification_status ?? 'PENDING',
                    }
                    : null,
            },
        };
    }
    async saveApplicationDraft(userId, input) {
        const existing = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        const parsedDob = input.dateOfBirth && !Number.isNaN(Date.parse(input.dateOfBirth))
            ? new Date(input.dateOfBirth)
            : undefined;
        const dataPayload = {
            ...(input.draftStep !== undefined && { draft_step: input.draftStep }),
            ...(input.displayName !== undefined && { display_name: input.displayName }),
            ...(input.legalName !== undefined && { legal_name: input.legalName }),
            ...(parsedDob !== undefined && { date_of_birth: parsedDob }),
            ...(input.gender !== undefined && { gender: input.gender }),
            ...(input.city !== undefined && { city: input.city }),
            ...(input.state !== undefined && { state: input.state }),
            ...(input.experienceYears !== undefined && {
                experience_years: input.experienceYears,
            }),
            ...(input.learningSource !== undefined && {
                learning_source: input.learningSource,
            }),
            ...(input.qualification !== undefined && {
                qualification: input.qualification,
            }),
            ...(input.instituteOrGuruName !== undefined && {
                institute_or_guru_name: input.instituteOrGuruName,
            }),
            ...(input.dailyHoursAvailable !== undefined && {
                daily_hours_available: input.dailyHoursAvailable,
            }),
            ...(input.hasFullTimeJob !== undefined && {
                has_full_time_job: input.hasFullTimeJob,
            }),
            ...(input.activeOnAnotherApp !== undefined && {
                active_on_another_app: input.activeOnAnotherApp,
            }),
            ...(input.profileImage !== undefined && {
                profile_image: input.profileImage,
            }),
            ...(input.instagramUrl !== undefined && {
                instagram_url: input.instagramUrl,
            }),
            ...(input.youtubeUrl !== undefined && { youtube_url: input.youtubeUrl }),
            ...(input.aboutMe !== undefined && { about_me: input.aboutMe }),
            ...(input.topSpecialties !== undefined && {
                top_specialties: input.topSpecialties,
            }),
            ...(input.termsAccepted && {
                terms_accepted_at: new Date(),
                dpdp_consent_version: input.dpdpConsentVersion ?? '1.0',
            }),
            updated_on: new Date(),
        };
        const astrologer = existing
            ? await database_1.prisma.astrologers.update({
                where: { astrologer_id: existing.astrologer_id },
                data: dataPayload,
            })
            : await database_1.prisma.astrologers.create({
                data: {
                    user_id: userId,
                    display_name: input.displayName || input.legalName || 'Partner',
                    onboarding_status: 'DRAFT',
                    ...dataPayload,
                },
            });
        if (input.specializationNames && input.specializationNames.length > 0) {
            const specs = await database_1.prisma.specializations.findMany({
                where: { specialization_name: { in: input.specializationNames } },
            });
            await database_1.prisma.astrologer_specializations.deleteMany({
                where: { astrologer_id: astrologer.astrologer_id },
            });
            if (specs.length > 0) {
                await database_1.prisma.astrologer_specializations.createMany({
                    data: specs.map((s) => ({
                        astrologer_id: astrologer.astrologer_id,
                        specialization_id: s.specialization_id,
                    })),
                    skipDuplicates: true,
                });
            }
        }
        if (input.languageNames && input.languageNames.length > 0) {
            const langs = await database_1.prisma.languages.findMany({
                where: { language_name: { in: input.languageNames } },
            });
            await database_1.prisma.astrologer_languages.deleteMany({
                where: { astrologer_id: astrologer.astrologer_id },
            });
            if (langs.length > 0) {
                await database_1.prisma.astrologer_languages.createMany({
                    data: langs.map((l) => ({
                        astrologer_id: astrologer.astrologer_id,
                        language_id: l.language_id,
                    })),
                    skipDuplicates: true,
                });
            }
        }
        return {
            astrologerId: Number(astrologer.astrologer_id),
            onboardingStatus: astrologer.onboarding_status,
            draftStep: astrologer.draft_step,
            displayName: astrologer.display_name,
        };
    }
    async submitApplication(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('No partner application draft found');
        }
        const token = astrologer.application_token || generateApplicationToken();
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: {
                application_token: token,
                onboarding_status: 'SUBMITTED',
                submitted_at: new Date(),
                updated_on: new Date(),
            },
        });
        await database_1.prisma.astrologer_status_history.create({
            data: {
                astrologer_id: astrologer.astrologer_id,
                from_status: astrologer.onboarding_status ?? 'DRAFT',
                to_status: 'SUBMITTED',
                actor_id: userId,
                actor_role: 'ASTROLOGER',
                reason: 'Partner submitted 5-step onboarding application',
            },
        });
        return {
            astrologerId: Number(updated.astrologer_id),
            applicationToken: token,
            onboardingStatus: updated.onboarding_status,
            submittedAt: updated.submitted_at,
        };
    }
    async getApplicationStatus(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_interviews: {
                    orderBy: { created_at: 'desc' },
                    take: 1,
                },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner application not found');
        }
        const interview = astrologer.astrologer_interviews[0] ?? null;
        return {
            astrologerId: Number(astrologer.astrologer_id),
            applicationToken: astrologer.application_token,
            onboardingStatus: astrologer.onboarding_status ?? 'DRAFT',
            isVerified: Boolean(astrologer.is_verified),
            submittedAt: astrologer.submitted_at,
            reviewedAt: astrologer.reviewed_at,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
            rejectionReason: astrologer.rejection_reason,
            actionRequired: astrologer.onboarding_status === 'ACTION_REQUIRED'
                ? {
                    title: astrologer.action_required_title ?? 'Action Required',
                    message: astrologer.rejection_reason ??
                        'Please verify and resubmit your details.',
                    fields: astrologer.action_required_fields ?? [],
                }
                : null,
            interview: interview
                ? {
                    interviewId: interview.interview_id,
                    status: interview.status,
                    scheduledAt: interview.scheduled_at,
                    meetingUrl: interview.meeting_url,
                    officialCallerNumbers: interview.official_caller_nos,
                    shortlistedAt: interview.shortlisted_at,
                    completedAt: interview.completed_at,
                }
                : null,
        };
    }
    async requestInterviewReschedule(userId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_interviews: { orderBy: { created_at: 'desc' }, take: 1 },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner application not found');
        }
        const latest = astrologer.astrologer_interviews[0];
        if (!latest) {
            throw new app_error_1.BadRequestError('No scheduled interview found to reschedule');
        }
        const updated = await database_1.prisma.astrologer_interviews.update({
            where: { interview_id: latest.interview_id },
            data: {
                status: 'RESCHEDULE_REQUESTED',
                reschedule_reason: input.reason,
                preferred_slot_note: input.preferredSlotNote,
                updated_at: new Date(),
            },
        });
        return {
            interviewId: updated.interview_id,
            status: updated.status,
            rescheduleReason: updated.reschedule_reason,
        };
    }
    async markInterviewCompleted(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                astrologer_interviews: { orderBy: { created_at: 'desc' }, take: 1 },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner application not found');
        }
        const latest = astrologer.astrologer_interviews[0];
        if (latest) {
            await database_1.prisma.astrologer_interviews.update({
                where: { interview_id: latest.interview_id },
                data: { status: 'EVALUATION_PENDING', completed_at: new Date(), updated_at: new Date() },
            });
        }
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: {
                onboarding_status: 'INTERVIEW_PENDING_RESULT',
                updated_on: new Date(),
            },
        });
        return {
            astrologerId: Number(updated.astrologer_id),
            onboardingStatus: updated.onboarding_status,
        };
    }
    async getConsultationSettings(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        return {
            chatRate: Number(astrologer.chat_rate ?? 0),
            callRate: Number(astrologer.call_rate ?? 0),
            videoRate: Number(astrologer.video_rate ?? 0),
            rateTierLabel: astrologer.rate_tier_label ?? 'Tier 1',
            currency: 'INR',
            chatConsultationsEnabled: astrologer.chat_consultations_enabled ?? true,
            audioConsultationsEnabled: astrologer.audio_consultations_enabled ?? true,
            videoConsultationsEnabled: astrologer.video_consultations_enabled ?? true,
            preferredShift: astrologer.preferred_shift ?? 'EVENING',
            isOnline: Boolean(astrologer.is_online),
        };
    }
    async updateConsultationSettings(userId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: {
                ...(input.chatRate !== undefined && { chat_rate: input.chatRate }),
                ...(input.callRate !== undefined && { call_rate: input.callRate }),
                ...(input.videoRate !== undefined && { video_rate: input.videoRate }),
                ...(input.chatConsultationsEnabled !== undefined && {
                    chat_consultations_enabled: input.chatConsultationsEnabled,
                }),
                ...(input.audioConsultationsEnabled !== undefined && {
                    audio_consultations_enabled: input.audioConsultationsEnabled,
                }),
                ...(input.videoConsultationsEnabled !== undefined && {
                    video_consultations_enabled: input.videoConsultationsEnabled,
                }),
                ...(input.preferredShift !== undefined && {
                    preferred_shift: input.preferredShift,
                }),
                ...(input.isOnline !== undefined && { is_online: input.isOnline }),
                updated_on: new Date(),
            },
        });
        return {
            chatRate: Number(updated.chat_rate ?? 0),
            callRate: Number(updated.call_rate ?? 0),
            videoRate: Number(updated.video_rate ?? 0),
            chatConsultationsEnabled: updated.chat_consultations_enabled ?? true,
            audioConsultationsEnabled: updated.audio_consultations_enabled ?? true,
            videoConsultationsEnabled: updated.video_consultations_enabled ?? true,
            preferredShift: updated.preferred_shift ?? 'EVENING',
            isOnline: Boolean(updated.is_online),
        };
    }
    async updateKycAndBank(userId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: { astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } } },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const existingKyc = astrologer.astrologer_kyc[0];
        const data = {
            ...(input.panNumber !== undefined && { pan_number: input.panNumber }),
            ...(input.aadhaarMasked !== undefined && {
                aadhaar_masked: input.aadhaarMasked,
            }),
            ...(input.digilockerVerified !== undefined && {
                digilocker_verified: input.digilockerVerified,
                digilocker_verified_at: input.digilockerVerified ? new Date() : null,
            }),
            ...(input.accountHolderName !== undefined && {
                account_holder_name: input.accountHolderName,
            }),
            ...(input.accountNumber !== undefined && {
                account_number: input.accountNumber,
            }),
            ...(input.bankName !== undefined && { bank_name: input.bankName }),
            ...(input.ifscCode !== undefined && { ifsc_code: input.ifscCode }),
            ...(input.payoutMethod !== undefined && {
                payout_method: input.payoutMethod,
            }),
            ...(input.upiId !== undefined && { upi_id: input.upiId }),
            updated_on: new Date(),
        };
        const kyc = existingKyc
            ? await database_1.prisma.astrologer_kyc.update({
                where: { astrologer_kyc_id: existingKyc.astrologer_kyc_id },
                data,
            })
            : await database_1.prisma.astrologer_kyc.create({
                data: {
                    astrologer_id: astrologer.astrologer_id,
                    ...data,
                },
            });
        return {
            kycId: Number(kyc.astrologer_kyc_id),
            panNumber: kyc.pan_number,
            aadhaarMasked: kyc.aadhaar_masked,
            digilockerVerified: Boolean(kyc.digilocker_verified),
            accountHolderName: kyc.account_holder_name,
            accountNumberMasked: maskAccountNumber(kyc.account_number),
            bankName: kyc.bank_name,
            ifscCode: kyc.ifsc_code,
            pennyDropStatus: kyc.penny_drop_status ?? 'PENDING',
            verificationStatus: kyc.verification_status ?? 'PENDING',
        };
    }
    async submitFinalVerification(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: {
                onboarding_status: 'FINAL_VERIFICATION_PENDING',
                updated_on: new Date(),
            },
        });
        await database_1.prisma.astrologer_status_history.create({
            data: {
                astrologer_id: astrologer.astrologer_id,
                from_status: astrologer.onboarding_status ?? 'INTERVIEW_CLEARED',
                to_status: 'FINAL_VERIFICATION_PENDING',
                actor_id: userId,
                actor_role: 'ASTROLOGER',
                reason: 'Submitted post-interview profile, KYC, and bank details',
            },
        });
        return {
            astrologerId: Number(updated.astrologer_id),
            onboardingStatus: updated.onboarding_status,
        };
    }
    async acknowledgeLiveWelcome(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: { live_welcome_acknowledged: true, updated_on: new Date() },
        });
        return { liveWelcomeAcknowledged: true };
    }
    async computeWithdrawableBalance(astrologerId) {
        const [chatAgg, withdrawalAgg] = await Promise.all([
            database_1.prisma.chat_sessions.aggregate({
                where: { astrologer_id: astrologerId, status: 'COMPLETED' },
                _sum: { astrologer_earning: true },
            }),
            database_1.prisma.astrologer_withdrawals.aggregate({
                where: {
                    astrologer_id: astrologerId,
                    status: { in: ['REQUESTED', 'PROCESSING', 'CREDITED'] },
                },
                _sum: { gross_amount: true },
            }),
        ]);
        const earned = Number(chatAgg._sum.astrologer_earning ?? 0);
        const withdrawn = Number(withdrawalAgg._sum.gross_amount ?? 0);
        return Math.max(0, Number((earned - withdrawn).toFixed(2)));
    }
    async getDashboard(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const [todayChatAgg, pendingRequestsCount, withdrawableBalance] = await Promise.all([
            database_1.prisma.chat_sessions.aggregate({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'COMPLETED',
                    ended_at: { gte: startOfToday },
                },
                _sum: { astrologer_earning: true },
                _count: { chat_session_id: true },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'PENDING',
                },
            }),
            this.computeWithdrawableBalance(astrologer.astrologer_id),
        ]);
        return {
            astrologerId: Number(astrologer.astrologer_id),
            displayName: astrologer.display_name,
            isVerified: Boolean(astrologer.is_verified),
            onboardingStatus: astrologer.onboarding_status ?? 'DRAFT',
            isOnline: Boolean(astrologer.is_online),
            chatConsultationsEnabled: astrologer.chat_consultations_enabled ?? true,
            audioConsultationsEnabled: astrologer.audio_consultations_enabled ?? true,
            videoConsultationsEnabled: astrologer.video_consultations_enabled ?? true,
            rateTierLabel: astrologer.rate_tier_label ?? 'Tier 1',
            rates: {
                chatRate: Number(astrologer.chat_rate ?? 0),
                callRate: Number(astrologer.call_rate ?? 0),
                videoRate: Number(astrologer.video_rate ?? 0),
            },
            metrics: {
                todaysEarnings: Number(todayChatAgg._sum.astrologer_earning ?? 0),
                chatsToday: todayChatAgg._count.chat_session_id,
                audioCallsToday: 0,
                videoCallsToday: 0,
                pendingRequestsCount,
                withdrawableBalance,
                totalEarnings: Number(astrologer.total_earnings ?? 0),
                avgRating: Number(astrologer.avg_rating ?? 0),
                totalReviews: astrologer.total_reviews ?? 0,
            },
        };
    }
    async getEarnings(userId, period, page, limit) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const since = new Date();
        if (period === 'TODAY') {
            since.setHours(0, 0, 0, 0);
        }
        else if (period === 'WEEK') {
            since.setDate(since.getDate() - 7);
        }
        else {
            since.setDate(since.getDate() - 30);
        }
        const where = {
            astrologer_id: astrologer.astrologer_id,
            status: 'COMPLETED',
            ended_at: { gte: since },
        };
        const [withdrawableBalance, totalCount, periodAgg, sessions] = await Promise.all([
            this.computeWithdrawableBalance(astrologer.astrologer_id),
            database_1.prisma.chat_sessions.count({ where }),
            database_1.prisma.chat_sessions.aggregate({
                where,
                _sum: { astrologer_earning: true },
            }),
            database_1.prisma.chat_sessions.findMany({
                where,
                include: {
                    customer: { select: { full_name: true } },
                },
                orderBy: { ended_at: 'desc' },
                skip: (page - 1) * limit,
                take: limit,
            }),
        ]);
        return {
            currency: 'INR',
            withdrawableBalance,
            period,
            periodTotal: Number(periodAgg._sum.astrologer_earning ?? 0),
            periodSessionsCount: totalCount,
            credits: sessions.map((s) => ({
                sessionId: s.chat_session_id,
                clientName: s.customer?.full_name || 'Client',
                mode: 'CHAT',
                durationMinutes: s.billable_minutes ?? 0,
                astrologerEarning: Number(s.astrologer_earning ?? 0),
                completedAt: s.ended_at,
            })),
            pagination: {
                page,
                limit,
                total: totalCount,
                hasMore: page * limit < totalCount,
            },
        };
    }
    async createWithdrawal(userId, input, headerIdempotencyKey) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: { astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } } },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        if (input.amount < MIN_WITHDRAWAL_INR) {
            throw new app_error_1.BadRequestError(`Minimum withdrawal amount is ₹${MIN_WITHDRAWAL_INR}`, 'MIN_WITHDRAWAL_NOT_MET');
        }
        const idempotencyKey = headerIdempotencyKey || input.idempotencyKey || (0, crypto_1.randomUUID)();
        const existing = await database_1.prisma.astrologer_withdrawals.findUnique({
            where: { idempotency_key: idempotencyKey },
        });
        if (existing) {
            return {
                withdrawalId: existing.withdrawal_id,
                grossAmount: Number(existing.gross_amount),
                tdsPercentage: Number(existing.tds_percentage),
                tdsAmount: Number(existing.tds_amount),
                netPayoutAmount: Number(existing.net_payout_amount),
                status: existing.status,
                requestedAt: existing.requested_at,
                idempotentReplay: true,
            };
        }
        const kyc = astrologer.astrologer_kyc[0];
        if (!kyc || !kyc.account_number || !kyc.ifsc_code) {
            throw new app_error_1.BadRequestError('Please complete your bank payout details before withdrawing', 'BANK_DETAILS_REQUIRED');
        }
        const withdrawable = await this.computeWithdrawableBalance(astrologer.astrologer_id);
        if (input.amount > withdrawable) {
            throw new app_error_1.BadRequestError(`Insufficient withdrawable balance (available: ₹${withdrawable})`, 'INSUFFICIENT_BALANCE');
        }
        const tdsAmount = Number(((input.amount * TDS_PERCENTAGE) / 100).toFixed(2));
        const netPayoutAmount = Number((input.amount - tdsAmount).toFixed(2));
        const created = await database_1.prisma.astrologer_withdrawals.create({
            data: {
                astrologer_id: astrologer.astrologer_id,
                idempotency_key: idempotencyKey,
                gross_amount: input.amount,
                tds_percentage: TDS_PERCENTAGE,
                tds_amount: tdsAmount,
                net_payout_amount: netPayoutAmount,
                payout_method: kyc.payout_method ?? 'BANK_TRANSFER',
                bank_snapshot: {
                    accountHolderName: kyc.account_holder_name,
                    maskedAccountNumber: maskAccountNumber(kyc.account_number),
                    bankName: kyc.bank_name,
                    ifscCode: kyc.ifsc_code,
                },
                status: 'REQUESTED',
            },
        });
        return {
            withdrawalId: created.withdrawal_id,
            grossAmount: Number(created.gross_amount),
            tdsPercentage: Number(created.tds_percentage),
            tdsAmount: Number(created.tds_amount),
            netPayoutAmount: Number(created.net_payout_amount),
            status: created.status,
            estimatedSettlementHours: '24-48',
            remainingWithdrawableBalance: Number((withdrawable - input.amount).toFixed(2)),
            requestedAt: created.requested_at,
        };
    }
    async listWithdrawals(userId, page, limit) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const [total, rows] = await Promise.all([
            database_1.prisma.astrologer_withdrawals.count({
                where: { astrologer_id: astrologer.astrologer_id },
            }),
            database_1.prisma.astrologer_withdrawals.findMany({
                where: { astrologer_id: astrologer.astrologer_id },
                orderBy: { requested_at: 'desc' },
                skip: (page - 1) * limit,
                take: limit,
            }),
        ]);
        return {
            items: rows.map((r) => ({
                withdrawalId: r.withdrawal_id,
                grossAmount: Number(r.gross_amount),
                tdsAmount: Number(r.tds_amount),
                netPayoutAmount: Number(r.net_payout_amount),
                status: r.status,
                utrReference: r.utr_reference,
                requestedAt: r.requested_at,
                processedAt: r.processed_at,
            })),
            pagination: { page, limit, total, hasMore: page * limit < total },
        };
    }
    async getSessionKundli(userId, sessionId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const session = await database_1.prisma.chat_sessions.findFirst({
            where: {
                chat_session_id: sessionId,
                astrologer_id: astrologer.astrologer_id,
            },
            include: {
                customer: {
                    select: {
                        full_name: true,
                        customer_details_customer_details_user_idTousers: true,
                    },
                },
            },
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found for this partner');
        }
        const kundli = await database_1.prisma.kundli_profiles.findFirst({
            where: { user_id: session.customer_user_id, is_active: true },
            orderBy: [{ is_default: 'desc' }, { created_on: 'desc' }],
        });
        const details = session.customer?.customer_details_customer_details_user_idTousers;
        return {
            sessionId: session.chat_session_id,
            customerName: session.customer?.full_name || 'Client',
            personName: kundli?.person_name || session.customer?.full_name || 'Client',
            gender: kundli?.gender || details?.gender || null,
            dateOfBirth: kundli?.date_of_birth || details?.date_of_birth || null,
            timeOfBirth: kundli?.time_of_birth || details?.time_of_birth || null,
            placeOfBirth: kundli?.place_of_birth || details?.place_of_birth || null,
            timezone: kundli?.timezone || 'Asia/Kolkata',
        };
    }
    async listNotifications(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer)
            return [];
        const items = await database_1.prisma.partner_notifications.findMany({
            where: { astrologer_id: astrologer.astrologer_id },
            orderBy: { created_at: 'desc' },
            take: 50,
        });
        return items.map((n) => ({
            notificationId: n.notification_id,
            category: n.category,
            title: n.title,
            body: n.body,
            deepLink: n.deep_link,
            isRead: n.is_read,
            createdAt: n.created_at,
        }));
    }
    async createSupportTicket(userId, input) {
        const ticketNumber = `PTKT-${Math.floor(100000 + Math.random() * 900000)}`;
        const ticket = await database_1.prisma.support_tickets.create({
            data: {
                ticket_number: ticketNumber,
                user_id: userId,
                category: input.category,
                subject: input.subject,
                description: input.description,
                status: 'OPEN',
                priority: 'MEDIUM',
            },
        });
        const whatsappText = encodeURIComponent(`Namaste Dharma Darshan Partner Support, I raised ticket ${ticketNumber}: ${input.subject}`);
        return {
            ticketId: ticket.id,
            ticketNumber: ticket.ticket_number,
            status: ticket.status,
            whatsappDeepLink: `https://wa.me/917316917284?text=${whatsappText}`,
        };
    }
    async issueRtcToken(userId, input) {
        const uid = input.uid ?? Number(userId % BigInt(2147483647));
        return (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName: input.channelName,
            uid,
            role: input.role ?? 'publisher',
        });
    }
    async acceptCallSession(userId, sessionId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const mode = input.mode ?? 'AUDIO';
        const channelName = `consultation_${sessionId}`;
        const uid = Number(astrologer.astrologer_id % BigInt(2147483647)) + 100000;
        const rtc = (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName,
            uid,
            role: 'publisher',
        });
        await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: { is_busy: true, updated_on: new Date() },
        });
        return {
            sessionId,
            mode,
            status: 'ACTIVE',
            ratePerMinute: Number(mode === 'VIDEO'
                ? (astrologer.video_rate ?? 0)
                : (astrologer.call_rate ?? 0)),
            rtc,
        };
    }
    async endCallSession(userId, sessionId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        await database_1.prisma.astrologers.update({
            where: { astrologer_id: astrologer.astrologer_id },
            data: { is_busy: false, updated_on: new Date() },
        });
        return {
            sessionId,
            status: 'ENDED',
            reason: input.reason ?? 'ASTROLOGER_ENDED',
            endedAt: new Date().toISOString(),
        };
    }
}
exports.PartnerService = PartnerService;
exports.partnerService = new PartnerService();
