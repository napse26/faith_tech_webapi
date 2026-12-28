"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.chatService = exports.ChatService = void 0;
const fs_1 = __importDefault(require("fs"));
const path_1 = __importDefault(require("path"));
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const wallet_service_1 = require("../wallet/wallet.service");
const chat_billing_service_1 = require("./chat-billing.service");
const chat_attachment_validator_1 = require("./chat-attachment.validator");
const socket_1 = require("../../realtime/socket");
const logger_1 = require("../../common/utils/logger");
const presence_service_1 = require("../astrologer-presence/services/presence.service");
const pricing_service_1 = require("../astrologer-pricing/services/pricing.service");
const db_clock_1 = require("../../common/utils/db-clock");
const push_notification_service_1 = require("../notifications/push-notification.service");
const platform_settings_service_1 = require("../settings/platform-settings.service");
const MIN_CHAT_START_MINUTES = 5;
const CHAT_REQUEST_TIMEOUT_SECONDS = 30;
class ChatService {
    /**
     * Helper: Formats a Date (DATE column) cleanly as DD MMM YYYY (UTC-safe)
     */
    formatDateLabel(d) {
        if (!d)
            return null;
        const dt = new Date(d);
        if (Number.isNaN(dt.getTime()))
            return null;
        return dt.toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
            timeZone: 'UTC'
        });
    }
    /**
     * Helper: Formats a Time (TIME column) cleanly as HH:mm
     */
    formatTimeLabel(t) {
        if (!t)
            return null;
        if (typeof t === 'string')
            return t.slice(0, 5);
        const dt = new Date(t);
        if (Number.isNaN(dt.getTime()))
            return null;
        const hh = String(dt.getUTCHours()).padStart(2, '0');
        const mm = String(dt.getUTCMinutes()).padStart(2, '0');
        return `${hh}:${mm}`;
    }
    /**
     * Authoritatively resolves customer basic profile (Name, DOB, Gender, Birth Place, Time of Birth)
     * from users, customer_details, and default active kundli_profiles.
     */
    async getCustomerBasicProfile(customerUserId) {
        const [user, details, kundli] = await Promise.all([
            database_1.prisma.users.findUnique({
                where: { user_id: customerUserId },
                select: { full_name: true, gender: true, date_of_birth: true }
            }),
            database_1.prisma.customer_details.findUnique({
                where: { user_id: customerUserId },
                select: {
                    first_name: true,
                    last_name: true,
                    gender: true,
                    date_of_birth: true,
                    time_of_birth: true,
                    place_of_birth: true
                }
            }),
            database_1.prisma.kundli_profiles.findFirst({
                where: { user_id: customerUserId, is_active: true },
                orderBy: [{ is_default: 'desc' }, { created_on: 'desc' }],
                select: {
                    person_name: true,
                    gender: true,
                    date_of_birth: true,
                    time_of_birth: true,
                    place_of_birth: true
                }
            })
        ]);
        const combinedDetailName = [details?.first_name, details?.last_name]
            .filter((p) => Boolean(p && p.trim()))
            .join(' ')
            .trim();
        const name = (user?.full_name && user.full_name.trim()) ||
            combinedDetailName ||
            (kundli?.person_name && kundli.person_name.trim()) ||
            'Devotee';
        const dobDate = details?.date_of_birth || kundli?.date_of_birth || user?.date_of_birth || null;
        const genderRaw = details?.gender || kundli?.gender || user?.gender || null;
        const gender = genderRaw
            ? genderRaw.charAt(0).toUpperCase() + genderRaw.slice(1).toLowerCase()
            : null;
        const placeOfBirth = details?.place_of_birth || kundli?.place_of_birth || null;
        const timeOfBirth = this.formatTimeLabel(details?.time_of_birth || kundli?.time_of_birth || null);
        return {
            name,
            dob: this.formatDateLabel(dobDate),
            gender,
            placeOfBirth,
            timeOfBirth
        };
    }
    /**
     * Builds the structured first-message text containing Customer Basic Profile details
     * (Name, DOB, Gender, Birth Place) sent automatically when chat starts.
     */
    buildCustomerProfileIntroText(profile) {
        const lines = [
            'Customer Profile Details',
            `Name: ${profile.name}`,
            `Date of Birth: ${profile.dob || 'Not provided'}`,
            `Gender: ${profile.gender || 'Not provided'}`,
            `Birth Place: ${profile.placeOfBirth || 'Not provided'}`
        ];
        if (profile.timeOfBirth) {
            lines.push(`Time of Birth: ${profile.timeOfBirth}`);
        }
        return lines.join('\n');
    }
    /**
     * Helper: Resolves astrologer profile by user_id
     */
    async getAstrologerByUserId(userId) {
        const astro = await database_1.prisma.astrologers.findUnique({
            where: { user_id: userId }
        });
        if (!astro) {
            throw new app_error_1.ForbiddenError('Authenticated user does not have an active astrologer profile', 'NOT_AN_ASTROLOGER');
        }
        return astro;
    }
    /**
     * 1. Customer initiates a chat request
     */
    async requestChat(customerUserId, dto) {
        const astrologerId = BigInt(dto.astrologerId);
        // 0. Idempotency check for rapid duplicate Start taps (CHAT-006)
        if (dto.clientRequestId) {
            const existingByClientId = await database_1.prisma.chat_sessions.findFirst({
                where: {
                    customer_user_id: customerUserId,
                    client_request_id: dto.clientRequestId,
                    status: { in: ['PENDING', 'ACTIVE'] }
                },
                include: {
                    astrologers: {
                        select: { astrologer_id: true, display_name: true, profile_image: true }
                    }
                }
            });
            if (existingByClientId) {
                const dbNow = await (0, db_clock_1.getDbNow)();
                const remainingSeconds = Math.max(0, Math.ceil((existingByClientId.expires_at.getTime() - dbNow.getTime()) / 1000));
                return {
                    chat_session_id: existingByClientId.chat_session_id,
                    status: existingByClientId.status,
                    rate_per_minute: Number(existingByClientId.rate_per_minute),
                    pricing_snapshot: existingByClientId.pricing_snapshot,
                    currency: existingByClientId.currency,
                    expires_at: existingByClientId.expires_at,
                    timeout_seconds: remainingSeconds,
                    remaining_seconds: remainingSeconds,
                    server_time: dbNow.toISOString(),
                    astrologer: {
                        astrologer_id: Number(existingByClientId.astrologers.astrologer_id),
                        display_name: existingByClientId.astrologers.display_name,
                        profile_image: existingByClientId.astrologers.profile_image
                    }
                };
            }
        }
        // 1. Validate astrologer exists & is approved
        const astrologer = await database_1.prisma.astrologers.findFirst({
            where: {
                astrologer_id: astrologerId,
                onboarding_status: { in: ['APPROVED', 'SELECTED'] }
            },
            include: {
                astrologer_presence: true,
                users_astrologers_user_idTousers: {
                    select: { user_id: true, full_name: true }
                }
            }
        });
        if (!astrologer) {
            throw new app_error_1.NotFoundError('Astrologer not found or not approved', 'ASTROLOGER_NOT_FOUND');
        }
        if (astrologer.chat_consultations_enabled === false) {
            throw new app_error_1.BadRequestError('Chat consultation is currently disabled by this astrologer.', 'CHAT_SERVICE_DISABLED');
        }
        // Check active DB consultation or busy flag
        const activeAstroChat = await database_1.prisma.chat_sessions.findFirst({
            where: {
                astrologer_id: astrologerId,
                status: 'ACTIVE'
            },
            select: { chat_session_id: true }
        });
        if (astrologer.is_busy || activeAstroChat) {
            throw new app_error_1.BadRequestError('Astrologer is currently busy in another consultation. Please try again shortly.', 'ASTROLOGER_BUSY', [{ field: 'astrologerStatus', code: 'ASTROLOGER_BUSY', message: 'BUSY' }]);
        }
        if (astrologer.astrologer_presence) {
            const p = astrologer.astrologer_presence;
            const checkNow = await (0, db_clock_1.getDbNow)();
            if (p.status === 'ON_BREAK' || (p.is_on_break && (!p.break_expires_at || p.break_expires_at > checkNow))) {
                throw new app_error_1.BadRequestError('Astrologer is currently on a break and not accepting new chats.', 'ASTROLOGER_ON_BREAK', [{ field: 'astrologerStatus', code: 'ASTROLOGER_ON_BREAK', message: 'ON_BREAK' }]);
            }
            if (p.status === 'ON_CHAT' || p.status === 'ON_CALL' || p.status === 'BUSY') {
                throw new app_error_1.BadRequestError('Astrologer is currently busy in another consultation. Please try again shortly.', 'ASTROLOGER_BUSY', [{ field: 'astrologerStatus', code: 'ASTROLOGER_BUSY', message: 'BUSY' }]);
            }
            if (p.status === 'AWAY') {
                throw new app_error_1.BadRequestError('Astrologer is currently away and not accepting consultations.', 'ASTROLOGER_AWAY', [{ field: 'astrologerStatus', code: 'ASTROLOGER_AWAY', message: 'AWAY' }]);
            }
            if (p.status === 'OFFLINE' && !astrologer.is_online) {
                throw new app_error_1.BadRequestError('Astrologer is currently offline and unavailable for chat.', 'ASTROLOGER_OFFLINE', [{ field: 'astrologerStatus', code: 'ASTROLOGER_OFFLINE', message: 'OFFLINE' }]);
            }
        }
        else if (!astrologer.is_online) {
            throw new app_error_1.BadRequestError('Astrologer is currently offline and unavailable for chat.', 'ASTROLOGER_OFFLINE', [{ field: 'astrologerStatus', code: 'ASTROLOGER_OFFLINE', message: 'OFFLINE' }]);
        }
        // 2. Validate customer doesn't have an active or pending request already
        const existingActive = await database_1.prisma.chat_sessions.findFirst({
            where: {
                customer_user_id: customerUserId,
                status: { in: ['PENDING', 'ACTIVE'] }
            }
        });
        if (existingActive) {
            throw new app_error_1.ConflictError('You already have a pending or active chat consultation. Please conclude it first.', 'CONCURRENT_SESSION_NOT_ALLOWED');
        }
        // 3. Authoritatively resolve approved active pricing & lock immutable snapshot (NEVER trust frontend price)
        const pricingSnapshot = await pricing_service_1.astrologerPricingService.resolveActiveRateForConsultation(astrologerId, 'CHAT');
        const ratePerMinute = pricingSnapshot.chargedPrice;
        const commissionDecimal = await platform_settings_service_1.platformSettingsService.resolveEffectiveCommissionPercentage(astrologer.commission_percentage);
        const commissionPercent = commissionDecimal.toNumber();
        // 4. Verify wallet has at least 5 minutes of funds (based on active approved offer/base rate)
        const minRequiredBalance = Number((ratePerMinute * MIN_CHAT_START_MINUTES).toFixed(2));
        const wallet = await wallet_service_1.walletService.getBalance(customerUserId);
        if (wallet.available_balance < minRequiredBalance) {
            throw new app_error_1.BadRequestError(`Insufficient wallet balance. Minimum ${MIN_CHAT_START_MINUTES} minutes balance (₹${minRequiredBalance.toFixed(2)} at ₹${ratePerMinute.toFixed(2)}/min) is required to start a chat. Your balance is ₹${wallet.available_balance.toFixed(2)}.`, 'INSUFFICIENT_BALANCE');
        }
        // 5. Create PENDING session anchored strictly to PostgreSQL DB clock (clock-skew immune)
        const now = await (0, db_clock_1.getDbNow)();
        const expiresAt = new Date(now.getTime() + CHAT_REQUEST_TIMEOUT_SECONDS * 1000);
        const session = await database_1.prisma.chat_sessions.create({
            data: {
                customer_user_id: customerUserId,
                astrologer_id: astrologerId,
                status: 'PENDING',
                billing_status: 'NOT_STARTED',
                rate_per_minute: ratePerMinute,
                base_rate_per_minute: pricingSnapshot.basePrice,
                offer_rate_per_minute: pricingSnapshot.offerPrice,
                pricing_request_id: pricingSnapshot.pricingRequestId,
                pricing_snapshot: pricingSnapshot,
                currency: pricingSnapshot.currency || 'INR',
                commission_percentage: commissionPercent,
                requested_at: now,
                expires_at: expiresAt,
                client_request_id: dto.clientRequestId
            },
            include: {
                customer: {
                    select: { user_id: true, full_name: true, mobile_no: true }
                },
                astrologers: {
                    select: { astrologer_id: true, display_name: true, profile_image: true }
                }
            }
        });
        // 6. Record audit event
        await database_1.prisma.chat_session_events.create({
            data: {
                chat_session_id: session.chat_session_id,
                actor_user_id: customerUserId,
                event_type: 'REQUEST_CREATED',
                payload: {
                    ratePerMinute,
                    expiresAt: expiresAt.toISOString()
                }
            }
        });
        const customerProfile = await this.getCustomerBasicProfile(customerUserId);
        // 7. Emit Socket.IO notification to astrologer channel + high-priority FCM wake-up push
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            io.to(`astrologer:${astrologer.astrologer_id}`).emit('chat:request:incoming', {
                chat_session_id: session.chat_session_id,
                customer_name: customerProfile.name,
                customer_user_id: Number(session.customer.user_id),
                customer_profile: customerProfile,
                rate_per_minute: ratePerMinute,
                expires_at: expiresAt.toISOString(),
                timeout_seconds: CHAT_REQUEST_TIMEOUT_SECONDS,
                server_time: now.toISOString()
            });
        }
        void push_notification_service_1.pushNotificationService.sendToUser(astrologer.user_id, {
            title: 'Incoming Consultation Request',
            body: `${session.customer.full_name || 'A devotee'} wants to consult with you (₹${ratePerMinute}/min)`,
            channelId: 'incoming_consultations',
            priority: 'high',
            data: {
                type: 'INCOMING_CONSULTATION',
                sessionId: session.chat_session_id,
                mode: 'CHAT',
            },
        });
        return {
            chat_session_id: session.chat_session_id,
            status: session.status,
            rate_per_minute: ratePerMinute,
            pricing_snapshot: pricingSnapshot,
            currency: session.currency,
            expires_at: session.expires_at,
            timeout_seconds: CHAT_REQUEST_TIMEOUT_SECONDS,
            remaining_seconds: CHAT_REQUEST_TIMEOUT_SECONDS,
            server_time: now.toISOString(),
            customer_profile: customerProfile,
            astrologer: {
                astrologer_id: Number(astrologer.astrologer_id),
                display_name: astrologer.display_name,
                profile_image: astrologer.profile_image
            }
        };
    }
    /**
     * 2. Astrologer fetches incoming pending requests
     */
    async getPendingRequestsForAstrologer(astrologerUserId) {
        const astro = await this.getAstrologerByUserId(astrologerUserId);
        const now = await (0, db_clock_1.getDbNow)();
        const requests = await database_1.prisma.chat_sessions.findMany({
            where: {
                astrologer_id: astro.astrologer_id,
                status: 'PENDING',
                expires_at: { gt: now }
            },
            orderBy: { requested_at: 'desc' },
            include: {
                customer: {
                    select: { user_id: true, full_name: true, mobile_no: true }
                }
            }
        });
        const enriched = await Promise.all(requests.map(async (r) => {
            const customerProfile = await this.getCustomerBasicProfile(r.customer_user_id);
            return {
                chat_session_id: r.chat_session_id,
                customer_user_id: Number(r.customer_user_id),
                customer_name: customerProfile.name,
                customer_profile: customerProfile,
                rate_per_minute: Number(r.rate_per_minute),
                requested_at: r.requested_at,
                expires_at: r.expires_at,
                remaining_seconds: Math.max(0, Math.ceil((r.expires_at.getTime() - now.getTime()) / 1000))
            };
        }));
        return enriched;
    }
    /**
     * 3. Astrologer manually accepts a pending chat request
     */
    async acceptChat(astrologerUserId, sessionId) {
        const [astro, now, session] = await Promise.all([
            this.getAstrologerByUserId(astrologerUserId),
            (0, db_clock_1.getDbNow)(),
            database_1.prisma.chat_sessions.findUnique({
                where: { chat_session_id: sessionId }
            })
        ]);
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.astrologer_id !== astro.astrologer_id) {
            throw new app_error_1.ForbiddenError('You are not authorized to accept this chat session', 'FORBIDDEN');
        }
        if (session.status !== 'PENDING') {
            throw new app_error_1.ConflictError(`Chat request is already ${session.status.toLowerCase()}`, 'CHAT_ALREADY_DECIDED');
        }
        if (session.expires_at < now) {
            await database_1.prisma.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: { status: 'EXPIRED', end_reason: 'TIMEOUT' }
            });
            throw new app_error_1.BadRequestError('Chat request has expired', 'CHAT_REQUEST_EXPIRED');
        }
        // Re-verify customer balance before activation
        const rate = Number(session.rate_per_minute);
        const wallet = await wallet_service_1.walletService.getBalance(session.customer_user_id);
        if (wallet.available_balance < rate) {
            await database_1.prisma.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: { status: 'FAILED', end_reason: 'INSUFFICIENT_FUNDS' }
            });
            throw new app_error_1.BadRequestError('Customer balance is no longer sufficient to begin chat', 'INSUFFICIENT_BALANCE');
        }
        // Atomic acceptance & concurrency lock via PostgreSQL row-level FOR UPDATE
        // Generous timeout (20s) prevents Prisma default 5s P2028 timeouts over cross-region Supabase links
        const updated = await database_1.prisma.$transaction(async (tx) => {
            // Lock astrologer row & validate no simultaneous active consultation / break
            await presence_service_1.presenceService.assertAstrologerBookableInTransaction(astro.astrologer_id, tx, {
                allowWhenNoDeviceInLegacy: true
            });
            // Re-verify chat session is still PENDING inside transaction to prevent race conditions
            const lockedSession = await tx.chat_sessions.findUnique({
                where: { chat_session_id: sessionId }
            });
            if (!lockedSession || lockedSession.status !== 'PENDING') {
                throw new app_error_1.ConflictError('Chat request is no longer pending', 'CHAT_ALREADY_DECIDED');
            }
            const activeSession = await tx.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: {
                    status: 'ACTIVE',
                    accepted_at: now,
                    billing_started_at: now,
                    updated_at: now
                }
            });
            await Promise.all([
                tx.astrologers.update({
                    where: { astrologer_id: astro.astrologer_id },
                    data: { is_busy: true }
                }),
                tx.chat_session_events.create({
                    data: {
                        chat_session_id: sessionId,
                        actor_user_id: astrologerUserId,
                        event_type: 'REQUEST_ACCEPTED',
                        payload: { acceptedAt: now.toISOString() }
                    }
                })
            ]);
            return activeSession;
        }, { maxWait: 10000, timeout: 20000 });
        // Debit first minute upfront ONLY now that chat is ACTIVE; safely rollback if debit fails.
        // Load customer profile in parallel to minimize total acceptChat latency.
        let billingStartedAt = now;
        let customerProfile;
        try {
            const [billingRes, resolvedProfile] = await Promise.all([
                chat_billing_service_1.chatBillingService.startBilling(sessionId),
                this.getCustomerBasicProfile(session.customer_user_id)
            ]);
            if (billingRes?.billing_started_at) {
                billingStartedAt = billingRes.billing_started_at;
            }
            customerProfile = resolvedProfile;
        }
        catch (billingErr) {
            logger_1.logger.error({ err: billingErr?.message, sessionId }, 'Minute 1 billing failed during acceptChat; rolling back session');
            await database_1.prisma.$transaction(async (tx) => {
                await Promise.all([
                    tx.chat_sessions.update({
                        where: { chat_session_id: sessionId },
                        data: {
                            status: 'FAILED',
                            billing_status: 'NOT_STARTED',
                            end_reason: 'INSUFFICIENT_FUNDS',
                            ended_at: new Date(),
                            updated_at: new Date()
                        }
                    }),
                    tx.astrologers.update({
                        where: { astrologer_id: astro.astrologer_id },
                        data: { is_busy: false }
                    })
                ]);
            }, { maxWait: 10000, timeout: 20000 });
            await presence_service_1.presenceService
                .onConsultationEnded({
                astrologerId: astro.astrologer_id,
                consultationId: sessionId,
                reason: 'BILLING_START_FAILED'
            })
                .catch(() => { });
            throw new app_error_1.BadRequestError('Customer wallet balance is insufficient to start billing for this consultation.', 'INSUFFICIENT_BALANCE');
        }
        // Requirement #1: Automatically persist Customer Basic Profile (Name, DOB, Gender, Birth Place)
        // as the VERY FIRST durable message to the astrologer upon chat activation (idempotent).
        // Anchor its sent_at 1s before billingStartedAt so it always orders strictly first.
        const introClientMessageId = `profile-intro:${sessionId}`;
        const introSentAt = new Date(billingStartedAt.getTime() - 1000);
        let introMessage = await database_1.prisma.chat_messages.findFirst({
            where: {
                chat_session_id: sessionId,
                client_message_id: introClientMessageId
            }
        });
        if (!introMessage) {
            try {
                introMessage = await database_1.prisma.chat_messages.create({
                    data: {
                        chat_session_id: sessionId,
                        sender_user_id: session.customer_user_id,
                        message_type: 'PROFILE_CARD',
                        message_text: this.buildCustomerProfileIntroText(customerProfile),
                        client_message_id: introClientMessageId,
                        sent_at: introSentAt
                    }
                });
            }
            catch (introErr) {
                if (introErr?.code === 'P2002') {
                    introMessage = await database_1.prisma.chat_messages.findFirst({
                        where: {
                            chat_session_id: sessionId,
                            client_message_id: introClientMessageId
                        }
                    });
                }
                else {
                    throw introErr;
                }
            }
        }
        const formattedIntroMessage = introMessage
            ? {
                chat_message_id: introMessage.chat_message_id,
                chat_session_id: introMessage.chat_session_id,
                sender_user_id: Number(introMessage.sender_user_id),
                sender_role: 'CUSTOMER',
                message_type: introMessage.message_type,
                message_text: introMessage.message_text,
                client_message_id: introMessage.client_message_id,
                is_read: Boolean(introMessage.is_read),
                attachment: null,
                sent_at: introMessage.sent_at
            }
            : null;
        // Socket.IO notification to customer, astrologer, and active chat room
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            const startedPayload = {
                chat_session_id: sessionId,
                sessionId,
                astrologer_id: Number(astro.astrologer_id),
                astrologer_name: astro.display_name,
                customer_user_id: Number(session.customer_user_id),
                customer_profile: customerProfile,
                billing_started_at: billingStartedAt.toISOString(),
                server_time: billingStartedAt.toISOString(),
                rate_per_minute: rate,
                first_message: formattedIntroMessage,
                profile_message: formattedIntroMessage
            };
            io.to(`user:${session.customer_user_id}`).emit('chat:request:accepted', startedPayload);
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${astro.astrologer_id}`)
                .emit('chat:session:started', startedPayload);
            if (formattedIntroMessage) {
                io.to(`chat:${sessionId}`)
                    .to(`user:${session.customer_user_id}`)
                    .to(`astrologer:${astro.astrologer_id}`)
                    .emit('chat:message:new', formattedIntroMessage);
            }
        }
        // Sync real-time presence to ON_CHAT non-blocking so acceptChat returns fast and never 500s
        presence_service_1.presenceService
            .onConsultationStarted({
            astrologerId: astro.astrologer_id,
            consultationId: sessionId,
            consultationType: 'CHAT'
        })
            .catch((presErr) => {
            logger_1.logger.warn({ err: presErr?.message, sessionId }, 'Non-fatal error syncing presence on chat accept');
        });
        void push_notification_service_1.pushNotificationService.sendToUser(session.customer_user_id, {
            title: `${astro.display_name} accepted your request`,
            body: 'Tap to join your live consultation now.',
            channelId: 'consultations',
            priority: 'high',
            data: {
                type: 'CONSULTATION_ACCEPTED',
                sessionId,
            },
        });
        return {
            chat_session_id: updated.chat_session_id,
            status: updated.status,
            accepted_at: updated.accepted_at,
            billing_started_at: billingStartedAt,
            rate_per_minute: Number(updated.rate_per_minute),
            customer_profile: customerProfile,
            first_message: formattedIntroMessage
        };
    }
    /**
     * 4. Astrologer manually rejects a pending chat request
     */
    async rejectChat(astrologerUserId, sessionId, reason) {
        const astro = await this.getAstrologerByUserId(astrologerUserId);
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.astrologer_id !== astro.astrologer_id) {
            throw new app_error_1.ForbiddenError('You are not authorized to reject this chat session', 'FORBIDDEN');
        }
        if (session.status !== 'PENDING') {
            throw new app_error_1.ConflictError(`Chat request is already ${session.status.toLowerCase()}`, 'CHAT_ALREADY_DECIDED');
        }
        const updated = await database_1.prisma.chat_sessions.update({
            where: { chat_session_id: sessionId },
            data: {
                status: 'REJECTED',
                end_reason: reason || 'ASTROLOGER_REJECTED',
                ended_at: new Date(),
                updated_at: new Date()
            }
        });
        await database_1.prisma.chat_session_events.create({
            data: {
                chat_session_id: sessionId,
                actor_user_id: astrologerUserId,
                event_type: 'REQUEST_REJECTED',
                payload: { reason }
            }
        });
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            io.to(`user:${session.customer_user_id}`).emit('chat:request:rejected', {
                chat_session_id: sessionId,
                reason: reason || 'Astrologer is unable to take consultation at this moment'
            });
        }
        return {
            chat_session_id: updated.chat_session_id,
            status: updated.status,
            reason: updated.end_reason
        };
    }
    /**
     * 5. Customer cancels pending request before response
     */
    async cancelRequest(customerUserId, sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.customer_user_id !== customerUserId) {
            throw new app_error_1.ForbiddenError('You can only cancel your own requests', 'FORBIDDEN');
        }
        if (session.status !== 'PENDING') {
            throw new app_error_1.BadRequestError(`Cannot cancel session in ${session.status} status`, 'INVALID_SESSION_STATUS');
        }
        const updated = await database_1.prisma.chat_sessions.update({
            where: { chat_session_id: sessionId },
            data: {
                status: 'CANCELLED',
                end_reason: 'CUSTOMER_CANCELLED',
                ended_at: new Date(),
                updated_at: new Date()
            }
        });
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            io.to(`astrologer:${session.astrologer_id}`).emit('chat:request:cancelled', {
                chat_session_id: sessionId
            });
        }
        return {
            chat_session_id: updated.chat_session_id,
            status: updated.status
        };
    }
    /**
     * 6. End an active chat session (Customer or Astrologer)
     */
    async endSession(userId, sessionId, reason) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not a participant in this chat session', 'FORBIDDEN');
        }
        const endReason = reason || (isCustomer ? 'CUSTOMER_ENDED' : 'ASTROLOGER_ENDED');
        const settled = await chat_billing_service_1.chatBillingService.settleSession(sessionId, endReason, userId);
        const billingStart = settled?.billing_started_at ?? session.billing_started_at;
        const endedAt = settled?.ended_at ?? (await (0, db_clock_1.getDbNow)());
        const elapsedSeconds = billingStart
            ? Math.max(0, Math.floor((endedAt.getTime() - billingStart.getTime()) / 1000))
            : 0;
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            const endedPayload = {
                chat_session_id: sessionId,
                sessionId,
                status: 'COMPLETED',
                ended_at: endedAt.toISOString(),
                elapsed_seconds: elapsedSeconds,
                elapsedSeconds,
                billable_minutes: settled?.billable_minutes ?? 0,
                gross_amount: Number(settled?.gross_amount ?? 0),
                astrologer_earning: Number(settled?.astrologer_earning ?? 0),
                reason: endReason,
                endReason
            };
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${session.astrologer_id}`)
                .to(`user:${session.astrologers.user_id}`)
                .emit('chat:session:ended', endedPayload);
        }
        return {
            chat_session_id: session.chat_session_id,
            status: 'COMPLETED',
            elapsed_seconds: elapsedSeconds,
            billable_minutes: settled?.billable_minutes ?? 0,
            gross_amount: Number(settled?.gross_amount ?? 0),
            astrologer_earning: isAstrologer ? Number(settled?.astrologer_earning ?? 0) : undefined,
            ended_at: endedAt,
            end_reason: endReason
        };
    }
    /**
     * 6b. Pause an active chat session while customer initiates wallet recharge.
     * Freezes per-minute billing timer until resumed (or 5-min safety timeout).
     */
    async pauseSession(customerUserId, sessionId, reason = 'WALLET_RECHARGE') {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.customer_user_id !== customerUserId) {
            throw new app_error_1.ForbiddenError('Only the customer can pause a chat for wallet recharge', 'FORBIDDEN');
        }
        if (session.status !== 'ACTIVE') {
            throw new app_error_1.BadRequestError(`Cannot pause chat in ${session.status} state`, 'CHAT_NOT_ACTIVE');
        }
        const now = await (0, db_clock_1.getDbNow)();
        const existingSnap = session.pricing_snapshot && typeof session.pricing_snapshot === 'object'
            ? session.pricing_snapshot
            : {};
        // Idempotent if already paused
        if (session.billing_status === 'PAUSED' && existingSnap.pause_state?.paused_at) {
            const existingPausedAt = new Date(existingSnap.pause_state.paused_at);
            const frozenElapsed = session.billing_started_at
                ? Math.max(0, Math.floor((existingPausedAt.getTime() - session.billing_started_at.getTime()) / 1000))
                : 0;
            return {
                chat_session_id: sessionId,
                status: session.status,
                billing_status: 'PAUSED',
                is_paused: true,
                paused_at: existingSnap.pause_state.paused_at,
                pause_reason: existingSnap.pause_state.reason || reason,
                elapsed_seconds: frozenElapsed
            };
        }
        const frozenElapsed = session.billing_started_at
            ? Math.max(0, Math.floor((now.getTime() - session.billing_started_at.getTime()) / 1000))
            : 0;
        const nextSnap = {
            ...existingSnap,
            pause_state: {
                paused_at: now.toISOString(),
                reason,
                paused_by_user_id: Number(customerUserId)
            }
        };
        await Promise.all([
            database_1.prisma.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: {
                    billing_status: 'PAUSED',
                    pricing_snapshot: nextSnap,
                    updated_at: now
                }
            }),
            database_1.prisma.chat_session_events.create({
                data: {
                    chat_session_id: sessionId,
                    actor_user_id: customerUserId,
                    event_type: 'SESSION_PAUSED',
                    payload: {
                        reason,
                        pausedAt: now.toISOString(),
                        elapsedSeconds: frozenElapsed
                    }
                }
            })
        ]);
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            const pausedPayload = {
                chat_session_id: sessionId,
                sessionId,
                status: 'ACTIVE',
                billing_status: 'PAUSED',
                is_paused: true,
                paused_at: now.toISOString(),
                pause_reason: reason,
                reason,
                elapsed_seconds: frozenElapsed,
                elapsedSeconds: frozenElapsed
            };
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${session.astrologer_id}`)
                .to(`user:${session.astrologers.user_id}`)
                .emit('chat:session:paused', pausedPayload);
        }
        logger_1.logger.info({ sessionId, reason, frozenElapsed }, 'Paused active chat session for wallet recharge');
        return {
            chat_session_id: sessionId,
            status: 'ACTIVE',
            billing_status: 'PAUSED',
            is_paused: true,
            paused_at: now.toISOString(),
            pause_reason: reason,
            elapsed_seconds: frozenElapsed
        };
    }
    /**
     * 6c. Resume a paused chat session after wallet recharge completes (or customer returns to chat).
     * Shifts billing_started_at forward by exact pause duration so paused time is NEVER billed.
     */
    async resumeSession(customerUserId, sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.customer_user_id !== customerUserId) {
            throw new app_error_1.ForbiddenError('Only the customer can resume this chat session', 'FORBIDDEN');
        }
        if (session.status !== 'ACTIVE') {
            throw new app_error_1.BadRequestError(`Cannot resume chat in ${session.status} state`, 'CHAT_NOT_ACTIVE');
        }
        const now = await (0, db_clock_1.getDbNow)();
        const wallet = await wallet_service_1.walletService.getBalance(customerUserId).catch(() => null);
        const remainingBalance = wallet?.available_balance ?? undefined;
        // Idempotent if already running
        if (session.billing_status !== 'PAUSED') {
            const elapsedSeconds = session.billing_started_at
                ? Math.max(0, Math.floor((now.getTime() - session.billing_started_at.getTime()) / 1000))
                : 0;
            return {
                chat_session_id: sessionId,
                status: session.status,
                billing_status: session.billing_status,
                is_paused: false,
                billing_started_at: session.billing_started_at,
                elapsed_seconds: elapsedSeconds,
                remaining_balance: remainingBalance
            };
        }
        const existingSnap = session.pricing_snapshot && typeof session.pricing_snapshot === 'object'
            ? session.pricing_snapshot
            : {};
        const pausedAtRaw = existingSnap.pause_state?.paused_at
            ? new Date(existingSnap.pause_state.paused_at)
            : now;
        const pauseDeltaMs = Number.isNaN(pausedAtRaw.getTime())
            ? 0
            : Math.max(0, now.getTime() - pausedAtRaw.getTime());
        const shiftedBillingStartedAt = session.billing_started_at
            ? new Date(session.billing_started_at.getTime() + pauseDeltaMs)
            : now;
        const resumedElapsed = Math.max(0, Math.floor((now.getTime() - shiftedBillingStartedAt.getTime()) / 1000));
        const nextSnap = {
            ...existingSnap,
            pause_state: null,
            total_paused_ms: Number(existingSnap.total_paused_ms || 0) + pauseDeltaMs
        };
        await Promise.all([
            database_1.prisma.chat_sessions.update({
                where: { chat_session_id: sessionId },
                data: {
                    billing_status: 'RUNNING',
                    billing_started_at: shiftedBillingStartedAt,
                    pricing_snapshot: nextSnap,
                    updated_at: now
                }
            }),
            database_1.prisma.chat_session_events.create({
                data: {
                    chat_session_id: sessionId,
                    actor_user_id: customerUserId,
                    event_type: 'SESSION_RESUMED',
                    payload: {
                        resumedAt: now.toISOString(),
                        pauseDeltaMs,
                        elapsedSeconds: resumedElapsed,
                        remainingBalance
                    }
                }
            })
        ]);
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            const resumedPayload = {
                chat_session_id: sessionId,
                sessionId,
                status: 'ACTIVE',
                billing_status: 'RUNNING',
                is_paused: false,
                billing_started_at: shiftedBillingStartedAt.toISOString(),
                elapsed_seconds: resumedElapsed,
                elapsedSeconds: resumedElapsed,
                remaining_balance: remainingBalance,
                remainingBalance: remainingBalance
            };
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${session.astrologer_id}`)
                .to(`user:${session.astrologers.user_id}`)
                .emit('chat:session:resumed', resumedPayload);
        }
        logger_1.logger.info({ sessionId, pauseDeltaMs, resumedElapsed, remainingBalance }, 'Resumed chat session after recharge');
        return {
            chat_session_id: sessionId,
            status: 'ACTIVE',
            billing_status: 'RUNNING',
            is_paused: false,
            billing_started_at: shiftedBillingStartedAt,
            elapsed_seconds: resumedElapsed,
            remaining_balance: remainingBalance
        };
    }
    /**
     * 7. Get sessions list for user (Customer or Astrologer)
     */
    async getSessions(userId, role, filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(50, Math.max(1, filter.limit || 10));
        const skip = (page - 1) * limit;
        const where = {};
        if (role === 'CUSTOMER') {
            where.customer_user_id = userId;
        }
        else {
            const astro = await this.getAstrologerByUserId(userId);
            where.astrologer_id = astro.astrologer_id;
        }
        if (filter.status) {
            where.status = filter.status;
        }
        const [total, list] = await Promise.all([
            database_1.prisma.chat_sessions.count({ where }),
            database_1.prisma.chat_sessions.findMany({
                where,
                skip,
                take: limit,
                orderBy: { requested_at: 'desc' },
                include: {
                    customer: {
                        select: { user_id: true, full_name: true, mobile_no: true }
                    },
                    astrologers: {
                        select: { astrologer_id: true, display_name: true, profile_image: true }
                    }
                }
            })
        ]);
        return {
            sessions: list.map(s => ({
                chat_session_id: s.chat_session_id,
                status: s.status,
                billing_status: s.billing_status,
                rate_per_minute: Number(s.rate_per_minute),
                billable_minutes: s.billable_minutes,
                gross_amount: Number(s.gross_amount),
                requested_at: s.requested_at,
                billing_started_at: s.billing_started_at,
                ended_at: s.ended_at,
                end_reason: s.end_reason,
                customer: {
                    user_id: Number(s.customer.user_id),
                    name: s.customer.full_name
                },
                astrologer: {
                    astrologer_id: Number(s.astrologers.astrologer_id),
                    display_name: s.astrologers.display_name,
                    profile_image: s.astrologers.profile_image
                }
            })),
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * 8. Get session details and billing summary
     */
    async getSessionDetails(userId, sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: {
                customer: {
                    select: { user_id: true, full_name: true, mobile_no: true }
                },
                astrologers: {
                    select: { astrologer_id: true, user_id: true, display_name: true, profile_image: true, chat_rate: true }
                },
                chat_billing_entries: {
                    orderBy: { minute_number: 'asc' }
                }
            }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not authorized to view this session', 'FORBIDDEN');
        }
        const [now, customerProfile, customerWallet] = await Promise.all([
            (0, db_clock_1.getDbNow)(),
            this.getCustomerBasicProfile(session.customer_user_id),
            isCustomer && session.status === 'ACTIVE'
                ? wallet_service_1.walletService.getBalance(session.customer_user_id).catch(() => null)
                : Promise.resolve(null)
        ]);
        const snapObj = session.pricing_snapshot && typeof session.pricing_snapshot === 'object'
            ? session.pricing_snapshot
            : null;
        const isPaused = session.status === 'ACTIVE' && session.billing_status === 'PAUSED';
        const pausedAtStr = isPaused ? (snapObj?.pause_state?.paused_at ?? null) : null;
        const pauseReason = isPaused ? (snapObj?.pause_state?.reason ?? 'WALLET_RECHARGE') : null;
        const effectiveEndMs = session.ended_at
            ? session.ended_at.getTime()
            : pausedAtStr && !Number.isNaN(new Date(pausedAtStr).getTime())
                ? new Date(pausedAtStr).getTime()
                : now.getTime();
        const elapsedSeconds = session.billing_started_at
            ? Math.max(0, Math.floor((effectiveEndMs - session.billing_started_at.getTime()) / 1000))
            : 0;
        const remainingSeconds = session.status === 'PENDING' && session.expires_at
            ? Math.max(0, Math.ceil((session.expires_at.getTime() - now.getTime()) / 1000))
            : 0;
        const rateNum = Number(session.rate_per_minute);
        const remainingBalance = customerWallet ? customerWallet.available_balance : undefined;
        const lowBalance = typeof remainingBalance === 'number' && rateNum > 0
            ? remainingBalance <= rateNum * 2
            : undefined;
        return {
            chat_session_id: session.chat_session_id,
            status: session.status,
            billing_status: session.billing_status,
            is_paused: isPaused,
            paused_at: pausedAtStr,
            pause_reason: pauseReason,
            rate_per_minute: rateNum,
            billable_minutes: session.billable_minutes,
            elapsed_seconds: elapsedSeconds,
            remaining_seconds: remainingSeconds,
            remaining_balance: remainingBalance,
            low_balance: lowBalance,
            server_time: now.toISOString(),
            gross_amount: Number(session.gross_amount),
            astrologer_earning: isAstrologer ? Number(session.astrologer_earning) : undefined,
            requested_at: session.requested_at,
            expires_at: session.expires_at,
            accepted_at: session.accepted_at,
            billing_started_at: session.billing_started_at,
            ended_at: session.ended_at,
            end_reason: session.end_reason,
            customer: {
                user_id: Number(session.customer.user_id),
                name: customerProfile.name
            },
            customer_profile: customerProfile,
            astrologer: {
                astrologer_id: Number(session.astrologers.astrologer_id),
                display_name: session.astrologers.display_name,
                profile_image: session.astrologers.profile_image
            },
            billing_intervals: session.chat_billing_entries.map(b => ({
                minute: b.minute_number,
                amount: Number(b.amount),
                status: b.status,
                billed_at: b.billed_at
            }))
        };
    }
    /**
     * 8b. Get active or non-expired pending session for recovery on app reopen / reconnect
     */
    async getActiveSession(userId, role) {
        const now = await (0, db_clock_1.getDbNow)();
        const where = role === 'CUSTOMER'
            ? {
                customer_user_id: userId,
                OR: [
                    { status: 'ACTIVE' },
                    { status: 'PENDING', expires_at: { gt: now } }
                ]
            }
            : {
                astrologer_id: (await this.getAstrologerByUserId(userId)).astrologer_id,
                status: 'ACTIVE'
            };
        const active = await database_1.prisma.chat_sessions.findFirst({
            where,
            orderBy: { requested_at: 'desc' },
            select: { chat_session_id: true }
        });
        if (!active)
            return null;
        return this.getSessionDetails(userId, active.chat_session_id);
    }
    /**
     * 8c. Mark messages from the other participant as read & broadcast receipt.
     * REC-004: Monotonic read-cursor guard — if `lastReadMessageId` points to an already-read
     * or older message than the highest read peer message, safely ignore without regressing state.
     */
    async markMessagesRead(userId, sessionId, lastReadMessageId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not a participant in this chat session', 'FORBIDDEN');
        }
        const now = await (0, db_clock_1.getDbNow)();
        let sentAtCutoff;
        if (lastReadMessageId) {
            const targetMsg = await database_1.prisma.chat_messages.findFirst({
                where: {
                    chat_message_id: lastReadMessageId,
                    chat_session_id: sessionId
                },
                select: { chat_message_id: true, sent_at: true, is_read: true, sender_user_id: true }
            });
            if (!targetMsg) {
                return {
                    chat_session_id: sessionId,
                    updatedCount: 0,
                    ignored: true,
                    reason: 'CURSOR_MESSAGE_NOT_FOUND',
                    readAt: now.toISOString()
                };
            }
            const latestReadPeerMsg = await database_1.prisma.chat_messages.findFirst({
                where: {
                    chat_session_id: sessionId,
                    sender_user_id: { not: userId },
                    is_read: true
                },
                orderBy: [{ sent_at: 'desc' }, { chat_message_id: 'desc' }],
                select: { chat_message_id: true, sent_at: true }
            });
            if (latestReadPeerMsg &&
                targetMsg.sent_at.getTime() <= latestReadPeerMsg.sent_at.getTime()) {
                // Backward or already-covered read cursor -> ignore monotonically
                return {
                    chat_session_id: sessionId,
                    updatedCount: 0,
                    ignored: true,
                    reason: 'BACKWARD_CURSOR_IGNORED',
                    readAt: now.toISOString()
                };
            }
            sentAtCutoff = targetMsg.sent_at;
        }
        const result = await database_1.prisma.chat_messages.updateMany({
            where: {
                chat_session_id: sessionId,
                sender_user_id: { not: userId },
                is_read: false,
                ...(sentAtCutoff ? { sent_at: { lte: sentAtCutoff } } : {})
            },
            data: { is_read: true }
        });
        const io = (0, socket_1.getSocketIO)();
        if (io && result.count > 0) {
            const readPayload = {
                sessionId,
                chat_session_id: sessionId,
                readByUserId: userId.toString(),
                readerId: userId.toString(),
                lastReadMessageId: lastReadMessageId ?? null,
                readAt: now.toISOString()
            };
            io.to(`chat:${sessionId}`).emit('chat:messages:read', readPayload);
            io.to(`chat:${sessionId}`).emit('chat:read:update', readPayload);
        }
        return {
            chat_session_id: sessionId,
            updatedCount: result.count,
            ignored: false,
            readAt: now.toISOString()
        };
    }
    /**
     * 8d. Authoritative reconnect / recovery snapshot (TDD Section 11 & 15.1, NET-007)
     */
    async reconnectSession(userId, sessionId) {
        let details = await this.getSessionDetails(userId, sessionId);
        const dbNow = await (0, db_clock_1.getDbNow)();
        // NET-007: If reconnecting to a PENDING session past its grace/expiry deadline, finalize to EXPIRED
        if (details.status === 'PENDING' &&
            details.expires_at &&
            new Date(details.expires_at).getTime() <= dbNow.getTime()) {
            await database_1.prisma.chat_sessions.updateMany({
                where: {
                    chat_session_id: sessionId,
                    status: 'PENDING',
                    expires_at: { lte: dbNow }
                },
                data: {
                    status: 'EXPIRED',
                    billing_status: 'NOT_STARTED',
                    end_reason: 'ASTROLOGER_TIMEOUT',
                    ended_at: dbNow,
                    updated_at: dbNow
                }
            });
            details = await this.getSessionDetails(userId, sessionId);
        }
        const [latestMsg, unreadCount] = await Promise.all([
            database_1.prisma.chat_messages.findFirst({
                where: { chat_session_id: sessionId },
                orderBy: [{ sent_at: 'desc' }, { chat_message_id: 'desc' }],
                select: { chat_message_id: true, sent_at: true }
            }),
            database_1.prisma.chat_messages.count({
                where: {
                    chat_session_id: sessionId,
                    sender_user_id: { not: userId },
                    is_read: false
                }
            })
        ]);
        return {
            ...details,
            can_send_messages: details.status === 'ACTIVE',
            is_terminal: ['COMPLETED', 'REJECTED', 'EXPIRED', 'CANCELLED', 'FAILED'].includes(details.status),
            last_message_id: latestMsg?.chat_message_id ?? null,
            last_message_sent_at: latestMsg?.sent_at?.toISOString() ?? null,
            unread_count: unreadCount,
            server_time: dbNow.toISOString()
        };
    }
    /**
     * 8e. Authoritative current or final billing summary / receipt (TDD Section 11)
     */
    async getSessionSummary(userId, sessionId) {
        const details = await this.getSessionDetails(userId, sessionId);
        return {
            chat_session_id: details.chat_session_id,
            status: details.status,
            billing_status: details.billing_status,
            rate_per_minute: details.rate_per_minute,
            elapsed_seconds: details.elapsed_seconds,
            billable_minutes: details.billable_minutes,
            gross_amount: details.gross_amount,
            astrologer_earning: details.astrologer_earning,
            billing_started_at: details.billing_started_at,
            ended_at: details.ended_at,
            end_reason: details.end_reason,
            billing_intervals: details.billing_intervals,
            customer: details.customer,
            astrologer: details.astrologer
        };
    }
    /**
     * Admin: List chat sessions with optional status/participant filters (TDD Section 11 & 18)
     */
    async adminListSessions(filter) {
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 20));
        const skip = (page - 1) * limit;
        const where = {};
        if (filter.status)
            where.status = filter.status;
        if (filter.customerUserId)
            where.customer_user_id = BigInt(filter.customerUserId);
        if (filter.astrologerId)
            where.astrologer_id = BigInt(filter.astrologerId);
        const [total, list] = await Promise.all([
            database_1.prisma.chat_sessions.count({ where }),
            database_1.prisma.chat_sessions.findMany({
                where,
                skip,
                take: limit,
                orderBy: { requested_at: 'desc' },
                include: {
                    customer: { select: { user_id: true, full_name: true, mobile_no: true } },
                    astrologers: { select: { astrologer_id: true, display_name: true } }
                }
            })
        ]);
        return {
            sessions: list.map((s) => ({
                chat_session_id: s.chat_session_id,
                status: s.status,
                billing_status: s.billing_status,
                rate_per_minute: Number(s.rate_per_minute),
                billable_minutes: s.billable_minutes,
                gross_amount: Number(s.gross_amount),
                astrologer_earning: Number(s.astrologer_earning),
                requested_at: s.requested_at,
                billing_started_at: s.billing_started_at,
                ended_at: s.ended_at,
                end_reason: s.end_reason,
                customer: {
                    user_id: Number(s.customer.user_id),
                    name: s.customer.full_name
                },
                astrologer: {
                    astrologer_id: Number(s.astrologers.astrologer_id),
                    display_name: s.astrologers.display_name
                }
            })),
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * Admin: Inspect session timeline, billing intervals & audit events (without exposing messages)
     */
    async adminGetSessionDetails(sessionId) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: {
                customer: { select: { user_id: true, full_name: true } },
                astrologers: { select: { astrologer_id: true, display_name: true } },
                chat_billing_entries: { orderBy: { minute_number: 'asc' } },
                chat_session_events: { orderBy: { created_at: 'asc' } }
            }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        return {
            chat_session_id: session.chat_session_id,
            status: session.status,
            billing_status: session.billing_status,
            rate_per_minute: Number(session.rate_per_minute),
            billable_minutes: session.billable_minutes,
            gross_amount: Number(session.gross_amount),
            astrologer_earning: Number(session.astrologer_earning),
            requested_at: session.requested_at,
            accepted_at: session.accepted_at,
            billing_started_at: session.billing_started_at,
            ended_at: session.ended_at,
            end_reason: session.end_reason,
            customer: {
                user_id: Number(session.customer.user_id),
                name: session.customer.full_name
            },
            astrologer: {
                astrologer_id: Number(session.astrologers.astrologer_id),
                display_name: session.astrologers.display_name
            },
            billing_intervals: session.chat_billing_entries.map((b) => ({
                minute: b.minute_number,
                amount: Number(b.amount),
                status: b.status,
                billed_at: b.billed_at
            })),
            timeline_events: session.chat_session_events.map((e) => ({
                event_type: e.event_type,
                actor_user_id: e.actor_user_id ? Number(e.actor_user_id) : null,
                payload: e.payload,
                created_at: e.created_at
            }))
        };
    }
    /**
     * Admin: Audited access to chat messages (requires explicit reason; records audit trail)
     */
    async adminGetSessionMessages(adminUserId, sessionId, reason) {
        const cleanReason = (reason || '').trim();
        if (cleanReason.length < 5) {
            throw new app_error_1.BadRequestError('A clear audit reason (minimum 5 characters) is required to view chat messages.', 'AUDIT_REASON_REQUIRED');
        }
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: { select: { user_id: true } } }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        await database_1.prisma.chat_session_events.create({
            data: {
                chat_session_id: sessionId,
                actor_user_id: adminUserId,
                event_type: 'ADMIN_MESSAGES_VIEWED',
                payload: {
                    reason: cleanReason,
                    viewedAt: new Date().toISOString()
                }
            }
        });
        const messages = await database_1.prisma.chat_messages.findMany({
            where: { chat_session_id: sessionId },
            orderBy: [{ sent_at: 'asc' }, { chat_message_id: 'asc' }],
            take: 200
        });
        return {
            chat_session_id: sessionId,
            audit_logged: true,
            messages: messages.map((m) => ({
                chat_message_id: m.chat_message_id,
                sender_user_id: Number(m.sender_user_id),
                sender_role: m.sender_user_id === session.astrologers.user_id ? 'ASTROLOGER' : 'CUSTOMER',
                message_type: m.message_type,
                message_text: m.message_text,
                is_read: Boolean(m.is_read),
                sent_at: m.sent_at
            }))
        };
    }
    /**
     * Admin: Force-end an active chat session with settlement & audit trail
     */
    async adminForceEndSession(adminUserId, sessionId, reason) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const endReason = reason?.trim() || 'ADMIN_FORCE_ENDED';
        const settled = await chat_billing_service_1.chatBillingService.settleSession(sessionId, endReason, adminUserId);
        const billingStart = settled?.billing_started_at ?? session.billing_started_at;
        const endedAt = settled?.ended_at ?? (await (0, db_clock_1.getDbNow)());
        const elapsedSeconds = billingStart
            ? Math.max(0, Math.floor((endedAt.getTime() - billingStart.getTime()) / 1000))
            : 0;
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            const endedPayload = {
                chat_session_id: sessionId,
                sessionId,
                status: 'COMPLETED',
                ended_at: endedAt.toISOString(),
                elapsed_seconds: elapsedSeconds,
                elapsedSeconds,
                billable_minutes: settled?.billable_minutes ?? 0,
                gross_amount: Number(settled?.gross_amount ?? 0),
                astrologer_earning: Number(settled?.astrologer_earning ?? 0),
                reason: endReason,
                endReason
            };
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${session.astrologer_id}`)
                .emit('chat:session:ended', endedPayload);
        }
        return {
            chat_session_id: sessionId,
            status: 'COMPLETED',
            elapsed_seconds: elapsedSeconds,
            billable_minutes: settled?.billable_minutes ?? 0,
            gross_amount: Number(settled?.gross_amount ?? 0),
            astrologer_earning: Number(settled?.astrologer_earning ?? 0),
            end_reason: endReason
        };
    }
    /**
     * BILL-012 / ADM-003 / ADM-004: Admin issues an idempotent refund/adjustment for a chat session.
     * - Requires SUPER_ADMIN, ADMIN, or FINANCE_ADMIN role.
     * - Original debit ledger entries remain immutable; creates a separate CHAT_REFUND credit entry.
     * - Duplicate calls with the same idempotencyKey produce strictly ONE refund.
     */
    async adminRefundSession(adminUserId, adminRoles, sessionId, dto) {
        const normalizedRoles = (adminRoles || []).map((r) => String(r).toUpperCase());
        const canRefund = normalizedRoles.some((r) => ['SUPER_ADMIN', 'ADMIN', 'FINANCE_ADMIN'].includes(r));
        if (!canRefund) {
            throw new app_error_1.ForbiddenError('Insufficient permissions to issue chat consultation refunds.', 'INSUFFICIENT_PERMISSIONS');
        }
        const cleanReason = (dto.reason || '').trim();
        if (cleanReason.length < 5) {
            throw new app_error_1.BadRequestError('A clear audit reason (minimum 5 characters) is required for chat refunds.', 'AUDIT_REASON_REQUIRED');
        }
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const grossAmount = Number(session.gross_amount ?? 0);
        const refundAmount = Math.round(Number(dto.amount) * 100) / 100;
        if (!Number.isFinite(refundAmount) || refundAmount <= 0) {
            throw new app_error_1.BadRequestError('Refund amount must be greater than zero.', 'INVALID_AMOUNT');
        }
        if (refundAmount > grossAmount) {
            throw new app_error_1.BadRequestError(`Refund amount (₹${refundAmount.toFixed(2)}) cannot exceed session gross amount (₹${grossAmount.toFixed(2)}).`, 'REFUND_EXCEEDS_GROSS');
        }
        const keyPart = (dto.idempotencyKey || `default_${refundAmount.toFixed(2)}`).trim();
        const idempotencyKey = `chat:refund:${sessionId}:${keyPart}`;
        const referenceNo = `CHAT_REF_${sessionId.substring(0, 8).toUpperCase()}`;
        const creditResult = await wallet_service_1.walletService.credit({
            userId: session.customer_user_id,
            amount: refundAmount,
            transactionType: 'CHAT_REFUND',
            referenceNo,
            referenceType: 'CHAT_SESSION',
            referenceId: sessionId,
            idempotencyKey,
            remarks: `Admin chat refund (${cleanReason})`
        });
        // Only log audit event on first execution (not on idempotent replay)
        if (!creditResult.duplicate) {
            await database_1.prisma.chat_session_events.create({
                data: {
                    chat_session_id: sessionId,
                    actor_user_id: adminUserId,
                    event_type: 'ADMIN_REFUND_ISSUED',
                    payload: {
                        refundAmount,
                        reason: cleanReason,
                        idempotencyKey,
                        walletTransactionId: creditResult.transactionId,
                        refundedAt: (await (0, db_clock_1.getDbNow)()).toISOString()
                    }
                }
            });
        }
        return {
            chat_session_id: sessionId,
            refund_amount: refundAmount,
            wallet_transaction_id: creditResult.transactionId,
            idempotent_replay: Boolean(creditResult.duplicate),
            reason: cleanReason
        };
    }
    /**
     * CHAT-017: Safe termination policy when an admin suspends/disables an astrologer.
     * - Cancels/rejects any PENDING requests with ₹0 charge & notifies customers.
     * - Gracefully settles & force-ends any ACTIVE chat sessions with reason ASTROLOGER_SUSPENDED.
     */
    async handleAstrologerSuspended(astrologerId, adminUserId, reason) {
        const now = await (0, db_clock_1.getDbNow)();
        const cleanReason = reason?.trim() || 'ASTROLOGER_SUSPENDED';
        const openSessions = await database_1.prisma.chat_sessions.findMany({
            where: {
                astrologer_id: astrologerId,
                status: { in: ['PENDING', 'ACTIVE'] }
            },
            select: {
                chat_session_id: true,
                customer_user_id: true,
                status: true
            }
        });
        const io = (0, socket_1.getSocketIO)();
        let rejectedPending = 0;
        let endedActive = 0;
        for (const s of openSessions) {
            if (s.status === 'PENDING') {
                const res = await database_1.prisma.chat_sessions.updateMany({
                    where: { chat_session_id: s.chat_session_id, status: 'PENDING' },
                    data: {
                        status: 'REJECTED',
                        billing_status: 'NOT_STARTED',
                        end_reason: 'ASTROLOGER_SUSPENDED',
                        ended_at: now,
                        ended_by_user_id: adminUserId,
                        updated_at: now
                    }
                });
                if (res.count > 0) {
                    rejectedPending += 1;
                    await database_1.prisma.chat_session_events.create({
                        data: {
                            chat_session_id: s.chat_session_id,
                            actor_user_id: adminUserId,
                            event_type: 'REQUEST_REJECTED',
                            payload: { reason: cleanReason, trigger: 'ASTROLOGER_SUSPENDED' }
                        }
                    });
                    if (io) {
                        io.to(`user:${s.customer_user_id}`).emit('chat:request:rejected', {
                            chat_session_id: s.chat_session_id,
                            reason: 'Astrologer is no longer available. No charges were applied.'
                        });
                    }
                }
            }
            else if (s.status === 'ACTIVE') {
                await this.adminForceEndSession(adminUserId, s.chat_session_id, 'ASTROLOGER_SUSPENDED');
                endedActive += 1;
            }
        }
        return {
            astrologer_id: Number(astrologerId),
            rejected_pending: rejectedPending,
            ended_active: endedActive
        };
    }
    /**
     * 9. Send a message (REST fallback)
     */
    async sendMessage(senderUserId, sessionId, dto) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        if (session.status !== 'ACTIVE' || session.billing_status === 'NOT_STARTED') {
            throw new app_error_1.BadRequestError(`Cannot send message to chat in ${session.status} state`, 'CHAT_NOT_ACTIVE');
        }
        if (session.billing_status === 'PAUSED') {
            throw new app_error_1.BadRequestError('Chat is currently paused while customer recharges wallet.', 'CHAT_PAUSED');
        }
        const isCustomer = session.customer_user_id === senderUserId;
        const isAstrologer = session.astrologers.user_id === senderUserId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not a participant in this chat session', 'FORBIDDEN');
        }
        const senderRole = isAstrologer ? 'ASTROLOGER' : 'CUSTOMER';
        const formatAttachment = (att) => att
            ? {
                attachment_id: att.attachment_id,
                filename: att.original_filename,
                mime_type: att.mime_type,
                media_type: att.media_type,
                storage_key: att.storage_key,
                file_url: att.storage_key?.startsWith('/') ? att.storage_key : `/uploads/${att.storage_key}`,
                duration_seconds: att.duration_seconds
            }
            : null;
        // Client idempotency check (scoped to session + sender + client_message_id)
        if (dto.clientMessageId) {
            const existing = await database_1.prisma.chat_messages.findFirst({
                where: {
                    chat_session_id: sessionId,
                    sender_user_id: senderUserId,
                    client_message_id: dto.clientMessageId
                },
                include: { attachment: true }
            });
            if (existing) {
                return {
                    chat_message_id: existing.chat_message_id,
                    chat_session_id: existing.chat_session_id,
                    sender_user_id: Number(existing.sender_user_id),
                    sender_role: senderRole,
                    message_type: existing.message_type,
                    message_text: existing.message_text,
                    client_message_id: existing.client_message_id,
                    is_read: Boolean(existing.is_read),
                    attachment: formatAttachment(existing.attachment),
                    sent_at: existing.sent_at
                };
            }
        }
        const sentAt = await (0, db_clock_1.getDbNow)();
        const msg = await database_1.prisma.chat_messages.create({
            data: {
                chat_session_id: sessionId,
                sender_user_id: senderUserId,
                message_type: dto.messageType || 'TEXT',
                message_text: (dto.text || dto.messageText || '').trim(),
                attachment_id: dto.attachmentId,
                client_message_id: dto.clientMessageId,
                sent_at: sentAt
            },
            include: {
                attachment: true
            }
        });
        const formatted = {
            chat_message_id: msg.chat_message_id,
            chat_session_id: msg.chat_session_id,
            sender_user_id: Number(msg.sender_user_id),
            sender_role: senderRole,
            message_type: msg.message_type,
            message_text: msg.message_text,
            client_message_id: msg.client_message_id,
            is_read: Boolean(msg.is_read),
            attachment: formatAttachment(msg.attachment),
            sent_at: msg.sent_at
        };
        // Emit live message to chat room AND both participant personal rooms (Socket.IO deduplicates per socket)
        // so delivery succeeds immediately even if a client is reconnecting or still joining the chat room.
        const io = (0, socket_1.getSocketIO)();
        if (io) {
            io.to(`chat:${sessionId}`)
                .to(`user:${session.customer_user_id}`)
                .to(`astrologer:${session.astrologer_id}`)
                .to(`user:${session.astrologers.user_id}`)
                .emit('chat:message:new', formatted);
        }
        const recipientUserId = senderUserId === session.customer_user_id
            ? session.astrologers.user_id
            : session.customer_user_id;
        void push_notification_service_1.pushNotificationService.sendToUser(recipientUserId, {
            title: senderUserId === session.customer_user_id
                ? 'New message from Customer'
                : `Message from ${session.astrologers.display_name}`,
            body: formatted.message_text?.slice(0, 140) || 'Sent an attachment',
            channelId: 'consultations',
            priority: 'high',
            data: {
                type: 'CHAT_MESSAGE',
                sessionId,
            },
        });
        return formatted;
    }
    /**
     * 10. Fetch paginated message history (supports before/after cursor for reconnect sync)
     */
    async getMessages(userId, sessionId, filter) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Chat session not found', 'CHAT_SESSION_NOT_FOUND');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not authorized to view this session', 'FORBIDDEN');
        }
        const page = Math.max(1, filter.page || 1);
        const limit = Math.min(100, Math.max(1, filter.limit || 50));
        const skip = (page - 1) * limit;
        const where = {
            chat_session_id: sessionId
        };
        if (filter.before && filter.after) {
            const afterDate = new Date(new Date(filter.after).getTime() - 1000);
            where.sent_at = { lt: new Date(filter.before), gte: afterDate };
        }
        else if (filter.before) {
            where.sent_at = { lt: new Date(filter.before) };
        }
        else if (filter.after) {
            const afterDate = new Date(new Date(filter.after).getTime() - 1000);
            where.sent_at = { gte: afterDate };
        }
        const [total, messages] = await Promise.all([
            database_1.prisma.chat_messages.count({ where }),
            database_1.prisma.chat_messages.findMany({
                where,
                skip,
                take: limit,
                orderBy: [{ sent_at: 'asc' }, { chat_message_id: 'asc' }],
                include: {
                    attachment: true
                }
            })
        ]);
        return {
            chat_session_id: sessionId,
            messages: messages.map(m => ({
                chat_message_id: m.chat_message_id,
                chat_session_id: m.chat_session_id,
                sender_user_id: Number(m.sender_user_id),
                sender_role: m.sender_user_id === session.astrologers.user_id ? 'ASTROLOGER' : 'CUSTOMER',
                message_type: m.message_type,
                message_text: m.message_text,
                client_message_id: m.client_message_id,
                is_read: Boolean(m.is_read),
                sent_at: m.sent_at,
                attachment: m.attachment ? {
                    attachment_id: m.attachment.attachment_id,
                    filename: m.attachment.original_filename,
                    mime_type: m.attachment.mime_type,
                    media_type: m.attachment.media_type,
                    storage_key: m.attachment.storage_key,
                    file_url: m.attachment.storage_key?.startsWith('/')
                        ? m.attachment.storage_key
                        : `/uploads/${m.attachment.storage_key}`,
                    duration_seconds: m.attachment.duration_seconds
                } : null
            })),
            pagination: {
                total,
                page,
                limit,
                total_pages: Math.ceil(total / limit)
            }
        };
    }
    /**
     * 11. Create attachment record for uploaded media
     */
    async createAttachment(userId, sessionId, dto) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session || session.status !== 'ACTIVE') {
            throw new app_error_1.BadRequestError('Attachments can only be uploaded to an active chat session', 'CHAT_NOT_ACTIVE');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not a participant in this chat session', 'FORBIDDEN');
        }
        // ATT-002 / ATT-003 / ATT-004 / ATT-005: Strict MIME allowlist, size, extension, magic-byte & malware validation
        const { sanitizedFilename } = (0, chat_attachment_validator_1.validateAttachmentUpload)(dto);
        const storageKey = `chat/${sessionId}/${Date.now()}_${sanitizedFilename}`;
        const attachment = await database_1.prisma.chat_attachments.create({
            data: {
                chat_session_id: sessionId,
                uploaded_by_user_id: userId,
                storage_provider: 'LOCAL',
                storage_key: storageKey,
                original_filename: sanitizedFilename,
                mime_type: dto.mimeType.trim().toLowerCase(),
                file_size_bytes: BigInt(dto.sizeBytes),
                media_type: dto.mediaType,
                duration_seconds: dto.durationSeconds,
                scan_status: 'CLEAN'
            }
        });
        return {
            attachment_id: attachment.attachment_id,
            upload_url: `/api/v1/chat/media-upload-simulated?key=${encodeURIComponent(storageKey)}`,
            storage_key: storageKey,
            filename: attachment.original_filename,
            media_type: attachment.media_type
        };
    }
    /**
     * 12. Direct base64 file/image attachment upload for Customer & Astrologer active chats.
     * Validates MIME allowlist, extension, size, binary magic bytes, and malware signatures,
     * stores the file under /uploads/chat/<sessionId>/, and returns the durable attachment record.
     */
    async uploadAttachment(userId, sessionId, dto) {
        const session = await database_1.prisma.chat_sessions.findUnique({
            where: { chat_session_id: sessionId },
            include: { astrologers: true }
        });
        if (!session || session.status !== 'ACTIVE') {
            throw new app_error_1.BadRequestError('Attachments can only be uploaded to an active chat session', 'CHAT_NOT_ACTIVE');
        }
        const isCustomer = session.customer_user_id === userId;
        const isAstrologer = session.astrologers.user_id === userId;
        if (!isCustomer && !isAstrologer) {
            throw new app_error_1.ForbiddenError('You are not a participant in this chat session', 'FORBIDDEN');
        }
        const rawBase64 = (dto.fileBase64 || '').trim();
        const cleanedBase64 = rawBase64.includes(';base64,')
            ? rawBase64.slice(rawBase64.indexOf(';base64,') + 8)
            : rawBase64;
        const buffer = Buffer.from(cleanedBase64, 'base64');
        if (!buffer || buffer.length === 0) {
            throw new app_error_1.BadRequestError('Uploaded file content is empty or invalid base64.', 'INVALID_FILE_CONTENT');
        }
        const headerBase64 = buffer.subarray(0, Math.min(512, buffer.length)).toString('base64');
        const { sanitizedFilename } = (0, chat_attachment_validator_1.validateAttachmentUpload)({
            filename: dto.filename,
            mimeType: dto.mimeType,
            sizeBytes: buffer.length,
            mediaType: dto.mediaType,
            durationSeconds: dto.durationSeconds,
            headerBase64
        });
        const safeSessionDir = sessionId.replace(/[^a-zA-Z0-9_-]/g, '');
        const storedName = `${Date.now()}_${sanitizedFilename}`;
        const targetDir = path_1.default.resolve(process.cwd(), 'uploads', 'chat', safeSessionDir);
        await fs_1.default.promises.mkdir(targetDir, { recursive: true });
        const targetPath = path_1.default.join(targetDir, storedName);
        await fs_1.default.promises.writeFile(targetPath, buffer);
        const publicUrl = `/uploads/chat/${safeSessionDir}/${storedName}`;
        const attachment = await database_1.prisma.chat_attachments.create({
            data: {
                chat_session_id: sessionId,
                uploaded_by_user_id: userId,
                storage_provider: 'LOCAL',
                storage_key: publicUrl,
                original_filename: sanitizedFilename,
                mime_type: dto.mimeType.trim().toLowerCase(),
                file_size_bytes: BigInt(buffer.length),
                media_type: dto.mediaType,
                duration_seconds: dto.durationSeconds,
                scan_status: 'CLEAN'
            }
        });
        return {
            attachment_id: attachment.attachment_id,
            storage_key: publicUrl,
            file_url: publicUrl,
            filename: attachment.original_filename,
            mime_type: attachment.mime_type,
            media_type: attachment.media_type,
            size_bytes: buffer.length
        };
    }
}
exports.ChatService = ChatService;
exports.chatService = new ChatService();
