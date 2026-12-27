"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.partnerService = exports.PartnerService = void 0;
const crypto_1 = require("crypto");
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const client_1 = require("@prisma/client");
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const supabase_storage_service_1 = require("../../common/storage/supabase-storage.service");
const kyc_masking_util_1 = require("../astrologers/kyc-masking.util");
const agora_token_util_1 = require("./agora-token.util");
const calls_routes_1 = require("../calls/calls.routes");
const presence_service_1 = require("../astrologer-presence/services/presence.service");
const presence_repository_1 = require("../astrologer-presence/repositories/presence.repository");
const astrologer_eligibility_1 = require("../astrologer-auth/astrologer-eligibility");
const TDS_PERCENTAGE = 10;
const MIN_WITHDRAWAL_INR = 100;
const EDITABLE_DRAFT_STATUSES = new Set([
    'DRAFT',
    'IN_PROGRESS',
    'ACTION_REQUIRED',
    'INTERVIEW_CLEARED',
    'FINAL_VERIFICATION_PENDING',
    'SELECTED',
    'APPROVED',
]);
const SUBMITTABLE_STATUSES = new Set(['DRAFT', 'IN_PROGRESS', 'ACTION_REQUIRED']);
const application_token_1 = require("../../common/utils/application-token");
function maskAccountNumber(accountNumber) {
    if (!accountNumber || accountNumber.length < 4)
        return '••••';
    return `•••• ${accountNumber.slice(-4)}`;
}
function computeProfileCompletion(astro) {
    let score = 0;
    if (astro.display_name && astro.display_name !== 'Partner')
        score += 15;
    if (astro.legal_name || astro.gender || astro.date_of_birth)
        score += 10;
    if (astro.city && astro.state)
        score += 10;
    if ((astro.astrologer_specializations?.length ?? 0) > 0)
        score += 15;
    if ((astro.astrologer_languages?.length ?? 0) > 0)
        score += 15;
    if ((astro.experience_years ?? 0) > 0)
        score += 10;
    if (astro.learning_source || astro.qualification)
        score += 10;
    if ((astro.daily_hours_available ?? 0) > 0)
        score += 5;
    if (astro.profile_image)
        score += 5;
    if (astro.terms_accepted_at)
        score += 5;
    return Math.min(100, score);
}
function buildApplicationSteps(canonicalStatus, astro, interview, history) {
    const findTimestamp = (statuses) => {
        const match = history.find((h) => h.to_status && statuses.includes(h.to_status));
        return match?.created_at ? match.created_at.toISOString() : null;
    };
    const rawUpper = (astro.onboarding_status || canonicalStatus || '').toUpperCase();
    const isEvaluationDone = rawUpper === 'EVALUATION_COMPLETED' ||
        rawUpper === 'INTERVIEW_CLEARED' ||
        rawUpper === 'FINAL_VERIFICATION_PENDING';
    const wasShortlisted = Boolean(interview?.shortlisted_at ||
        findTimestamp(['PROFILE_SHORTLISTED', 'SHORTLISTED_UNSCHEDULED', 'INTERVIEW_SCHEDULED']));
    const wasEvaluated = Boolean(interview?.completed_at ||
        findTimestamp([
            'UNDER_EVALUATION',
            'INTERVIEW_PENDING_RESULT',
            'EVALUATION_COMPLETED',
            'INTERVIEW_CLEARED',
            'FINAL_VERIFICATION_PENDING',
        ]));
    const resolveState = (stepNumber) => {
        if (canonicalStatus === 'DRAFT') {
            return 'PENDING';
        }
        if (canonicalStatus === 'SUBMITTED' || canonicalStatus === 'UNDER_REVIEW') {
            if (stepNumber === 1)
                return 'COMPLETED';
            if (stepNumber === 2)
                return 'CURRENT';
            return 'PENDING';
        }
        if (canonicalStatus === 'ACTION_REQUIRED') {
            if (stepNumber === 1)
                return 'COMPLETED';
            if (stepNumber === 2)
                return 'ACTION_REQUIRED';
            return 'PENDING';
        }
        if (canonicalStatus === 'PROFILE_SHORTLISTED') {
            if (stepNumber <= 2)
                return 'COMPLETED';
            if (stepNumber === 3)
                return 'CURRENT';
            return 'PENDING';
        }
        if (canonicalStatus === 'UNDER_EVALUATION') {
            if (isEvaluationDone) {
                if (stepNumber <= 4)
                    return 'COMPLETED';
                return 'CURRENT';
            }
            if (stepNumber <= 3)
                return 'COMPLETED';
            if (stepNumber === 4)
                return 'CURRENT';
            return 'PENDING';
        }
        if (canonicalStatus === 'SELECTED') {
            return 'COMPLETED';
        }
        if (canonicalStatus === 'REJECTED') {
            if (stepNumber === 1)
                return 'COMPLETED';
            if (stepNumber === 2)
                return 'COMPLETED';
            if (stepNumber === 3)
                return wasShortlisted ? 'COMPLETED' : 'PENDING';
            if (stepNumber === 4)
                return wasEvaluated ? 'COMPLETED' : 'PENDING';
            return 'REJECTED';
        }
        if (canonicalStatus === 'SUSPENDED') {
            if (stepNumber <= 4)
                return 'COMPLETED';
            return 'SUSPENDED';
        }
        return 'PENDING';
    };
    const resolveBadge = (stepNumber) => {
        const st = resolveState(stepNumber);
        if (st === 'COMPLETED')
            return 'Completed';
        if (st === 'ACTION_REQUIRED')
            return 'Action Required';
        if (st === 'REJECTED')
            return 'Not Selected';
        if (st === 'SUSPENDED')
            return 'Suspended';
        if (st === 'CURRENT') {
            if (stepNumber === 5 && isEvaluationDone) {
                return 'Waiting for Approval';
            }
            return 'In Progress';
        }
        return undefined;
    };
    const step3State = resolveState(3);
    const formattedInterviewSlot = interview?.scheduled_at
        ? interview.scheduled_at.toLocaleString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            hour: '2-digit',
            minute: '2-digit',
        })
        : null;
    const interviewSubtitle = step3State === 'COMPLETED'
        ? 'Interview completed successfully.'
        : formattedInterviewSlot
            ? `Interview scheduled for ${formattedInterviewSlot}${interview?.meeting_url ? ' • Meeting link available below' : ''}`
            : canonicalStatus === 'PROFILE_SHORTLISTED'
                ? 'Profile shortlisted — interview schedule and meeting link will appear below.'
                : 'Shortlisted profiles are invited for a live interview.';
    const finalTitle = canonicalStatus === 'REJECTED'
        ? 'Application Not Selected'
        : canonicalStatus === 'SUSPENDED'
            ? 'Account Suspended'
            : 'Selected & Go Live';
    const finalSubtitle = canonicalStatus === 'REJECTED'
        ? astro.rejection_reason || 'You may reapply once the cooling-off period completes.'
        : canonicalStatus === 'SUSPENDED'
            ? astro.admin_notes || 'Consultation access is temporarily restricted. Contact support.'
            : canonicalStatus === 'SELECTED'
                ? 'Congratulations! You are approved — complete your profile to go Live.'
                : isEvaluationDone
                    ? 'Evaluation completed. Waiting for final approval from admin.'
                    : 'Once approved, complete your profile to unlock the Astrologer Dashboard.';
    return [
        {
            key: 'SUBMITTED',
            stepNumber: 1,
            title: 'Application Submitted',
            subtitle: canonicalStatus === 'DRAFT'
                ? 'Submit your completed onboarding application.'
                : 'Application submitted and received by our team.',
            state: resolveState(1),
            badgeLabel: resolveBadge(1),
            completedAt: (astro.submitted_at ? astro.submitted_at.toISOString() : null) ||
                findTimestamp(['SUBMITTED']),
        },
        {
            key: 'UNDER_REVIEW',
            stepNumber: 2,
            title: canonicalStatus === 'ACTION_REQUIRED' ? 'Action Required' : 'Profile Under Review',
            subtitle: canonicalStatus === 'ACTION_REQUIRED'
                ? astro.action_required_title ||
                    astro.admin_notes ||
                    'Please update the highlighted details and resubmit.'
                : resolveState(2) === 'COMPLETED'
                    ? 'Initial profile review completed.'
                    : canonicalStatus === 'UNDER_REVIEW' || canonicalStatus === 'SUBMITTED'
                        ? 'Our onboarding panel is reviewing your credentials and documents.'
                        : 'Admin panel reviews expertise, experience & documents.',
            state: resolveState(2),
            badgeLabel: resolveBadge(2),
            completedAt: resolveState(2) === 'COMPLETED'
                ? findTimestamp(['PROFILE_SHORTLISTED', 'SHORTLISTED_UNSCHEDULED', 'UNDER_REVIEW'])
                : findTimestamp(['UNDER_REVIEW', 'ACTION_REQUIRED']),
        },
        {
            key: 'PROFILE_SHORTLISTED',
            stepNumber: 3,
            title: 'Shortlisted & Interview',
            subtitle: interviewSubtitle,
            state: step3State,
            badgeLabel: resolveBadge(3),
            completedAt: step3State === 'COMPLETED'
                ? (interview?.completed_at ? interview.completed_at.toISOString() : null) ||
                    findTimestamp(['UNDER_EVALUATION', 'INTERVIEW_PENDING_RESULT', 'EVALUATION_COMPLETED'])
                : (interview?.shortlisted_at ? interview.shortlisted_at.toISOString() : null) ||
                    findTimestamp(['PROFILE_SHORTLISTED', 'SHORTLISTED_UNSCHEDULED', 'INTERVIEW_SCHEDULED']),
        },
        {
            key: 'UNDER_EVALUATION',
            stepNumber: 4,
            title: 'Final Evaluation',
            subtitle: resolveState(4) === 'COMPLETED'
                ? 'Evaluation completed.'
                : canonicalStatus === 'UNDER_EVALUATION'
                    ? 'Interview completed — final evaluation is currently in progress.'
                    : 'Post-interview assessment and final evaluation.',
            state: resolveState(4),
            badgeLabel: resolveBadge(4),
            completedAt: resolveState(4) === 'COMPLETED'
                ? findTimestamp(['EVALUATION_COMPLETED', 'INTERVIEW_CLEARED', 'FINAL_VERIFICATION_PENDING', 'SELECTED', 'APPROVED'])
                : (interview?.completed_at ? interview.completed_at.toISOString() : null) ||
                    findTimestamp(['UNDER_EVALUATION', 'INTERVIEW_PENDING_RESULT']),
        },
        {
            key: canonicalStatus === 'REJECTED'
                ? 'REJECTED'
                : canonicalStatus === 'SUSPENDED'
                    ? 'SUSPENDED'
                    : 'SELECTED',
            stepNumber: 5,
            title: finalTitle,
            subtitle: finalSubtitle,
            state: resolveState(5),
            badgeLabel: resolveBadge(5),
            completedAt: (astro.reviewed_at ? astro.reviewed_at.toISOString() : null) ||
                findTimestamp(['SELECTED', 'APPROVED', 'REJECTED', 'SUSPENDED']),
        },
    ];
}
function computeStepProgressPercentage(steps) {
    if (!steps.length)
        return 0;
    const completedCount = steps.filter((s) => s.state === 'COMPLETED').length;
    return Math.round((completedCount / steps.length) * 100);
}
function resolveNextRoute(onboardingStatus, liveWelcomeAcknowledged) {
    const canonical = (0, astrologer_eligibility_1.normalizeApplicationStatus)(onboardingStatus);
    switch (canonical) {
        case 'DRAFT':
            return '/(onboarding)/basic-identity';
        case 'SELECTED':
            return liveWelcomeAcknowledged ? '/(tabs)' : '/(review)/public-profile';
        case 'SUBMITTED':
        case 'UNDER_REVIEW':
        case 'ACTION_REQUIRED':
        case 'PROFILE_SHORTLISTED':
        case 'UNDER_EVALUATION':
        case 'REJECTED':
        case 'SUSPENDED':
        default:
            return '/(onboarding)/application-status';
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
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true },
                },
                astrologer_specializations: { include: { specializations: true } },
                astrologer_languages: { include: { languages: true } },
                astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } },
                astrologer_interviews: { take: 1, orderBy: { created_at: 'desc' } },
                astrologer_documents: { orderBy: { created_at: 'desc' } },
                astrologer_status_history: { orderBy: { created_at: 'asc' } },
            },
        });
        if (!astrologer) {
            const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
                onboardingStatus: 'DRAFT',
                userStatus: 'ACTIVE',
                userIsActive: true,
            });
            return {
                hasApplication: false,
                astrologerId: null,
                applicationToken: null,
                onboardingStatus: 'DRAFT',
                canonicalStatus: 'DRAFT',
                draftStep: 1,
                profileCompletionPercentage: 0,
                isVerified: false,
                liveWelcomeAcknowledged: false,
                goLiveApproved: false,
                goLiveApprovedAt: null,
                nextRoute: '/(onboarding)/basic-identity',
                permissions,
                actionRequired: null,
                rejectionReason: null,
                reapplyEligibleAfter: null,
                adminRemarks: null,
                interview: null,
                steps: buildApplicationSteps('DRAFT', {}, null, []),
                profile: null,
            };
        }
        const kyc = astrologer.astrologer_kyc[0] ?? null;
        const interview = astrologer.astrologer_interviews[0] ?? null;
        const userRec = astrologer.users_astrologers_user_idTousers;
        const canonicalStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astrologer.onboarding_status);
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: astrologer.onboarding_status,
            userStatus: userRec?.status,
            userIsActive: userRec?.is_active,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
        });
        const steps = buildApplicationSteps(canonicalStatus, astrologer, interview, astrologer.astrologer_status_history);
        const stepProgressPercentage = computeStepProgressPercentage(steps);
        const profileCompletionPercentage = canonicalStatus === 'DRAFT'
            ? computeProfileCompletion(astrologer)
            : stepProgressPercentage;
        return {
            hasApplication: true,
            astrologerId: Number(astrologer.astrologer_id),
            applicationToken: astrologer.application_token,
            onboardingStatus: canonicalStatus,
            rawOnboardingStatus: astrologer.onboarding_status ?? 'DRAFT',
            canonicalStatus,
            draftStep: astrologer.draft_step ?? 1,
            profileCompletionPercentage,
            isVerified: Boolean(astrologer.is_verified),
            liveWelcomeAcknowledged: Boolean(astrologer.live_welcome_acknowledged),
            goLiveApproved: Boolean(astrologer.go_live_approved),
            goLiveApprovedAt: astrologer.go_live_approved_at ?? null,
            nextRoute: resolveNextRoute(astrologer.onboarding_status, astrologer.live_welcome_acknowledged),
            permissions,
            rejectionReason: astrologer.rejection_reason,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
            adminRemarks: astrologer.admin_notes,
            actionRequired: canonicalStatus === 'ACTION_REQUIRED'
                ? {
                    title: astrologer.action_required_title ?? 'Action Required',
                    message: astrologer.admin_notes ??
                        astrologer.rejection_reason ??
                        'Please update the requested details and resubmit your application.',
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
            steps,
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
                        cancelledChequeUrl: kyc.cancelled_cheque_url ?? null,
                        cancelledChequeName: kyc.cancelled_cheque_name ?? null,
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
            include: {
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true },
                },
            },
        });
        if (existing) {
            const currentStatus = (existing.onboarding_status || 'DRAFT').toUpperCase();
            if (!EDITABLE_DRAFT_STATUSES.has(currentStatus)) {
                throw new app_error_1.ForbiddenError(`Application cannot be edited while status is ${currentStatus}`, 'APPLICATION_LOCKED');
            }
        }
        const parsedDob = input.dateOfBirth && !Number.isNaN(Date.parse(input.dateOfBirth))
            ? new Date(input.dateOfBirth)
            : undefined;
        const basePayload = {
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
        const astrologer = await (0, application_token_1.withApplicationTokenRetry)((ensuredToken) => {
            const dataPayload = {
                application_token: ensuredToken,
                ...basePayload,
            };
            return existing
                ? database_1.prisma.astrologers.update({
                    where: { astrologer_id: existing.astrologer_id },
                    data: dataPayload,
                })
                : database_1.prisma.astrologers.create({
                    data: {
                        user_id: userId,
                        display_name: input.displayName || input.legalName || 'Partner',
                        onboarding_status: 'DRAFT',
                        ...dataPayload,
                    },
                });
        }, { existingToken: existing?.application_token });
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
        const canonicalStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astrologer.onboarding_status);
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: astrologer.onboarding_status,
            userStatus: existing?.users_astrologers_user_idTousers?.status ?? 'ACTIVE',
            userIsActive: existing?.users_astrologers_user_idTousers?.is_active ?? true,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
        });
        return {
            astrologerId: Number(astrologer.astrologer_id),
            applicationToken: astrologer.application_token,
            onboardingStatus: canonicalStatus,
            rawOnboardingStatus: astrologer.onboarding_status,
            draftStep: astrologer.draft_step,
            displayName: astrologer.display_name,
            permissions,
        };
    }
    async updatePublicProfile(userId, input) {
        const existing = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true },
                },
            },
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Partner profile not found', 'PROFILE_NOT_FOUND');
        }
        const currentStatus = (existing.onboarding_status || 'DRAFT').toUpperCase();
        if (!EDITABLE_DRAFT_STATUSES.has(currentStatus)) {
            throw new app_error_1.ForbiddenError(`Public profile cannot be edited while status is ${currentStatus}`, 'PROFILE_EDIT_LOCKED');
        }
        const updated = await database_1.prisma.astrologers.update({
            where: { astrologer_id: existing.astrologer_id },
            data: {
                display_name: input.displayName.trim(),
                ...(input.aboutMe !== undefined && { about_me: input.aboutMe.trim() }),
                ...(input.topSpecialties !== undefined && {
                    top_specialties: input.topSpecialties,
                }),
                ...(input.profileImage !== undefined && {
                    profile_image: input.profileImage,
                }),
                ...(input.instagramUrl !== undefined && {
                    instagram_url: input.instagramUrl,
                }),
                ...(input.youtubeUrl !== undefined && {
                    youtube_url: input.youtubeUrl,
                }),
                updated_on: new Date(),
            },
        });
        if (input.specializationNames && input.specializationNames.length > 0) {
            const specs = await database_1.prisma.specializations.findMany({
                where: { specialization_name: { in: input.specializationNames } },
            });
            await database_1.prisma.astrologer_specializations.deleteMany({
                where: { astrologer_id: updated.astrologer_id },
            });
            if (specs.length > 0) {
                await database_1.prisma.astrologer_specializations.createMany({
                    data: specs.map((s) => ({
                        astrologer_id: updated.astrologer_id,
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
                where: { astrologer_id: updated.astrologer_id },
            });
            if (langs.length > 0) {
                await database_1.prisma.astrologer_languages.createMany({
                    data: langs.map((l) => ({
                        astrologer_id: updated.astrologer_id,
                        language_id: l.language_id,
                    })),
                    skipDuplicates: true,
                });
            }
        }
        return {
            astrologerId: Number(updated.astrologer_id),
            displayName: updated.display_name,
            aboutMe: updated.about_me ?? '',
            topSpecialties: updated.top_specialties ?? [],
            profileImage: updated.profile_image,
            onboardingStatus: (0, astrologer_eligibility_1.normalizeApplicationStatus)(updated.onboarding_status),
        };
    }
    async submitApplication(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true },
                },
                astrologer_specializations: true,
                astrologer_languages: true,
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('No partner application draft found', 'APPLICATION_NOT_FOUND');
        }
        const currentStatus = (astrologer.onboarding_status || 'DRAFT').toUpperCase();
        if (!SUBMITTABLE_STATUSES.has(currentStatus)) {
            throw new app_error_1.BadRequestError(`Application cannot be submitted while in status ${currentStatus}`, 'INVALID_STATUS_FOR_SUBMIT');
        }
        if (!astrologer.display_name || astrologer.display_name.trim().length < 2) {
            throw new app_error_1.BadRequestError('Please provide your display name before submitting the application.', 'INCOMPLETE_PROFILE');
        }
        const isResubmission = currentStatus === 'ACTION_REQUIRED';
        const updated = await (0, application_token_1.withApplicationTokenRetry)((token) => database_1.prisma.$transaction(async (tx) => {
            const saved = await tx.astrologers.update({
                where: { astrologer_id: astrologer.astrologer_id },
                data: {
                    application_token: token,
                    onboarding_status: 'SUBMITTED',
                    action_required_title: null,
                    action_required_fields: [],
                    submitted_at: new Date(),
                    updated_on: new Date(),
                },
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologer.astrologer_id,
                    from_status: currentStatus,
                    to_status: 'SUBMITTED',
                    actor_id: userId,
                    actor_role: 'ASTROLOGER',
                    reason: isResubmission
                        ? 'Partner updated requested details and resubmitted application'
                        : 'Partner submitted 5-step onboarding application',
                },
            });
            return saved;
        }), { existingToken: astrologer.application_token });
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: updated.onboarding_status,
            userStatus: astrologer.users_astrologers_user_idTousers?.status ?? 'ACTIVE',
            userIsActive: astrologer.users_astrologers_user_idTousers?.is_active ?? true,
            reapplyEligibleAfter: updated.reapply_eligible_after,
        });
        return {
            astrologerId: Number(updated.astrologer_id),
            applicationToken: updated.application_token,
            onboardingStatus: 'SUBMITTED',
            rawOnboardingStatus: updated.onboarding_status,
            submittedAt: updated.submitted_at,
            permissions,
        };
    }
    async getApplicationStatus(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true, full_name: true, mobile_no: true },
                },
                astrologer_interviews: {
                    orderBy: { created_at: 'desc' },
                    take: 1,
                },
                astrologer_documents: {
                    orderBy: { created_at: 'desc' },
                },
                astrologer_specializations: {
                    include: { specializations: true },
                },
                astrologer_languages: {
                    include: { languages: true },
                },
                astrologer_status_history: {
                    orderBy: { created_at: 'desc' },
                },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner application not found', 'APPLICATION_NOT_FOUND');
        }
        const interview = astrologer.astrologer_interviews[0] ?? null;
        const userRec = astrologer.users_astrologers_user_idTousers;
        const canonicalStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astrologer.onboarding_status);
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: astrologer.onboarding_status,
            userStatus: userRec?.status,
            userIsActive: userRec?.is_active,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
        });
        const historyAsc = [...astrologer.astrologer_status_history].reverse();
        const steps = buildApplicationSteps(canonicalStatus, astrologer, interview, historyAsc);
        const stepProgressPercentage = computeStepProgressPercentage(steps);
        const profileCompletionPercentage = canonicalStatus === 'DRAFT'
            ? computeProfileCompletion(astrologer)
            : stepProgressPercentage;
        // Ensure application token always exists for submitted/in-progress display
        let applicationToken = astrologer.application_token;
        if (!applicationToken) {
            const updatedTokenRow = await (0, application_token_1.withApplicationTokenRetry)((token) => database_1.prisma.astrologers.update({
                where: { astrologer_id: astrologer.astrologer_id },
                data: { application_token: token },
                select: { application_token: true },
            })).catch(() => null);
            applicationToken = updatedTokenRow?.application_token ?? null;
        }
        return {
            applicationId: Number(astrologer.astrologer_id),
            astrologerId: Number(astrologer.astrologer_id),
            applicationToken,
            onboardingStatus: canonicalStatus,
            rawOnboardingStatus: astrologer.onboarding_status ?? 'DRAFT',
            draftStep: astrologer.draft_step ?? 1,
            profileCompletionPercentage,
            isVerified: Boolean(astrologer.is_verified),
            liveWelcomeAcknowledged: Boolean(astrologer.live_welcome_acknowledged),
            goLiveApproved: Boolean(astrologer.go_live_approved),
            goLiveApprovedAt: astrologer.go_live_approved_at ?? null,
            submittedAt: astrologer.submitted_at,
            reviewedAt: astrologer.reviewed_at,
            reapplyEligibleAfter: astrologer.reapply_eligible_after,
            canReapply: permissions.canReapply,
            rejectionReason: astrologer.rejection_reason,
            adminRemarks: astrologer.admin_notes,
            permissions,
            actionRequired: canonicalStatus === 'ACTION_REQUIRED'
                ? {
                    title: astrologer.action_required_title ?? 'Action Required',
                    message: astrologer.admin_notes ??
                        astrologer.rejection_reason ??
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
            documents: astrologer.astrologer_documents.map((d) => ({
                documentId: d.document_id,
                documentType: d.document_type,
                documentName: d.document_name,
                fileUrl: d.file_url,
                verificationStatus: d.verification_status ?? 'PENDING_REVIEW',
                rejectionReason: d.rejection_reason,
                uploadedAt: d.created_at,
            })),
            steps,
            history: astrologer.astrologer_status_history.map((h) => ({
                id: h.id,
                fromStatus: h.from_status,
                toStatus: h.to_status,
                actorRole: h.actor_role,
                reason: h.reason,
                createdAt: h.created_at,
            })),
        };
    }
    async reapplyApplication(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { status: true, is_active: true },
                },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner application not found', 'APPLICATION_NOT_FOUND');
        }
        const canonicalStatus = (0, astrologer_eligibility_1.normalizeApplicationStatus)(astrologer.onboarding_status);
        if (canonicalStatus !== 'REJECTED') {
            throw new app_error_1.BadRequestError('Only rejected applications can be reopened for re-application.', 'INVALID_STATUS_FOR_REAPPLY');
        }
        const now = new Date();
        if (astrologer.reapply_eligible_after && astrologer.reapply_eligible_after > now) {
            throw new app_error_1.ForbiddenError(`You are eligible to reapply after ${astrologer.reapply_eligible_after.toISOString().split('T')[0]}.`, 'REAPPLY_NOT_ELIGIBLE');
        }
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const saved = await tx.astrologers.update({
                where: { astrologer_id: astrologer.astrologer_id },
                data: {
                    onboarding_status: 'DRAFT',
                    draft_step: 1,
                    rejection_reason: null,
                    reapply_eligible_after: null,
                    action_required_title: null,
                    action_required_fields: [],
                    updated_on: new Date(),
                },
            });
            await tx.astrologer_status_history.create({
                data: {
                    astrologer_id: astrologer.astrologer_id,
                    from_status: astrologer.onboarding_status ?? 'REJECTED',
                    to_status: 'DRAFT',
                    actor_id: userId,
                    actor_role: 'ASTROLOGER',
                    reason: 'Applicant reopened rejected application as draft after eligibility period',
                },
            });
            return saved;
        });
        const permissions = (0, astrologer_eligibility_1.computeAstrologerPermissions)({
            onboardingStatus: updated.onboarding_status,
            userStatus: astrologer.users_astrologers_user_idTousers?.status ?? 'ACTIVE',
            userIsActive: astrologer.users_astrologers_user_idTousers?.is_active ?? true,
        });
        return {
            astrologerId: Number(updated.astrologer_id),
            applicationToken: updated.application_token,
            onboardingStatus: 'DRAFT',
            draftStep: updated.draft_step ?? 1,
            permissions,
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
    async updateConsultationSettings(userId, input, preloadedAstrologerId) {
        const [astrologer, precheckedActiveConsult] = await Promise.all([
            database_1.prisma.astrologers.findUnique({
                where: { user_id: userId },
                include: {
                    astrologer_presence: true,
                    users_astrologers_user_idTousers: {
                        select: { user_id: true, status: true, is_active: true },
                    },
                },
            }),
            preloadedAstrologerId && input.isOnline === true
                ? presence_repository_1.presenceRepository.findActiveConsultation(preloadedAstrologerId)
                : Promise.resolve(undefined),
        ]);
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        if (input.isOnline === true && !astrologer.go_live_approved) {
            throw new app_error_1.ForbiddenError('All are set, wait 48 hours to approval from admin to go Live.', 'GO_LIVE_PENDING');
        }
        const activeConsult = input.isOnline === true
            ? precheckedActiveConsult !== undefined
                ? precheckedActiveConsult
                : await presence_repository_1.presenceRepository.findActiveConsultation(astrologer.astrologer_id)
            : undefined;
        if (input.isOnline === true && activeConsult) {
            throw new app_error_1.ConflictError('Cannot manually switch to ONLINE while an active consultation is in progress', 'ACTIVE_CONSULTATION_IN_PROGRESS');
        }
        const hasSettingsFields = input.chatRate !== undefined ||
            input.callRate !== undefined ||
            input.videoRate !== undefined ||
            input.chatConsultationsEnabled !== undefined ||
            input.audioConsultationsEnabled !== undefined ||
            input.videoConsultationsEnabled !== undefined ||
            input.preferredShift !== undefined;
        const effectiveDeviceId = input.deviceId || `partner-settings-${userId.toString()}`;
        const updateAstroPromise = hasSettingsFields || input.isOnline === undefined
            ? database_1.prisma.astrologers.update({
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
            })
            : Promise.resolve(null);
        const presencePromise = input.isOnline === true
            ? presence_service_1.presenceService.goOnline(userId, {
                deviceId: effectiveDeviceId,
                fallbackSessionId: effectiveDeviceId,
                preloadedAstro: astrologer,
                precheckedActiveConsult: activeConsult ?? null,
                skipAstrologersUpdate: hasSettingsFields,
            })
            : input.isOnline === false
                ? presence_service_1.presenceService.goOffline(userId, {
                    deviceId: effectiveDeviceId,
                    allDevices: true,
                    fallbackSessionId: effectiveDeviceId,
                    preloadedAstro: astrologer,
                    skipAstrologersUpdate: hasSettingsFields,
                })
                : Promise.resolve(null);
        const [updated, presenceResult] = await Promise.all([updateAstroPromise, presencePromise]);
        const finalRow = updated ?? astrologer;
        const effectiveIsOnline = presenceResult !== null
            ? presenceResult.status === 'ONLINE' ||
                presenceResult.status === 'BUSY' ||
                presenceResult.status === 'ON_CHAT' ||
                presenceResult.status === 'ON_CALL'
            : Boolean(finalRow.is_online);
        return {
            chatRate: Number(finalRow.chat_rate ?? 0),
            callRate: Number(finalRow.call_rate ?? 0),
            videoRate: Number(finalRow.video_rate ?? 0),
            chatConsultationsEnabled: finalRow.chat_consultations_enabled ?? true,
            audioConsultationsEnabled: finalRow.audio_consultations_enabled ?? true,
            videoConsultationsEnabled: finalRow.video_consultations_enabled ?? true,
            preferredShift: finalRow.preferred_shift ?? 'EVENING',
            isOnline: effectiveIsOnline,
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
        // Never trust client-submitted digilockerVerified: true (G-08).
        // DigiLocker / KYC verification status may ONLY be set by server-side admin verification or verified KYC webhook.
        const data = {
            ...(input.panNumber !== undefined && { pan_number: input.panNumber }),
            aadhaar_number: null,
            ...(input.aadhaarMasked !== undefined && {
                aadhaar_masked: (0, kyc_masking_util_1.maskAadhaar)(input.aadhaarMasked) ?? input.aadhaarMasked,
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
            ...(input.cancelledChequeUrl !== undefined && {
                cancelled_cheque_url: input.cancelledChequeUrl,
            }),
            ...(input.cancelledChequeName !== undefined && {
                cancelled_cheque_name: input.cancelledChequeName,
            }),
            verification_status: 'PENDING',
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
            cancelledChequeUrl: kyc.cancelled_cheque_url ?? null,
            cancelledChequeName: kyc.cancelled_cheque_name ?? null,
            pennyDropStatus: kyc.penny_drop_status ?? 'PENDING',
            verificationStatus: kyc.verification_status ?? 'PENDING',
        };
    }
    async uploadCancelledCheque(userId, input) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: { astrologer_kyc: { take: 1, orderBy: { created_on: 'desc' } } },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const rawBase64 = input.fileBase64.includes(',')
            ? input.fileBase64.split(',').pop() || ''
            : input.fileBase64;
        const buffer = Buffer.from(rawBase64, 'base64');
        if (buffer.length === 0) {
            throw new app_error_1.BadRequestError('Uploaded file is empty', 'EMPTY_FILE');
        }
        if (buffer.length > 5 * 1024 * 1024) {
            throw new app_error_1.BadRequestError('Cancelled cheque file must be 5 MB or smaller', 'FILE_TOO_LARGE');
        }
        const extMap = {
            'image/jpeg': 'jpg',
            'image/jpg': 'jpg',
            'image/png': 'png',
            'image/webp': 'webp',
            'application/pdf': 'pdf',
        };
        const ext = extMap[input.mimeType] || 'jpg';
        const safeName = input.fileName.replace(/[^a-zA-Z0-9._-]/g, '_').slice(0, 150);
        const storedFileName = `cheque-${astrologer.astrologer_id.toString()}-${Date.now()}.${ext}`;
        const objectKey = `astrologers/${astrologer.astrologer_id.toString()}/${storedFileName}`;
        let fileUrl;
        if (supabase_storage_service_1.supabaseStorageService.isConfigured()) {
            const uploaded = await supabase_storage_service_1.supabaseStorageService.uploadPrivateObject({
                bucket: supabase_storage_service_1.DEFAULT_KYC_BUCKET,
                objectKey,
                buffer,
                contentType: input.mimeType,
            });
            fileUrl = uploaded.storageUri;
        }
        else if (process.env.NODE_ENV === 'production') {
            throw new app_error_1.AppError('Private Supabase Storage is required for KYC uploads in production.', 503, 'STORAGE_NOT_CONFIGURED');
        }
        else {
            const uploadsDir = path_1.default.resolve(process.cwd(), 'uploads', 'kyc');
            fs_1.default.mkdirSync(uploadsDir, { recursive: true });
            fs_1.default.writeFileSync(path_1.default.join(uploadsDir, storedFileName), buffer);
            fileUrl = `/uploads/kyc/${storedFileName}`;
        }
        const existingKyc = astrologer.astrologer_kyc[0];
        const kyc = existingKyc
            ? await database_1.prisma.astrologer_kyc.update({
                where: { astrologer_kyc_id: existingKyc.astrologer_kyc_id },
                data: {
                    cancelled_cheque_url: fileUrl,
                    cancelled_cheque_name: safeName,
                    updated_on: new Date(),
                },
            })
            : await database_1.prisma.astrologer_kyc.create({
                data: {
                    astrologer_id: astrologer.astrologer_id,
                    cancelled_cheque_url: fileUrl,
                    cancelled_cheque_name: safeName,
                    updated_on: new Date(),
                },
            });
        // Sync into astrologer_documents so admins can review/verify the uploaded cancelled cheque
        await database_1.prisma.astrologer_documents.deleteMany({
            where: {
                astrologer_id: astrologer.astrologer_id,
                document_type: 'CANCELLED_CHEQUE',
            },
        });
        const doc = await database_1.prisma.astrologer_documents.create({
            data: {
                astrologer_id: astrologer.astrologer_id,
                document_type: 'CANCELLED_CHEQUE',
                document_name: safeName,
                file_url: fileUrl,
                file_size: buffer.length,
                mime_type: input.mimeType,
                verification_status: 'PENDING_REVIEW',
            },
        });
        return {
            kycId: Number(kyc.astrologer_kyc_id),
            documentId: doc.document_id,
            cancelledChequeUrl: fileUrl,
            cancelledChequeName: safeName,
            mimeType: input.mimeType,
            fileSize: buffer.length,
        };
    }
    async submitFinalVerification(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const currentStatus = (astrologer.onboarding_status || '').toUpperCase();
        // Already SELECTED/APPROVED astrologers completing post-selection profile keep SELECTED status
        if (currentStatus === 'SELECTED' || currentStatus === 'APPROVED') {
            const updated = await database_1.prisma.astrologers.update({
                where: { astrologer_id: astrologer.astrologer_id },
                data: {
                    live_welcome_acknowledged: true,
                    updated_on: new Date(),
                },
            });
            return {
                astrologerId: Number(updated.astrologer_id),
                onboardingStatus: updated.onboarding_status,
                liveWelcomeAcknowledged: true,
            };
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
            liveWelcomeAcknowledged: Boolean(updated.live_welcome_acknowledged),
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
        return {
            liveWelcomeAcknowledged: true,
            goLiveApproved: Boolean(astrologer.go_live_approved),
        };
    }
    async computeWithdrawableBalance(astrologerId, tx = database_1.prisma) {
        const [chatAgg, withdrawalAgg] = await Promise.all([
            tx.chat_sessions.aggregate({
                where: { astrologer_id: astrologerId, status: 'COMPLETED' },
                _sum: { astrologer_earning: true },
            }),
            tx.astrologer_withdrawals.aggregate({
                where: {
                    astrologer_id: astrologerId,
                    status: { in: ['REQUESTED', 'PROCESSING', 'CREDITED'] },
                },
                _sum: { gross_amount: true },
            }),
        ]);
        const earnedDec = new client_1.Prisma.Decimal(chatAgg._sum.astrologer_earning ?? 0);
        const withdrawnDec = new client_1.Prisma.Decimal(withdrawalAgg._sum.gross_amount ?? 0);
        const netDec = client_1.Prisma.Decimal.max(0, earnedDec.sub(withdrawnDec)).toDecimalPlaces(2);
        return netDec.toNumber();
    }
    async getDashboard(userId) {
        const astrologer = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId },
            include: {
                users_astrologers_user_idTousers: {
                    select: { mobile_no: true },
                },
            },
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Partner profile not found');
        }
        const startOfToday = new Date();
        startOfToday.setHours(0, 0, 0, 0);
        const [todayChatAgg, pendingRequestsCount, ongoingCount, completedTodayCount, cancelledTodayCount, upcomingAppointmentsCount, totalCompletedCount, distinctClients, lastWithdrawal, withdrawableBalance,] = await Promise.all([
            database_1.prisma.chat_sessions.aggregate({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'COMPLETED',
                    ended_at: { gte: startOfToday },
                },
                _sum: { astrologer_earning: true, billable_minutes: true },
                _count: { chat_session_id: true },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'PENDING',
                },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'ACTIVE',
                },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'COMPLETED',
                    ended_at: { gte: startOfToday },
                },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: { in: ['CANCELLED', 'REJECTED', 'EXPIRED'] },
                    requested_at: { gte: startOfToday },
                },
            }),
            database_1.prisma.appointments.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: { in: ['SCHEDULED', 'CONFIRMED', 'UPCOMING'] },
                    appointment_date: { gte: new Date() },
                },
            }),
            database_1.prisma.chat_sessions.count({
                where: {
                    astrologer_id: astrologer.astrologer_id,
                    status: 'COMPLETED',
                },
            }),
            database_1.prisma.chat_sessions.findMany({
                where: { astrologer_id: astrologer.astrologer_id },
                distinct: ['customer_user_id'],
                select: { customer_user_id: true },
            }),
            database_1.prisma.astrologer_withdrawals.findFirst({
                where: { astrologer_id: astrologer.astrologer_id },
                orderBy: { requested_at: 'desc' },
                select: { gross_amount: true, requested_at: true, processed_at: true, status: true },
            }),
            this.computeWithdrawableBalance(astrologer.astrologer_id),
        ]);
        return {
            astrologerId: Number(astrologer.astrologer_id),
            displayName: astrologer.display_name,
            mobileNumber: astrologer.users_astrologers_user_idTousers?.mobile_no ?? null,
            profileImage: astrologer.profile_image ?? null,
            isVerified: Boolean(astrologer.is_verified),
            liveWelcomeAcknowledged: Boolean(astrologer.live_welcome_acknowledged),
            goLiveApproved: Boolean(astrologer.go_live_approved),
            goLiveApprovedAt: astrologer.go_live_approved_at ?? null,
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
            bookingOverview: {
                newRequests: pendingRequestsCount,
                waiting: astrologer.waiting_list_count ?? 0,
                upcoming: upcomingAppointmentsCount,
                ongoing: ongoingCount,
                completed: completedTodayCount,
                cancelled: cancelledTodayCount,
            },
            lastPayout: lastWithdrawal
                ? {
                    amount: Number(lastWithdrawal.gross_amount),
                    date: lastWithdrawal.processed_at ?? lastWithdrawal.requested_at,
                    status: lastWithdrawal.status,
                }
                : null,
            metrics: {
                todaysEarnings: Number(todayChatAgg._sum.astrologer_earning ?? 0),
                todaysDurationMinutes: Number(todayChatAgg._sum.billable_minutes ?? 0),
                chatsToday: todayChatAgg._count.chat_session_id,
                audioCallsToday: 0,
                videoCallsToday: 0,
                pendingRequestsCount,
                withdrawableBalance,
                totalEarnings: Number(astrologer.total_earnings ?? 0),
                totalConsultations: astrologer.total_consultations ?? totalCompletedCount,
                newClientsCount: distinctClients.length,
                avgRating: Number(astrologer.avg_rating ?? 0),
                totalReviews: astrologer.total_reviews ?? 0,
                avgResponseTimeSeconds: astrologer.response_time_minutes
                    ? astrologer.response_time_minutes * 60
                    : null,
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
        const [withdrawableBalance, totalCount, periodAgg, sessions, lastWithdrawal, latestKyc] = await Promise.all([
            this.computeWithdrawableBalance(astrologer.astrologer_id),
            database_1.prisma.chat_sessions.count({ where }),
            database_1.prisma.chat_sessions.aggregate({
                where,
                _sum: { astrologer_earning: true, billable_minutes: true },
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
            database_1.prisma.astrologer_withdrawals.findFirst({
                where: { astrologer_id: astrologer.astrologer_id },
                orderBy: { requested_at: 'desc' },
                select: { gross_amount: true, requested_at: true, processed_at: true, status: true },
            }),
            database_1.prisma.astrologer_kyc.findFirst({
                where: { astrologer_id: astrologer.astrologer_id },
                orderBy: { created_on: 'desc' },
                select: { bank_name: true, account_number: true },
            }),
        ]);
        const periodTotal = Number(periodAgg._sum.astrologer_earning ?? 0);
        const totalDurationMinutes = Number(periodAgg._sum.billable_minutes ?? 0);
        return {
            currency: 'INR',
            withdrawableBalance,
            period,
            periodTotal,
            periodSessionsCount: totalCount,
            totalDurationMinutes,
            serviceBreakdown: {
                chat: periodTotal,
                audio: 0,
                video: 0,
                paidQuestions: 0,
                liveSession: 0,
            },
            lastPayout: lastWithdrawal
                ? {
                    amount: Number(lastWithdrawal.gross_amount),
                    date: lastWithdrawal.processed_at ?? lastWithdrawal.requested_at,
                    status: lastWithdrawal.status,
                }
                : null,
            bankSummary: latestKyc?.bank_name
                ? `${latestKyc.bank_name}${latestKyc.account_number ? ` ···· ${latestKyc.account_number.slice(-4)}` : ''}`
                : null,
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
        // Lock the astrologer row (FOR UPDATE) inside an interactive transaction to serialize concurrent withdrawal requests (G-06)
        return database_1.prisma.$transaction(async (tx) => {
            await tx.$queryRaw `SELECT astrologer_id FROM astrologers WHERE astrologer_id = ${astrologer.astrologer_id} FOR UPDATE`;
            const existingInTx = await tx.astrologer_withdrawals.findUnique({
                where: { idempotency_key: idempotencyKey },
            });
            if (existingInTx) {
                return {
                    withdrawalId: existingInTx.withdrawal_id,
                    grossAmount: Number(existingInTx.gross_amount),
                    tdsPercentage: Number(existingInTx.tds_percentage),
                    tdsAmount: Number(existingInTx.tds_amount),
                    netPayoutAmount: Number(existingInTx.net_payout_amount),
                    status: existingInTx.status,
                    requestedAt: existingInTx.requested_at,
                    idempotentReplay: true,
                };
            }
            const withdrawable = await this.computeWithdrawableBalance(astrologer.astrologer_id, tx);
            const requestedDec = new client_1.Prisma.Decimal(input.amount).toDecimalPlaces(2);
            const withdrawableDec = new client_1.Prisma.Decimal(withdrawable).toDecimalPlaces(2);
            if (requestedDec.gt(withdrawableDec)) {
                throw new app_error_1.BadRequestError(`Insufficient withdrawable balance (available: ₹${withdrawableDec.toFixed(2)})`, 'INSUFFICIENT_BALANCE');
            }
            const tdsPctDec = new client_1.Prisma.Decimal(TDS_PERCENTAGE);
            const tdsAmountDec = requestedDec
                .mul(tdsPctDec)
                .div(100)
                .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            const netPayoutDec = requestedDec.sub(tdsAmountDec).toDecimalPlaces(2);
            const created = await tx.astrologer_withdrawals.create({
                data: {
                    astrologer_id: astrologer.astrologer_id,
                    idempotency_key: idempotencyKey,
                    gross_amount: requestedDec,
                    tds_percentage: tdsPctDec,
                    tds_amount: tdsAmountDec,
                    net_payout_amount: netPayoutDec,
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
                remainingWithdrawableBalance: withdrawableDec.sub(requestedDec).toNumber(),
                requestedAt: created.requested_at,
            };
        }, { maxWait: 10000, timeout: 20000 });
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
    async listSupportTickets(userId) {
        const tickets = await database_1.prisma.support_tickets.findMany({
            where: { user_id: userId },
            orderBy: { created_at: 'desc' },
            take: 25,
        });
        return tickets.map((t) => ({
            ticketId: t.id,
            ticketNumber: t.ticket_number,
            category: t.category,
            subject: t.subject,
            description: t.description,
            status: t.status,
            priority: t.priority,
            createdAt: t.created_at,
            updatedAt: t.updated_at,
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
        const authorized = await (0, calls_routes_1.authorizeRtcChannelParticipant)({
            userId,
            sessionId: input.sessionId,
            channelName: input.channelName,
        });
        if (authorized.role !== 'ASTROLOGER') {
            throw new app_error_1.ForbiddenError('Partner RTC token requires assigned astrologer participation', 'CALL_ACCESS_DENIED');
        }
        const uid = input.uid ?? Number(userId % BigInt(2147483647));
        return (0, agora_token_util_1.generateAgoraRtcToken)({
            channelName: authorized.channelName,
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
        const live = calls_routes_1.activeCalls.get(sessionId);
        if (live && live.astrologerId !== astrologer.astrologer_id.toString()) {
            throw new app_error_1.ForbiddenError('You are not the target astrologer for this call session', 'CALL_ACCESS_DENIED');
        }
        if (!live) {
            const billingSession = await database_1.prisma.consultation_billing_sessions.findUnique({
                where: { session_id: sessionId },
                select: { astrologer_id: true },
            });
            if (billingSession && billingSession.astrologer_id !== astrologer.astrologer_id) {
                throw new app_error_1.ForbiddenError('You are not the target astrologer for this call session', 'CALL_ACCESS_DENIED');
            }
        }
        const mode = input.mode ?? live?.mode ?? 'AUDIO';
        const channelName = live?.channelName ?? `consultation_${sessionId}`;
        if (live) {
            if (live.expiryTimer)
                clearTimeout(live.expiryTimer);
            live.status = 'ACTIVE';
        }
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
        const live = calls_routes_1.activeCalls.get(sessionId);
        if (live && live.astrologerId !== astrologer.astrologer_id.toString()) {
            throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
        }
        if (!live) {
            const billingSession = await database_1.prisma.consultation_billing_sessions.findUnique({
                where: { session_id: sessionId },
                select: { astrologer_id: true },
            });
            if (billingSession && billingSession.astrologer_id !== astrologer.astrologer_id) {
                throw new app_error_1.ForbiddenError('You are not a participant in this call session', 'CALL_ACCESS_DENIED');
            }
        }
        else {
            if (live.expiryTimer)
                clearTimeout(live.expiryTimer);
            live.status = 'ENDED';
            calls_routes_1.activeCalls.delete(sessionId);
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
