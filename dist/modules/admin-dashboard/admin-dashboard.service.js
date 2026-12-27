"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminDashboardService = exports.AdminDashboardService = void 0;
const database_1 = require("../../config/database");
function toPaise(val) {
    const n = Number(val ?? 0);
    return Number.isFinite(n) ? Math.round(n * 100) : 0;
}
function paiseToInr(paise) {
    return (paise / 100).toFixed(2);
}
function parseRangeDays(range) {
    if (range === '7d')
        return 7;
    if (range === '90d')
        return 90;
    return 30;
}
function startOfDayUtc(date) {
    return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()));
}
function formatDayKey(date) {
    return date.toISOString().slice(0, 10);
}
class AdminDashboardService {
    async getPujaCommissionPct() {
        const row = await database_1.prisma.platform_settings.findUnique({
            where: { key: 'finance_defaults' },
            select: { value_json: true },
        });
        const val = (row?.value_json ?? {});
        const pct = Number(val.default_commission_pct ?? val.puja_commission_pct ?? 20);
        return Number.isFinite(pct) && pct >= 0 && pct <= 100 ? pct : 20;
    }
    async getOverview(range = '30d') {
        const days = parseRangeDays(range);
        const now = new Date();
        const since = new Date(now.getTime() - days * 24 * 60 * 60 * 1000);
        const [pujaCommPct, paidOrders, completedChats, activeChatsCount, confirmedPoojas, activeCustomersTotal, newCustomersInRange, liveAstrologersTotal, onlinePresenceCount, busyPresenceCount, walletLiabilityAgg,] = await Promise.all([
            this.getPujaCommissionPct(),
            database_1.prisma.payment_orders.findMany({
                where: { status: 'SUCCESS', created_at: { gte: since } },
                select: { amount: true, base_amount: true, gst_amount: true, total_payable: true },
            }),
            database_1.prisma.chat_sessions.findMany({
                where: {
                    status: { in: ['COMPLETED', 'ENDED'] },
                    requested_at: { gte: since },
                },
                select: { gross_amount: true, platform_commission: true, astrologer_earning: true },
            }),
            database_1.prisma.chat_sessions.count({
                where: { status: { in: ['ACCEPTED', 'ACTIVE'] } },
            }),
            database_1.prisma.pooja_bookings.findMany({
                where: {
                    status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                    created_at: { gte: since },
                },
                select: { price_snapshot: true },
            }),
            database_1.prisma.users.count({
                where: {
                    status: 'ACTIVE',
                    admin_details: { is: null },
                    astrologers_astrologers_user_idTousers: { is: null },
                },
            }),
            database_1.prisma.users.count({
                where: {
                    created_on: { gte: since },
                    admin_details: { is: null },
                    astrologers_astrologers_user_idTousers: { is: null },
                },
            }),
            database_1.prisma.astrologers.count({ where: { onboarding_status: 'LIVE' } }),
            database_1.prisma.astrologer_presence.count({ where: { status: 'ONLINE' } }),
            database_1.prisma.astrologer_presence.count({ where: { status: 'BUSY' } }),
            database_1.prisma.wallets.aggregate({
                _sum: { balance: true, held_balance: true },
            }),
        ]);
        let cashInflowPaise = 0;
        let gstLiabilityPaise = 0;
        for (const o of paidOrders) {
            cashInflowPaise += toPaise(o.total_payable ?? o.amount);
            gstLiabilityPaise += toPaise(o.gst_amount);
        }
        let consultationGmvPaise = 0;
        let consultationCommPaise = 0;
        for (const c of completedChats) {
            consultationGmvPaise += toPaise(c.gross_amount);
            consultationCommPaise += toPaise(c.platform_commission);
        }
        let pujaGmvPaise = 0;
        for (const b of confirmedPoojas) {
            const snap = (b.price_snapshot ?? {});
            pujaGmvPaise += toPaise(snap.totalPrice ?? snap.total_amount ?? snap.amount ?? 0);
        }
        const pujaMarginPaise = Math.round((pujaGmvPaise * pujaCommPct) / 100);
        const netPlatformRevenuePaise = consultationCommPaise + pujaMarginPaise;
        return {
            range,
            cashInflowInr: paiseToInr(cashInflowPaise),
            gstLiabilityInr: paiseToInr(gstLiabilityPaise),
            netPlatformRevenueInr: paiseToInr(netPlatformRevenuePaise),
            consultationGmvInr: paiseToInr(consultationGmvPaise),
            consultationCommissionInr: paiseToInr(consultationCommPaise),
            pujaGmvInr: paiseToInr(pujaGmvPaise),
            pujaMarginInr: paiseToInr(pujaMarginPaise),
            completedConsultations: completedChats.length,
            activeConsultationsNow: activeChatsCount,
            confirmedPoojaBookings: confirmedPoojas.length,
            activeCustomers: activeCustomersTotal,
            newCustomersInRange,
            liveAstrologers: liveAstrologersTotal,
            onlineAstrologers: onlinePresenceCount,
            busyAstrologers: busyPresenceCount,
            totalWalletLiabilityInr: paiseToInr(toPaise(walletLiabilityAgg._sum.balance)),
            totalHeldBalanceInr: paiseToInr(toPaise(walletLiabilityAgg._sum.held_balance)),
        };
    }
    async getRevenueSeries(range = '30d') {
        const days = parseRangeDays(range);
        const now = new Date();
        const todayUtc = startOfDayUtc(now);
        const startDate = new Date(todayUtc.getTime() - (days - 1) * 24 * 60 * 60 * 1000);
        const [pujaCommPct, paidOrders, completedChats, confirmedPoojas] = await Promise.all([
            this.getPujaCommissionPct(),
            database_1.prisma.payment_orders.findMany({
                where: { status: 'SUCCESS', created_at: { gte: startDate } },
                select: { amount: true, total_payable: true, created_at: true },
            }),
            database_1.prisma.chat_sessions.findMany({
                where: {
                    status: { in: ['COMPLETED', 'ENDED'] },
                    requested_at: { gte: startDate },
                },
                select: { gross_amount: true, platform_commission: true, requested_at: true },
            }),
            database_1.prisma.pooja_bookings.findMany({
                where: {
                    status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                    created_at: { gte: startDate },
                },
                select: { price_snapshot: true, created_at: true },
            }),
        ]);
        const buckets = new Map();
        for (let i = 0; i < days; i++) {
            const d = new Date(startDate.getTime() + i * 24 * 60 * 60 * 1000);
            buckets.set(formatDayKey(d), { cashInflowPaise: 0, gmvPaise: 0, revenuePaise: 0 });
        }
        for (const o of paidOrders) {
            if (!o.created_at)
                continue;
            const b = buckets.get(formatDayKey(o.created_at));
            if (b)
                b.cashInflowPaise += toPaise(o.total_payable ?? o.amount);
        }
        for (const c of completedChats) {
            const b = buckets.get(formatDayKey(c.requested_at));
            if (b) {
                b.gmvPaise += toPaise(c.gross_amount);
                b.revenuePaise += toPaise(c.platform_commission);
            }
        }
        for (const p of confirmedPoojas) {
            if (!p.created_at)
                continue;
            const b = buckets.get(formatDayKey(p.created_at));
            if (b) {
                const snap = (p.price_snapshot ?? {});
                const gmv = toPaise(snap.totalPrice ?? snap.total_amount ?? snap.amount ?? 0);
                b.gmvPaise += gmv;
                b.revenuePaise += Math.round((gmv * pujaCommPct) / 100);
            }
        }
        const series = Array.from(buckets.entries()).map(([date, v]) => ({
            date,
            cashInflowInr: paiseToInr(v.cashInflowPaise),
            gmvInr: paiseToInr(v.gmvPaise),
            revenueInr: paiseToInr(v.revenuePaise),
        }));
        return { range, series };
    }
    async getPendingActions() {
        const now = new Date();
        const sla24hCutoff = new Date(now.getTime() - 24 * 60 * 60 * 1000);
        const [onboardingPending, kycPending, kycOverdue24h, pricingPending, refundsPending, withdrawalsPending, ticketsOpen, deletionsPending, poojasUnassigned,] = await Promise.all([
            database_1.prisma.astrologers.count({
                where: {
                    onboarding_status: {
                        in: [
                            'SUBMITTED',
                            'UNDER_REVIEW',
                            'ACTION_REQUIRED',
                            'PROFILE_SHORTLISTED',
                            'UNDER_EVALUATION',
                            'PENDING_GO_LIVE',
                        ],
                    },
                },
            }),
            database_1.prisma.astrologer_kyc.count({
                where: { verification_status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'] } },
            }),
            database_1.prisma.astrologer_kyc.count({
                where: {
                    verification_status: { in: ['SUBMITTED', 'UNDER_REVIEW', 'PENDING'] },
                    created_on: { lt: sla24hCutoff },
                },
            }),
            database_1.prisma.astrologer_pricing_requests.count({
                where: { status: 'PENDING' },
            }),
            database_1.prisma.booking_refund_requests.count({
                where: { status: { in: ['PENDING', 'PROCESSING'] } },
            }),
            database_1.prisma.astrologer_withdrawals.count({
                where: { status: { in: ['REQUESTED', 'PENDING', 'PROCESSING'] } },
            }),
            database_1.prisma.support_tickets.count({
                where: { status: { in: ['OPEN', 'IN_PROGRESS', 'WAITING_ON_ADMIN'] } },
            }),
            database_1.prisma.account_deletion_requests.count({
                where: { status: 'PENDING' },
            }),
            database_1.prisma.pooja_bookings.count({
                where: { status: 'CONFIRMED', priest_id: null },
            }),
        ]);
        return {
            onboardingPending,
            kycPending,
            kycOverdue24h,
            pricingPending,
            refundsPending,
            withdrawalsPending,
            ticketsOpen,
            deletionsPending,
            poojasUnassigned,
        };
    }
    async getInsights(range = '30d') {
        const days = parseRangeDays(range);
        const since = new Date(Date.now() - days * 24 * 60 * 60 * 1000);
        const [topAstroAgg, topPoojaAgg, recentAudits] = await Promise.all([
            database_1.prisma.chat_sessions.groupBy({
                by: ['astrologer_id'],
                where: {
                    status: { in: ['COMPLETED', 'ENDED'] },
                    requested_at: { gte: since },
                },
                _sum: { gross_amount: true },
                _count: { chat_session_id: true },
                orderBy: { _sum: { gross_amount: 'desc' } },
                take: 5,
            }),
            database_1.prisma.pooja_bookings.groupBy({
                by: ['pooja_id'],
                where: {
                    status: { in: ['CONFIRMED', 'PRIEST_ASSIGNED', 'IN_PROGRESS', 'COMPLETED'] },
                    created_at: { gte: since },
                },
                _count: { booking_id: true },
                orderBy: { _count: { booking_id: 'desc' } },
                take: 5,
            }),
            database_1.prisma.admin_audit_logs.findMany({
                orderBy: { created_at: 'desc' },
                take: 6,
                select: {
                    audit_id: true,
                    actor_identifier: true,
                    module: true,
                    action: true,
                    entity_type: true,
                    entity_id: true,
                    created_at: true,
                },
            }),
        ]);
        const astroIds = topAstroAgg.map((a) => a.astrologer_id);
        const poojaIds = topPoojaAgg.map((p) => p.pooja_id);
        const [astroRows, poojaRows] = await Promise.all([
            astroIds.length > 0
                ? database_1.prisma.astrologers.findMany({
                    where: { astrologer_id: { in: astroIds } },
                    select: { astrologer_id: true, display_name: true, avg_rating: true },
                })
                : Promise.resolve([]),
            poojaIds.length > 0
                ? database_1.prisma.poojas.findMany({
                    where: { pooja_id: { in: poojaIds } },
                    select: { pooja_id: true, title: true, temple_name: true },
                })
                : Promise.resolve([]),
        ]);
        const astroMap = new Map(astroRows.map((a) => [String(a.astrologer_id), a]));
        const poojaMap = new Map(poojaRows.map((p) => [p.pooja_id, p]));
        return {
            topAstrologers: topAstroAgg.map((a) => {
                const meta = astroMap.get(String(a.astrologer_id));
                return {
                    astrologerId: String(a.astrologer_id),
                    displayName: meta?.display_name ?? `Astrologer #${String(a.astrologer_id)}`,
                    avgRating: meta?.avg_rating ? Number(meta.avg_rating).toFixed(1) : '—',
                    sessionsCount: a._count.chat_session_id,
                    gmvInr: paiseToInr(toPaise(a._sum.gross_amount)),
                };
            }),
            topPoojas: topPoojaAgg.map((p) => {
                const meta = poojaMap.get(p.pooja_id);
                return {
                    poojaId: p.pooja_id,
                    title: meta?.title ?? 'Pooja',
                    templeName: meta?.temple_name ?? null,
                    bookingsCount: p._count.booking_id,
                };
            }),
            recentAudits: recentAudits.map((a) => ({
                auditId: a.audit_id,
                actorIdentifier: a.actor_identifier ?? 'System',
                module: a.module,
                action: a.action,
                entityType: a.entity_type ?? null,
                entityId: a.entity_id ?? null,
                createdAt: a.created_at.toISOString(),
            })),
        };
    }
}
exports.AdminDashboardService = AdminDashboardService;
exports.adminDashboardService = new AdminDashboardService();
