"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminCustomersService = exports.AdminCustomersService = void 0;
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const admin_audit_service_1 = require("../audit/admin-audit.service");
function toPaise(val) {
    const n = Number(val ?? 0);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function paiseToInr(paise) {
    return (paise / 100).toFixed(2);
}
function parseUserId(raw) {
    if (!/^\d+$/.test(raw)) {
        throw new app_error_1.BadRequestError('Invalid customer user ID', 'INVALID_CUSTOMER_ID');
    }
    return BigInt(raw);
}
function customerWhereBase() {
    return {
        admin_details: { is: null },
        astrologers_astrologers_user_idTousers: { is: null },
    };
}
class AdminCustomersService {
    async listCustomers(query) {
        const { page, limit, search, status, walletStatus, isMobileVerified, sortBy, sortOrder, } = query;
        const baseWhere = customerWhereBase();
        const searchFilter = search
            ? {
                OR: [
                    { full_name: { contains: search, mode: 'insensitive' } },
                    { email: { contains: search, mode: 'insensitive' } },
                    { mobile_no: { contains: search, mode: 'insensitive' } },
                    ...(/^\d+$/.test(search) ? [{ user_id: BigInt(search) }] : []),
                ],
            }
            : {};
        const extraFilters = {
            ...(walletStatus === 'BLOCKED'
                ? { wallets: { status: 'BLOCKED' } }
                : walletStatus === 'ACTIVE'
                    ? { OR: [{ wallets: { is: null } }, { wallets: { status: 'ACTIVE' } }] }
                    : {}),
            ...(isMobileVerified === 'true'
                ? { is_mobile_verified: true }
                : isMobileVerified === 'false'
                    ? { is_mobile_verified: false }
                    : {}),
        };
        const where = {
            ...baseWhere,
            ...searchFilter,
            ...extraFilters,
            ...(status ? { status } : {}),
        };
        const statusCountWhere = {
            ...baseWhere,
            ...searchFilter,
            ...extraFilters,
        };
        const orderBy = sortBy === 'wallet_balance'
            ? { wallet_balance: sortOrder }
            : sortBy === 'full_name'
                ? { full_name: sortOrder }
                : { created_on: sortOrder };
        const [total, users, groupedStatuses, pendingDeletionsCount] = await Promise.all([
            database_1.prisma.users.count({ where }),
            database_1.prisma.users.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy,
                include: {
                    customer_details_customer_details_user_idTousers: {
                        select: {
                            total_recharge: true,
                            total_spent: true,
                            preferred_language: true,
                            referral_code: true,
                        },
                    },
                    wallets: {
                        select: {
                            wallet_id: true,
                            balance: true,
                            held_balance: true,
                            status: true,
                        },
                    },
                    _count: {
                        select: {
                            chat_sessions_customer: true,
                            pooja_bookings: true,
                            kundli_profiles: true,
                            support_tickets: true,
                        },
                    },
                },
            }),
            database_1.prisma.users.groupBy({
                by: ['status'],
                where: statusCountWhere,
                _count: { _all: true },
            }),
            database_1.prisma.account_deletion_requests
                ? database_1.prisma.account_deletion_requests.count({ where: { status: 'PENDING' } })
                : Promise.resolve(0),
        ]);
        const statusCounts = {
            ALL: 0,
            ACTIVE: 0,
            SUSPENDED: 0,
            BLOCKED: 0,
            DEACTIVATED: 0,
        };
        for (const row of groupedStatuses) {
            const key = (row.status || 'ACTIVE').toUpperCase();
            statusCounts[key] = (statusCounts[key] ?? 0) + row._count._all;
            statusCounts.ALL += row._count._all;
        }
        const userIds = users.map((u) => u.user_id);
        const [paidOrdersByUser, chatsByUser, poojasByUser] = await Promise.all([
            userIds.length > 0
                ? database_1.prisma.payment_orders.groupBy({
                    by: ['user_id'],
                    where: { user_id: { in: userIds }, status: 'SUCCESS' },
                    _sum: { base_amount: true, amount: true },
                })
                : Promise.resolve([]),
            userIds.length > 0
                ? database_1.prisma.chat_sessions.groupBy({
                    by: ['customer_user_id'],
                    where: {
                        customer_user_id: { in: userIds },
                        status: { in: ['COMPLETED', 'ENDED'] },
                    },
                    _sum: { gross_amount: true },
                })
                : Promise.resolve([]),
            userIds.length > 0
                ? database_1.prisma.pooja_bookings.findMany({
                    where: {
                        user_id: { in: userIds },
                        status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                    },
                    select: { user_id: true, price_snapshot: true },
                })
                : Promise.resolve([]),
        ]);
        const rechargeMap = new Map(paidOrdersByUser.map((r) => [
            String(r.user_id),
            toPaise(r._sum.base_amount ?? r._sum.amount ?? 0),
        ]));
        const spentMap = new Map();
        for (const c of chatsByUser) {
            const k = String(c.customer_user_id);
            spentMap.set(k, (spentMap.get(k) ?? 0) + toPaise(c._sum.gross_amount ?? 0));
        }
        for (const b of poojasByUser) {
            const k = String(b.user_id);
            const snap = (b.price_snapshot ?? {});
            spentMap.set(k, (spentMap.get(k) ?? 0) + toPaise(snap.totalPrice ?? snap.total_amount ?? snap.amount ?? 0));
        }
        const items = users.map((u) => {
            const walletBalance = u.wallets?.balance ?? u.wallet_balance ?? 0;
            const details = u.customer_details_customer_details_user_idTousers;
            const uid = String(u.user_id);
            const totalRechargePaise = rechargeMap.get(uid) ?? toPaise(details?.total_recharge ?? 0);
            const totalSpentPaise = spentMap.get(uid) ?? toPaise(details?.total_spent ?? 0);
            return {
                userId: uid,
                fullName: u.full_name ?? null,
                email: u.email ?? null,
                mobileNo: u.mobile_no,
                countryCode: u.country_code ?? null,
                status: u.status ?? 'ACTIVE',
                isActive: Boolean(u.is_active),
                isMobileVerified: Boolean(u.is_mobile_verified),
                isEmailVerified: Boolean(u.is_email_verified),
                walletBalanceInr: paiseToInr(toPaise(walletBalance)),
                walletStatus: u.wallets?.status ?? 'ACTIVE',
                totalRechargeInr: paiseToInr(totalRechargePaise),
                totalSpentInr: paiseToInr(totalSpentPaise),
                preferredLanguage: details?.preferred_language ?? null,
                consultationsCount: u._count.chat_sessions_customer,
                poojaBookingsCount: u._count.pooja_bookings,
                kundliProfilesCount: u._count.kundli_profiles,
                supportTicketsCount: u._count.support_tickets,
                createdOn: u.created_on ? u.created_on.toISOString() : new Date(0).toISOString(),
            };
        });
        return {
            items,
            statusCounts,
            summary: {
                totalCustomers: statusCounts.ALL ?? 0,
                activeCount: statusCounts.ACTIVE ?? 0,
                suspendedOrBlockedCount: (statusCounts.SUSPENDED ?? 0) + (statusCounts.BLOCKED ?? 0),
                pendingDeletionsCount,
            },
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        };
    }
    async getCustomerDetail(rawUserId) {
        const userId = parseUserId(rawUserId);
        const user = await database_1.prisma.users.findFirst({
            where: {
                user_id: userId,
                ...customerWhereBase(),
            },
            include: {
                customer_details_customer_details_user_idTousers: {
                    include: {
                        users_customer_details_referred_byTousers: {
                            select: { user_id: true, full_name: true, mobile_no: true },
                        },
                    },
                },
                customer_preferences: true,
                wallets: {
                    include: {
                        wallet_accounts: true,
                    },
                },
                kundli_profiles: {
                    where: { deleted_at: null },
                    orderBy: [{ is_default: 'desc' }, { created_on: 'desc' }],
                },
                user_sessions: {
                    where: { session_type: 'CUSTOMER' },
                    orderBy: { last_active_at: 'desc' },
                    take: 20,
                },
                user_devices: {
                    orderBy: { login_time: 'desc' },
                    take: 15,
                },
                user_login_history: {
                    orderBy: { login_time: 'desc' },
                    take: 20,
                },
                user_consents: {
                    orderBy: { created_at: 'desc' },
                    take: 25,
                },
                customer_astrologer_follows: {
                    where: { is_active: true },
                    include: {
                        astrologers: {
                            select: {
                                astrologer_id: true,
                                display_name: true,
                                profile_image: true,
                                is_online: true,
                            },
                        },
                    },
                    orderBy: { created_at: 'desc' },
                    take: 30,
                },
                favorite_astrologers: {
                    include: {
                        astrologers: {
                            select: {
                                astrologer_id: true,
                                display_name: true,
                                profile_image: true,
                                is_online: true,
                            },
                        },
                    },
                    orderBy: { created_on: 'desc' },
                    take: 30,
                },
                customer_recent_astrologers: {
                    include: {
                        astrologers: {
                            select: {
                                astrologer_id: true,
                                display_name: true,
                                profile_image: true,
                            },
                        },
                    },
                    orderBy: { last_interacted_at: 'desc' },
                    take: 15,
                },
                account_deletion_requests: {
                    orderBy: { created_at: 'desc' },
                    take: 5,
                },
            },
        });
        if (!user) {
            throw new app_error_1.NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
        }
        const [consultationsCount, poojaBookingsCount, reviewsCount, supportTicketsCount, refundsCount, referralsCount, activeHoldsCount, paidOrdersAgg, completedChatsAgg, confirmedPoojasList,] = await Promise.all([
            database_1.prisma.chat_sessions.count({ where: { customer_user_id: userId } }),
            database_1.prisma.pooja_bookings.count({ where: { user_id: userId } }),
            database_1.prisma.common_reviews.count({ where: { customer_id: userId } }),
            database_1.prisma.support_tickets.count({ where: { user_id: userId } }),
            database_1.prisma.booking_refund_requests.count({ where: { customer_id: userId } }),
            database_1.prisma.referrals.count({ where: { referrer_user_id: userId } }),
            user.wallets
                ? database_1.prisma.wallet_holds.count({
                    where: { wallet_id: user.wallets.wallet_id, status: { in: ['HELD', 'ACTIVE'] } },
                })
                : Promise.resolve(0),
            database_1.prisma.payment_orders.aggregate({
                where: { user_id: userId, status: 'SUCCESS' },
                _sum: { base_amount: true, amount: true },
            }),
            database_1.prisma.chat_sessions.aggregate({
                where: { customer_user_id: userId, status: { in: ['COMPLETED', 'ENDED'] } },
                _sum: { gross_amount: true },
            }),
            database_1.prisma.pooja_bookings.findMany({
                where: {
                    user_id: userId,
                    status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                },
                select: { price_snapshot: true },
            }),
        ]);
        const realRechargePaise = toPaise(paidOrdersAgg._sum.base_amount ?? paidOrdersAgg._sum.amount ?? 0);
        let realSpentPaise = toPaise(completedChatsAgg._sum.gross_amount ?? 0);
        for (const pb of confirmedPoojasList) {
            const snap = (pb.price_snapshot ?? {});
            realSpentPaise += toPaise(snap.totalPrice ?? snap.total_amount ?? snap.amount ?? 0);
        }
        const walletAccounts = user.wallets?.wallet_accounts ?? [];
        const realAccountPaise = toPaise(walletAccounts.find((a) => a.account_type === 'REAL')?.balance ?? 0);
        const promoAccountPaise = toPaise(walletAccounts.find((a) => a.account_type === 'PROMOTIONAL')?.balance ?? 0);
        const refundAccountPaise = toPaise(walletAccounts.find((a) => a.account_type === 'REFUND')?.balance ?? 0);
        const details = user.customer_details_customer_details_user_idTousers;
        const activeSessions = user.user_sessions.filter((s) => !s.revoked_at && s.expires_at > new Date());
        const walletBalance = user.wallets?.balance ?? user.wallet_balance ?? 0;
        return {
            userId: String(user.user_id),
            fullName: user.full_name ?? null,
            firstName: details?.first_name ?? null,
            lastName: details?.last_name ?? null,
            email: user.email ?? null,
            mobileNo: user.mobile_no,
            countryCode: user.country_code ?? null,
            authProvider: user.auth_provider ?? 'LOCAL',
            isMobileVerified: Boolean(user.is_mobile_verified),
            isEmailVerified: Boolean(user.is_email_verified),
            gender: details?.gender ?? user.gender ?? null,
            dateOfBirth: details?.date_of_birth
                ? details.date_of_birth.toISOString().slice(0, 10)
                : user.date_of_birth
                    ? user.date_of_birth.toISOString().slice(0, 10)
                    : null,
            timeOfBirth: details?.time_of_birth ? details.time_of_birth.toISOString() : null,
            placeOfBirth: details?.place_of_birth ?? null,
            maritalStatus: details?.marital_status ?? null,
            occupation: details?.occupation ?? null,
            profileImage: details?.profile_image ?? user.profile_image ?? null,
            preferredLanguage: details?.preferred_language ?? null,
            referralCode: details?.referral_code ?? null,
            referredBy: details?.users_customer_details_referred_byTousers
                ? {
                    userId: String(details.users_customer_details_referred_byTousers.user_id),
                    fullName: details.users_customer_details_referred_byTousers.full_name,
                    mobileNo: details.users_customer_details_referred_byTousers.mobile_no,
                }
                : null,
            status: user.status ?? 'ACTIVE',
            isActive: Boolean(user.is_active),
            createdOn: user.created_on ? user.created_on.toISOString() : null,
            updatedOn: user.updated_on ? user.updated_on.toISOString() : null,
            walletBalanceInr: paiseToInr(toPaise(walletBalance)),
            heldBalanceInr: paiseToInr(toPaise(user.wallets?.held_balance ?? 0)),
            walletStatus: user.wallets?.status ?? 'ACTIVE',
            walletAccounts: {
                realInr: paiseToInr(realAccountPaise),
                promotionalInr: paiseToInr(promoAccountPaise),
                refundInr: paiseToInr(refundAccountPaise),
            },
            totalRechargeInr: paiseToInr(realRechargePaise || toPaise(details?.total_recharge ?? 0)),
            totalSpentInr: paiseToInr(realSpentPaise || toPaise(details?.total_spent ?? 0)),
            activeHoldsCount,
            kundliProfilesCount: user.kundli_profiles.length,
            activeSessionsCount: activeSessions.length,
            counts: {
                consultations: consultationsCount,
                poojaBookings: poojaBookingsCount,
                reviews: reviewsCount,
                supportTickets: supportTicketsCount,
                refunds: refundsCount,
                referrals: referralsCount,
                followedAstrologers: user.customer_astrologer_follows.length,
                favoriteAstrologers: user.favorite_astrologers.length,
            },
            preferences: user.customer_preferences
                ? {
                    language: user.customer_preferences.language,
                    preferredAstrologerLanguage: user.customer_preferences.preferred_astrologer_language,
                    dailyHoroscopeEnabled: Boolean(user.customer_preferences.daily_horoscope_enabled),
                    panchangEnabled: Boolean(user.customer_preferences.panchang_enabled),
                    festivalAlertsEnabled: Boolean(user.customer_preferences.festival_alerts_enabled),
                    preferredZodiacSign: user.customer_preferences.preferred_zodiac_sign,
                    pushEnabled: Boolean(user.customer_preferences.push_enabled),
                    whatsappEnabled: Boolean(user.customer_preferences.whatsapp_enabled),
                    smsEnabled: Boolean(user.customer_preferences.sms_enabled),
                    emailEnabled: Boolean(user.customer_preferences.email_enabled),
                    marketingNotificationsEnabled: Boolean(user.customer_preferences.marketing_notifications_enabled),
                }
                : null,
            kundliProfiles: user.kundli_profiles.map((k) => ({
                kundliProfileId: String(k.kundli_profile_id),
                personName: k.person_name,
                relationship: k.relationship ?? 'SELF',
                gender: k.gender ?? null,
                dateOfBirth: k.date_of_birth ? k.date_of_birth.toISOString().slice(0, 10) : null,
                timeOfBirth: k.time_of_birth ? k.time_of_birth.toISOString() : null,
                placeOfBirth: k.place_of_birth ?? null,
                latitude: k.latitude !== null ? String(k.latitude) : null,
                longitude: k.longitude !== null ? String(k.longitude) : null,
                birthTimeAccuracy: k.birth_time_accuracy ?? 'EXACT',
                timezone: k.timezone ?? 'Asia/Kolkata',
                isDefault: Boolean(k.is_default),
                isActive: Boolean(k.is_active),
            })),
            astrologerRelationships: {
                following: user.customer_astrologer_follows.map((f) => ({
                    astrologerId: String(f.astrologers.astrologer_id),
                    displayName: f.astrologers.display_name,
                    isOnline: Boolean(f.astrologers.is_online),
                    since: f.created_at.toISOString(),
                })),
                favorites: user.favorite_astrologers.map((f) => ({
                    astrologerId: String(f.astrologers.astrologer_id),
                    displayName: f.astrologers.display_name,
                    isOnline: Boolean(f.astrologers.is_online),
                    since: f.created_on ? f.created_on.toISOString() : null,
                })),
                recent: user.customer_recent_astrologers.map((r) => ({
                    astrologerId: String(r.astrologers.astrologer_id),
                    displayName: r.astrologers.display_name,
                    interactionType: r.interaction_type ?? 'VIEW',
                    lastInteractedAt: r.last_interacted_at ? r.last_interacted_at.toISOString() : null,
                })),
            },
            sessions: user.user_sessions.map((s) => ({
                sessionId: s.id,
                deviceName: s.device_name ?? null,
                deviceType: s.device_type ?? null,
                ipAddress: s.ip_address ?? null,
                lastActiveAt: s.last_active_at.toISOString(),
                expiresAt: s.expires_at.toISOString(),
                revokedAt: s.revoked_at ? s.revoked_at.toISOString() : null,
                isActive: !s.revoked_at && s.expires_at > new Date(),
            })),
            devices: user.user_devices.map((d) => ({
                deviceId: String(d.device_id),
                deviceType: d.device_type ?? null,
                appVersion: d.app_version ?? null,
                loginTime: d.login_time ? d.login_time.toISOString() : null,
                isActive: Boolean(d.is_active),
            })),
            loginHistory: user.user_login_history.map((l) => ({
                loginHistoryId: String(l.login_history_id),
                loginMethod: l.login_method ?? null,
                ipAddress: l.ip_address ?? null,
                deviceName: l.device_name ?? null,
                loginTime: l.login_time ? l.login_time.toISOString() : null,
                logoutTime: l.logout_time ? l.logout_time.toISOString() : null,
            })),
            consents: user.user_consents.map((c) => ({
                id: c.id,
                consentType: c.consent_type,
                documentVersion: c.document_version,
                isGranted: c.is_granted,
                channel: c.channel ?? 'APP',
                ipAddress: c.ip_address ?? null,
                createdAt: c.created_at ? c.created_at.toISOString() : null,
            })),
            deletionRequests: user.account_deletion_requests.map((d) => ({
                id: d.id,
                status: d.status,
                reason: d.reason ?? null,
                scheduledPurgeAt: d.scheduled_purge_at.toISOString(),
                executedAt: d.executed_at ? d.executed_at.toISOString() : null,
                createdAt: d.created_at ? d.created_at.toISOString() : null,
            })),
        };
    }
    async getCustomerActivity(rawUserId) {
        const userId = parseUserId(rawUserId);
        const exists = await database_1.prisma.users.findFirst({
            where: { user_id: userId, ...customerWhereBase() },
            select: { user_id: true },
        });
        if (!exists) {
            throw new app_error_1.NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
        }
        const [consultations, callBillingSessions, poojaBookings, walletTransactions, paymentOrders, reviews, supportTickets, refunds, referrals, auditLogs, walletHolds, walletCreditLots, walletAdjustments, walletRefundRequests,] = await Promise.all([
            database_1.prisma.chat_sessions.findMany({
                where: { customer_user_id: userId },
                orderBy: { requested_at: 'desc' },
                take: 30,
                include: {
                    astrologers: { select: { astrologer_id: true, display_name: true } },
                },
            }),
            database_1.prisma.consultation_billing_sessions
                ? database_1.prisma.consultation_billing_sessions.findMany({
                    where: {
                        customer_user_id: userId,
                        consultation_type: { not: 'CHAT' },
                    },
                    orderBy: { created_at: 'desc' },
                    take: 30,
                    include: {
                        astrologers: { select: { astrologer_id: true, display_name: true } },
                    },
                })
                : Promise.resolve([]),
            database_1.prisma.pooja_bookings.findMany({
                where: { user_id: userId },
                orderBy: { created_at: 'desc' },
                take: 30,
                include: {
                    poojas: { select: { pooja_id: true, title: true } },
                    priests: { select: { priest_id: true, name: true } },
                },
            }),
            database_1.prisma.wallet_transactions.findMany({
                where: { wallets: { user_id: userId } },
                orderBy: { created_on: 'desc' },
                take: 40,
            }),
            database_1.prisma.payment_orders.findMany({
                where: { user_id: userId },
                orderBy: { created_at: 'desc' },
                take: 30,
            }),
            database_1.prisma.common_reviews.findMany({
                where: { customer_id: userId },
                orderBy: { created_at: 'desc' },
                take: 30,
                include: {
                    astrologers: { select: { astrologer_id: true, display_name: true } },
                    poojas: { select: { pooja_id: true, title: true } },
                },
            }),
            database_1.prisma.support_tickets.findMany({
                where: { user_id: userId },
                orderBy: { created_at: 'desc' },
                take: 30,
                include: {
                    _count: { select: { support_ticket_messages: true } },
                },
            }),
            database_1.prisma.booking_refund_requests.findMany({
                where: { customer_id: userId },
                orderBy: { created_at: 'desc' },
                take: 30,
            }),
            database_1.prisma.referrals.findMany({
                where: { referrer_user_id: userId },
                orderBy: { created_on: 'desc' },
                take: 30,
                include: {
                    users_referrals_referred_user_idTousers: {
                        select: { user_id: true, full_name: true, mobile_no: true },
                    },
                },
            }),
            database_1.prisma.admin_audit_logs.findMany({
                where: { entity_type: 'CUSTOMER', entity_id: String(userId) },
                orderBy: { created_at: 'desc' },
                take: 30,
            }),
            database_1.prisma.wallet_holds.findMany({
                where: { wallets: { user_id: userId } },
                orderBy: { created_at: 'desc' },
                take: 20,
            }),
            database_1.prisma.wallet_credit_lots.findMany({
                where: { wallets: { user_id: userId } },
                orderBy: { created_at: 'desc' },
                take: 20,
            }),
            database_1.prisma.wallet_adjustments.findMany({
                where: { wallets: { user_id: userId } },
                orderBy: { created_at: 'desc' },
                take: 20,
                include: {
                    admin_user: { select: { user_id: true, full_name: true, email: true } },
                },
            }),
            database_1.prisma.wallet_refund_requests.findMany({
                where: { user_id: userId },
                orderBy: { created_at: 'desc' },
                take: 20,
            }),
        ]);
        const chatRows = consultations.map((c) => ({
            sessionId: c.chat_session_id,
            consultationType: 'CHAT',
            astrologerId: String(c.astrologer_id),
            astrologerName: c.astrologers?.display_name ?? `Astrologer #${String(c.astrologer_id)}`,
            status: c.status,
            billingStatus: c.billing_status,
            ratePerMinuteInr: paiseToInr(toPaise(c.rate_per_minute)),
            billableMinutes: c.billable_minutes,
            grossAmountInr: paiseToInr(toPaise(c.gross_amount)),
            endReason: c.end_reason ?? null,
            requestedAt: c.requested_at.toISOString(),
            endedAt: c.ended_at ? c.ended_at.toISOString() : null,
        }));
        const callRows = callBillingSessions.map((b) => {
            const rawType = (b.consultation_type ?? 'AUDIO').toUpperCase();
            const consultationType = rawType.includes('VIDEO') ? 'VIDEO' : 'AUDIO';
            const createdIso = b.created_at ? b.created_at.toISOString() : new Date(0).toISOString();
            return {
                sessionId: b.session_id,
                consultationType,
                astrologerId: String(b.astrologer_id),
                astrologerName: b.astrologers?.display_name ?? `Astrologer #${String(b.astrologer_id)}`,
                status: b.status ?? 'COMPLETED',
                billingStatus: b.status ?? 'SETTLED',
                ratePerMinuteInr: paiseToInr(toPaise(b.rate_per_minute)),
                billableMinutes: b.billable_minutes ?? 0,
                grossAmountInr: paiseToInr(toPaise(b.total_charge ?? 0)),
                endReason: null,
                requestedAt: b.billing_started_at ? b.billing_started_at.toISOString() : createdIso,
                endedAt: b.ended_at ? b.ended_at.toISOString() : null,
            };
        });
        const allConsultations = [...chatRows, ...callRows].sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime());
        return {
            consultations: allConsultations,
            poojaBookings: poojaBookings.map((b) => {
                const priceSnap = (b.price_snapshot ?? {});
                const totalInr = priceSnap.total_amount ?? priceSnap.totalPrice ?? priceSnap.amount ?? 0;
                return {
                    bookingId: b.booking_id,
                    bookingNumber: b.booking_number,
                    poojaId: b.pooja_id,
                    poojaTitle: b.poojas?.title ?? 'Pooja',
                    priestName: b.priests?.name ?? null,
                    deliveryMode: b.delivery_mode,
                    status: b.status,
                    totalAmountInr: paiseToInr(toPaise(totalInr)),
                    scheduledDate: b.scheduled_date ? b.scheduled_date.toISOString().slice(0, 10) : null,
                    scheduledTime: b.scheduled_time ?? null,
                    createdAt: b.created_at ? b.created_at.toISOString() : null,
                };
            }),
            walletTransactions: walletTransactions.map((t) => ({
                transactionId: String(t.wallet_transaction_id),
                type: t.transaction_type,
                amountInr: paiseToInr(toPaise(t.amount)),
                balanceAfterInr: paiseToInr(toPaise(t.balance_after)),
                referenceType: t.reference_type ?? null,
                referenceId: t.reference_id ?? null,
                remarks: t.remarks ?? null,
                createdOn: t.created_on ? t.created_on.toISOString() : null,
            })),
            paymentOrders: paymentOrders.map((p) => ({
                paymentOrderId: p.order_id,
                gatewayOrderId: p.gateway_order_id ?? null,
                purpose: p.payment_gateway ?? 'WALLET_RECHARGE',
                baseAmountInr: paiseToInr(toPaise(p.base_amount ?? p.amount)),
                gstAmountInr: paiseToInr(toPaise(p.gst_amount)),
                totalAmountInr: paiseToInr(toPaise(p.total_payable ?? p.amount)),
                status: p.status ?? 'CREATED',
                createdAt: p.created_at ? p.created_at.toISOString() : null,
            })),
            reviews: reviews.map((r) => ({
                reviewId: r.review_id,
                reviewType: r.review_type,
                targetName: r.astrologers?.display_name ?? r.poojas?.title ?? r.service_id ?? '—',
                rating: r.rating,
                reviewText: r.review_text ?? null,
                reviewStatus: r.review_status,
                createdAt: r.created_at.toISOString(),
            })),
            supportTickets: supportTickets.map((s) => ({
                id: s.id,
                ticketNumber: s.ticket_number,
                category: s.category,
                subject: s.subject,
                status: s.status,
                priority: s.priority,
                messagesCount: s._count.support_ticket_messages,
                createdAt: s.created_at ? s.created_at.toISOString() : null,
            })),
            refunds: refunds.map((r) => ({
                id: r.id,
                bookingId: r.booking_id,
                bookingType: r.booking_type,
                refundMethod: r.refund_method,
                requestedAmountInr: paiseToInr(toPaise(r.requested_amount)),
                eligibleRefundAmountInr: paiseToInr(toPaise(r.eligible_refund_amount)),
                status: r.status,
                refundReason: r.refund_reason ?? null,
                createdAt: r.created_at.toISOString(),
            })),
            referrals: referrals.map((r) => ({
                referralId: String(r.referral_id),
                referredUserId: String(r.referred_user_id),
                referredUserName: r.users_referrals_referred_user_idTousers?.full_name ?? null,
                referredUserMobile: r.users_referrals_referred_user_idTousers?.mobile_no ?? '',
                referralBonusInr: paiseToInr(toPaise(r.referral_bonus ?? 0)),
                createdOn: r.created_on ? r.created_on.toISOString() : null,
            })),
            auditTrail: auditLogs.map((a) => ({
                auditId: a.audit_id,
                actorIdentifier: a.actor_identifier ?? null,
                action: a.action,
                reason: a.reason ?? null,
                beforeJson: a.before_json,
                afterJson: a.after_json,
                createdAt: a.created_at.toISOString(),
            })),
            walletHolds: walletHolds.map((h) => ({
                holdId: h.hold_id,
                holdReference: h.hold_reference,
                consultationId: h.consultation_id ?? null,
                amountInr: paiseToInr(toPaise(h.amount)),
                capturedAmountInr: paiseToInr(toPaise(h.captured_amount)),
                releasedAmountInr: paiseToInr(toPaise(h.released_amount)),
                status: h.status,
                reason: h.reason ?? null,
                expiresAt: h.expires_at ? h.expires_at.toISOString() : null,
                createdAt: h.created_at.toISOString(),
            })),
            walletCreditLots: walletCreditLots.map((l) => ({
                lotId: l.lot_id,
                accountType: l.account_type,
                lotReference: l.lot_reference,
                initialAmountInr: paiseToInr(toPaise(l.initial_amount)),
                remainingAmountInr: paiseToInr(toPaise(l.remaining_amount)),
                status: l.status,
                expiresAt: l.expires_at ? l.expires_at.toISOString() : null,
                createdAt: l.created_at.toISOString(),
            })),
            walletAdjustments: walletAdjustments.map((adj) => ({
                adjustmentId: adj.adjustment_id,
                accountType: adj.account_type,
                adjustmentType: adj.adjustment_type,
                amountInr: paiseToInr(toPaise(adj.amount)),
                reason: adj.reason,
                adminName: adj.admin_user?.full_name ?? adj.admin_user?.email ?? `Admin #${String(adj.admin_user_id)}`,
                createdAt: adj.created_at.toISOString(),
            })),
            walletRefundRequests: walletRefundRequests.map((wr) => ({
                refundRequestId: wr.refund_request_id,
                amountInr: paiseToInr(toPaise(wr.amount)),
                reason: wr.reason,
                status: wr.status,
                adminRemarks: wr.admin_remarks ?? null,
                createdAt: wr.created_at.toISOString(),
            })),
        };
    }
    async updateCustomerStatus(rawUserId, body, actor) {
        const userId = parseUserId(rawUserId);
        const existing = await database_1.prisma.users.findFirst({
            where: { user_id: userId, ...customerWhereBase() },
            select: { user_id: true, status: true, is_active: true },
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
        }
        const nextIsActive = body.status === 'ACTIVE';
        const now = new Date();
        const updated = await database_1.prisma.$transaction(async (tx) => {
            const u = await tx.users.update({
                where: { user_id: userId },
                data: {
                    status: body.status,
                    is_active: nextIsActive,
                    updated_on: now,
                },
                select: { user_id: true, status: true, is_active: true, updated_on: true },
            });
            if (!nextIsActive) {
                await tx.user_sessions.updateMany({
                    where: { user_id: userId, session_type: 'CUSTOMER', revoked_at: null },
                    data: { revoked_at: now },
                });
            }
            return u;
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.status_changed',
            entityType: 'CUSTOMER',
            entityId: String(userId),
            before: { status: existing.status, isActive: existing.is_active },
            after: { status: updated.status, isActive: updated.is_active },
            reason: body.reason,
        });
        return {
            userId: String(updated.user_id),
            status: updated.status,
            isActive: Boolean(updated.is_active),
        };
    }
    async updateCustomerProfile(rawUserId, body, actor) {
        const userId = parseUserId(rawUserId);
        const existing = await database_1.prisma.users.findFirst({
            where: { user_id: userId, ...customerWhereBase() },
            include: { customer_details_customer_details_user_idTousers: true },
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
        }
        const now = new Date();
        const prevDetails = existing.customer_details_customer_details_user_idTousers;
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: userId },
                data: {
                    ...(body.fullName !== undefined ? { full_name: body.fullName } : {}),
                    ...(body.email !== undefined ? { email: body.email } : {}),
                    ...(body.gender !== undefined ? { gender: body.gender } : {}),
                    updated_on: now,
                },
            });
            if (prevDetails) {
                await tx.customer_details.update({
                    where: { user_id: userId },
                    data: {
                        ...(body.gender !== undefined ? { gender: body.gender } : {}),
                        ...(body.preferredLanguage !== undefined
                            ? { preferred_language: body.preferredLanguage }
                            : {}),
                        ...(body.maritalStatus !== undefined ? { marital_status: body.maritalStatus } : {}),
                        ...(body.occupation !== undefined ? { occupation: body.occupation } : {}),
                        updated_on: now,
                    },
                });
            }
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.profile_updated',
            entityType: 'CUSTOMER',
            entityId: String(userId),
            before: {
                fullName: existing.full_name,
                email: existing.email,
                gender: existing.gender,
                preferredLanguage: prevDetails?.preferred_language ?? null,
                maritalStatus: prevDetails?.marital_status ?? null,
                occupation: prevDetails?.occupation ?? null,
            },
            after: {
                fullName: body.fullName ?? existing.full_name,
                email: body.email !== undefined ? body.email : existing.email,
                gender: body.gender !== undefined ? body.gender : existing.gender,
                preferredLanguage: body.preferredLanguage !== undefined
                    ? body.preferredLanguage
                    : (prevDetails?.preferred_language ?? null),
                maritalStatus: body.maritalStatus !== undefined
                    ? body.maritalStatus
                    : (prevDetails?.marital_status ?? null),
                occupation: body.occupation !== undefined ? body.occupation : (prevDetails?.occupation ?? null),
            },
            reason: body.reason,
        });
        return { userId: String(userId), updated: true };
    }
    async revokeAllCustomerSessions(rawUserId, reason, actor) {
        const userId = parseUserId(rawUserId);
        const existing = await database_1.prisma.users.findFirst({
            where: { user_id: userId, ...customerWhereBase() },
            select: { user_id: true },
        });
        if (!existing) {
            throw new app_error_1.NotFoundError('Customer not found', 'CUSTOMER_NOT_FOUND');
        }
        const now = new Date();
        const result = await database_1.prisma.user_sessions.updateMany({
            where: { user_id: userId, session_type: 'CUSTOMER', revoked_at: null },
            data: { revoked_at: now },
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.sessions_revoked',
            entityType: 'CUSTOMER',
            entityId: String(userId),
            after: { revokedCount: result.count },
            reason,
        });
        return { userId: String(userId), revokedCount: result.count };
    }
    async revokeSingleCustomerSession(rawUserId, sessionId, reason, actor) {
        const userId = parseUserId(rawUserId);
        const session = await database_1.prisma.user_sessions.findFirst({
            where: { id: sessionId, user_id: userId, session_type: 'CUSTOMER' },
            select: { id: true, revoked_at: true, device_name: true },
        });
        if (!session) {
            throw new app_error_1.NotFoundError('Customer session not found', 'SESSION_NOT_FOUND');
        }
        const now = new Date();
        if (!session.revoked_at) {
            await database_1.prisma.user_sessions.update({
                where: { id: sessionId },
                data: { revoked_at: now },
            });
        }
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.session_revoked',
            entityType: 'CUSTOMER',
            entityId: String(userId),
            after: { sessionId, deviceName: session.device_name },
            reason,
        });
        return { userId: String(userId), sessionId, revoked: true };
    }
    async getCustomerConsultationDetail(rawUserId, sessionId) {
        const userId = parseUserId(rawUserId);
        const session = await database_1.prisma.chat_sessions.findFirst({
            where: { chat_session_id: sessionId, customer_user_id: userId },
            include: {
                astrologers: { select: { astrologer_id: true, display_name: true } },
                chat_messages: {
                    orderBy: { sent_at: 'asc' },
                    take: 200,
                    include: {
                        sender: { select: { user_id: true, full_name: true } },
                    },
                },
                chat_billing_entries: {
                    orderBy: { minute_number: 'asc' },
                },
                chat_session_events: {
                    orderBy: { created_at: 'asc' },
                },
            },
        });
        if (!session) {
            const callSession = database_1.prisma.consultation_billing_sessions
                ? await database_1.prisma.consultation_billing_sessions.findFirst({
                    where: { session_id: sessionId, customer_user_id: userId },
                    include: {
                        astrologers: { select: { astrologer_id: true, display_name: true } },
                        consultation_billing_entries: { orderBy: { interval_index: 'asc' } },
                    },
                })
                : null;
            if (!callSession) {
                throw new app_error_1.NotFoundError('Consultation session not found', 'CONSULTATION_NOT_FOUND');
            }
            const rawType = (callSession.consultation_type ?? 'AUDIO').toUpperCase();
            return {
                sessionId: callSession.session_id,
                consultationType: rawType.includes('VIDEO') ? 'VIDEO' : 'AUDIO',
                astrologerId: String(callSession.astrologer_id),
                astrologerName: callSession.astrologers?.display_name ??
                    `Astrologer #${String(callSession.astrologer_id)}`,
                status: callSession.status ?? 'COMPLETED',
                billingStatus: callSession.status ?? 'SETTLED',
                ratePerMinuteInr: paiseToInr(toPaise(callSession.rate_per_minute)),
                billableMinutes: callSession.billable_minutes ?? 0,
                grossAmountInr: paiseToInr(toPaise(callSession.total_charge ?? 0)),
                platformCommissionInr: paiseToInr(toPaise(callSession.platform_commission ?? 0)),
                astrologerEarningInr: paiseToInr(toPaise(callSession.astrologer_earning ?? 0)),
                endReason: null,
                requestedAt: callSession.billing_started_at
                    ? callSession.billing_started_at.toISOString()
                    : (callSession.created_at?.toISOString() ?? new Date(0).toISOString()),
                acceptedAt: callSession.billing_started_at
                    ? callSession.billing_started_at.toISOString()
                    : null,
                endedAt: callSession.ended_at ? callSession.ended_at.toISOString() : null,
                billingEntries: callSession.consultation_billing_entries.map((b) => ({
                    billingEntryId: b.entry_id,
                    minuteNumber: b.interval_index,
                    amountInr: paiseToInr(toPaise(b.amount)),
                    status: b.status ?? 'CHARGED',
                    billedAt: b.billed_at ? b.billed_at.toISOString() : null,
                })),
                events: [],
                messages: [],
            };
        }
        return {
            sessionId: session.chat_session_id,
            consultationType: 'CHAT',
            astrologerId: String(session.astrologer_id),
            astrologerName: session.astrologers?.display_name ?? `Astrologer #${String(session.astrologer_id)}`,
            status: session.status,
            billingStatus: session.billing_status,
            ratePerMinuteInr: paiseToInr(toPaise(session.rate_per_minute)),
            billableMinutes: session.billable_minutes,
            grossAmountInr: paiseToInr(toPaise(session.gross_amount)),
            platformCommissionInr: paiseToInr(toPaise(session.platform_commission)),
            astrologerEarningInr: paiseToInr(toPaise(session.astrologer_earning)),
            endReason: session.end_reason ?? null,
            requestedAt: session.requested_at.toISOString(),
            acceptedAt: session.accepted_at ? session.accepted_at.toISOString() : null,
            endedAt: session.ended_at ? session.ended_at.toISOString() : null,
            billingEntries: session.chat_billing_entries.map((b) => ({
                billingEntryId: b.billing_entry_id,
                minuteNumber: b.minute_number,
                amountInr: paiseToInr(toPaise(b.amount)),
                status: b.status,
                billedAt: b.billed_at ? b.billed_at.toISOString() : null,
            })),
            events: session.chat_session_events.map((e) => ({
                eventId: e.event_id,
                eventType: e.event_type,
                createdAt: e.created_at ? e.created_at.toISOString() : null,
            })),
            messages: session.chat_messages.map((m) => ({
                messageId: m.chat_message_id,
                senderUserId: String(m.sender_user_id),
                senderName: m.sender_user_id === userId
                    ? 'Customer'
                    : (m.sender?.full_name ?? session.astrologers?.display_name ?? 'Astrologer'),
                isCustomer: m.sender_user_id === userId,
                messageType: m.message_type,
                messageText: m.message_text ?? null,
                sentAt: m.sent_at.toISOString(),
            })),
        };
    }
    async getCustomerTicketDetail(rawUserId, ticketId) {
        const userId = parseUserId(rawUserId);
        const ticket = await database_1.prisma.support_tickets.findFirst({
            where: { id: ticketId, user_id: userId },
            include: {
                support_ticket_messages: {
                    orderBy: { created_at: 'asc' },
                },
            },
        });
        if (!ticket) {
            throw new app_error_1.NotFoundError('Support ticket not found', 'TICKET_NOT_FOUND');
        }
        return {
            id: ticket.id,
            ticketNumber: ticket.ticket_number,
            category: ticket.category,
            subject: ticket.subject,
            description: ticket.description,
            status: ticket.status,
            priority: ticket.priority,
            createdAt: ticket.created_at ? ticket.created_at.toISOString() : null,
            messages: ticket.support_ticket_messages.map((m) => ({
                id: m.id,
                senderType: m.sender_type,
                message: m.message,
                isInternal: Boolean(m.is_internal),
                createdAt: m.created_at ? m.created_at.toISOString() : null,
            })),
        };
    }
    async listDeletionRequests(query) {
        const { page, limit, search, status } = query;
        const searchWhere = search
            ? {
                users: {
                    OR: [
                        { full_name: { contains: search, mode: 'insensitive' } },
                        { mobile_no: { contains: search, mode: 'insensitive' } },
                        { email: { contains: search, mode: 'insensitive' } },
                    ],
                },
            }
            : {};
        const where = {
            ...searchWhere,
            ...(status ? { status } : {}),
        };
        const [total, rows, grouped] = await Promise.all([
            database_1.prisma.account_deletion_requests.count({ where }),
            database_1.prisma.account_deletion_requests.findMany({
                where,
                skip: (page - 1) * limit,
                take: limit,
                orderBy: [{ status: 'asc' }, { scheduled_purge_at: 'asc' }],
                include: {
                    users: {
                        select: {
                            user_id: true,
                            full_name: true,
                            mobile_no: true,
                            email: true,
                            wallet_balance: true,
                            wallets: { select: { wallet_id: true, balance: true, held_balance: true } },
                        },
                    },
                },
            }),
            database_1.prisma.account_deletion_requests.groupBy({
                by: ['status'],
                where: searchWhere,
                _count: { _all: true },
            }),
        ]);
        const userIds = rows.map((r) => r.user_id);
        const walletIds = rows
            .map((r) => r.users?.wallets?.wallet_id)
            .filter((id) => Boolean(id));
        const [activeHolds, pendingRefunds] = await Promise.all([
            walletIds.length > 0
                ? database_1.prisma.wallet_holds.groupBy({
                    by: ['wallet_id'],
                    where: { wallet_id: { in: walletIds }, status: { in: ['HELD', 'ACTIVE'] } },
                    _count: { _all: true },
                })
                : Promise.resolve([]),
            userIds.length > 0
                ? database_1.prisma.booking_refund_requests.groupBy({
                    by: ['customer_id'],
                    where: {
                        customer_id: { in: userIds },
                        status: { in: ['PENDING', 'PROCESSING'] },
                    },
                    _count: { id: true },
                })
                : Promise.resolve([]),
        ]);
        const holdsByWallet = new Map(activeHolds.map((h) => [String(h.wallet_id), h._count._all]));
        const refundsByUser = new Map(pendingRefunds.map((r) => [String(r.customer_id), r._count.id]));
        const statusCounts = {
            ALL: 0,
            PENDING: 0,
            EXECUTED: 0,
            REJECTED: 0,
        };
        for (const g of grouped) {
            statusCounts[g.status] = (statusCounts[g.status] ?? 0) + g._count._all;
            statusCounts.ALL += g._count._all;
        }
        const items = rows.map((r) => {
            const walletId = r.users?.wallets?.wallet_id ? String(r.users.wallets.wallet_id) : null;
            const openHoldsCount = walletId ? (holdsByWallet.get(walletId) ?? 0) : 0;
            const pendingRefundsCount = refundsByUser.get(String(r.user_id)) ?? 0;
            const walletBalance = r.users?.wallets?.balance ?? r.users?.wallet_balance ?? 0;
            return {
                id: r.id,
                userId: String(r.user_id),
                fullName: r.users?.full_name ?? null,
                mobileNo: r.users?.mobile_no ?? '',
                email: r.users?.email ?? null,
                reason: r.reason ?? null,
                status: r.status,
                walletBalanceInr: paiseToInr(toPaise(walletBalance)),
                openHoldsCount,
                pendingRefundsCount,
                canExecute: r.status === 'PENDING' && openHoldsCount === 0 && pendingRefundsCount === 0,
                scheduledPurgeAt: r.scheduled_purge_at.toISOString(),
                executedAt: r.executed_at ? r.executed_at.toISOString() : null,
                requestedAt: r.created_at ? r.created_at.toISOString() : new Date(0).toISOString(),
            };
        });
        return {
            items,
            statusCounts,
            total,
            page,
            limit,
            totalPages: Math.max(1, Math.ceil(total / limit)),
        };
    }
    async executeDeletion(id, actor) {
        const reqRow = await database_1.prisma.account_deletion_requests.findUnique({
            where: { id },
            include: {
                users: {
                    select: {
                        user_id: true,
                        full_name: true,
                        mobile_no: true,
                        email: true,
                        status: true,
                        wallets: { select: { wallet_id: true } },
                    },
                },
            },
        });
        if (!reqRow) {
            throw new app_error_1.NotFoundError('Deletion request not found', 'DELETION_REQUEST_NOT_FOUND');
        }
        if (reqRow.status !== 'PENDING') {
            throw new app_error_1.ConflictError(`Deletion request is already ${reqRow.status}`, 'DELETION_ALREADY_PROCESSED');
        }
        const [openHoldsCount, pendingRefundsCount] = await Promise.all([
            reqRow.users?.wallets?.wallet_id
                ? database_1.prisma.wallet_holds.count({
                    where: {
                        wallet_id: reqRow.users.wallets.wallet_id,
                        status: { in: ['HELD', 'ACTIVE'] },
                    },
                })
                : Promise.resolve(0),
            database_1.prisma.booking_refund_requests.count({
                where: {
                    customer_id: reqRow.user_id,
                    status: { in: ['PENDING', 'PROCESSING'] },
                },
            }),
        ]);
        if (openHoldsCount > 0 || pendingRefundsCount > 0) {
            throw new app_error_1.ConflictError(`Cannot purge customer while ${openHoldsCount} wallet holds or ${pendingRefundsCount} pending refunds remain open`, 'DELETION_BLOCKED_OPEN_OBLIGATIONS');
        }
        const now = new Date();
        const anonymizedMobile = `DEL_${String(reqRow.user_id)}_${Math.floor(now.getTime() / 1000)}`.slice(0, 15);
        await database_1.prisma.$transaction(async (tx) => {
            await tx.users.update({
                where: { user_id: reqRow.user_id },
                data: {
                    full_name: 'Deleted Customer',
                    email: null,
                    mobile_no: anonymizedMobile,
                    profile_image: null,
                    is_active: false,
                    status: 'DELETED',
                    updated_on: now,
                },
            });
            await tx.customer_details.updateMany({
                where: { user_id: reqRow.user_id },
                data: {
                    first_name: 'Deleted',
                    last_name: 'Customer',
                    place_of_birth: null,
                    occupation: null,
                    profile_image: null,
                    updated_on: now,
                },
            });
            await tx.user_sessions.updateMany({
                where: { user_id: reqRow.user_id, revoked_at: null },
                data: { revoked_at: now },
            });
            await tx.account_deletion_requests.update({
                where: { id },
                data: {
                    status: 'EXECUTED',
                    executed_at: now,
                    updated_at: now,
                },
            });
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.deletion_executed',
            entityType: 'CUSTOMER',
            entityId: String(reqRow.user_id),
            before: {
                deletionRequestId: id,
                status: reqRow.status,
            },
            after: {
                deletionRequestId: id,
                status: 'EXECUTED',
                executedAt: now.toISOString(),
            },
        });
        return { id, userId: String(reqRow.user_id), status: 'EXECUTED' };
    }
    async rejectDeletion(id, reason, actor) {
        const reqRow = await database_1.prisma.account_deletion_requests.findUnique({ where: { id } });
        if (!reqRow) {
            throw new app_error_1.NotFoundError('Deletion request not found', 'DELETION_REQUEST_NOT_FOUND');
        }
        if (reqRow.status !== 'PENDING') {
            throw new app_error_1.ConflictError(`Deletion request is already ${reqRow.status}`, 'DELETION_ALREADY_PROCESSED');
        }
        const now = new Date();
        await database_1.prisma.account_deletion_requests.update({
            where: { id },
            data: {
                status: 'REJECTED',
                reason,
                updated_at: now,
            },
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'customers',
            action: 'customers.deletion_rejected',
            entityType: 'CUSTOMER',
            entityId: String(reqRow.user_id),
            before: { deletionRequestId: id, status: reqRow.status },
            after: { deletionRequestId: id, status: 'REJECTED' },
            reason,
        });
        return { id, userId: String(reqRow.user_id), status: 'REJECTED' };
    }
}
exports.AdminCustomersService = AdminCustomersService;
exports.adminCustomersService = new AdminCustomersService();
