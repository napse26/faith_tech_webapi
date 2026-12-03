"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.refundConfigService = exports.RefundConfigService = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../../config/database");
const app_error_1 = require("../../../common/errors/app-error");
class RefundConfigService {
    /**
     * Formats a refund_configurations DB record into standardized API response view.
     */
    formatConfig(row) {
        return {
            id: row.id,
            bankRefund: {
                enabled: Boolean(row.bank_refund_enabled),
                minimumAmount: Number(row.bank_minimum_amount),
                maximumAmount: Number(row.bank_maximum_amount),
                maximumPolicy: row.bank_maximum_policy,
                processingMode: row.bank_processing_mode,
                processingDays: Number(row.bank_processing_days),
                currency: row.currency || 'INR'
            },
            walletRefund: {
                enabled: Boolean(row.wallet_refund_enabled),
                minimumAmount: Number(row.wallet_minimum_amount),
                maximumAmount: Number(row.wallet_maximum_amount),
                maximumPolicy: row.wallet_maximum_policy,
                processingMode: row.wallet_processing_mode,
                currency: row.currency || 'INR'
            },
            currency: row.currency || 'INR',
            updatedBy: row.updated_by ? Number(row.updated_by) : null,
            updatedAt: row.updated_at ? row.updated_at.toISOString() : new Date().toISOString()
        };
    }
    /**
     * Fetches the active dynamic refund configuration from PostgreSQL (auto-seeds if missing).
     */
    async getActiveConfiguration() {
        let config = await database_1.prisma.refund_configurations.findFirst({
            where: { is_active: true },
            orderBy: { updated_at: 'desc' }
        });
        if (!config) {
            config = await database_1.prisma.refund_configurations.create({
                data: {
                    bank_refund_enabled: true,
                    bank_minimum_amount: new client_1.Prisma.Decimal(100),
                    bank_maximum_amount: new client_1.Prisma.Decimal(10000),
                    bank_processing_mode: 'GATEWAY_ORIGINAL_SOURCE',
                    bank_processing_days: 5,
                    wallet_refund_enabled: true,
                    wallet_minimum_amount: new client_1.Prisma.Decimal(10),
                    wallet_maximum_amount: new client_1.Prisma.Decimal(20000),
                    wallet_processing_mode: 'INSTANT_WALLET_CREDIT',
                    bank_maximum_policy: 'ADMIN_REVIEW',
                    wallet_maximum_policy: 'ADMIN_REVIEW',
                    currency: 'INR',
                    is_active: true
                }
            });
        }
        return this.formatConfig(config);
    }
    /**
     * Updates the active refund configuration transactionally and records an immutable audit history entry.
     */
    async updateConfiguration(adminUserId, dto) {
        const current = await this.getActiveConfiguration();
        const nextBankMin = dto.bankRefund?.minimumAmount ?? current.bankRefund.minimumAmount;
        const nextBankMax = dto.bankRefund?.maximumAmount ?? current.bankRefund.maximumAmount;
        const nextWalletMin = dto.walletRefund?.minimumAmount ?? current.walletRefund.minimumAmount;
        const nextWalletMax = dto.walletRefund?.maximumAmount ?? current.walletRefund.maximumAmount;
        if (nextBankMin < 0 || nextWalletMin < 0) {
            throw new app_error_1.BadRequestError('Minimum refund amounts must be >= 0', 'INVALID_MIN_AMOUNT');
        }
        if (nextBankMax <= nextBankMin) {
            throw new app_error_1.BadRequestError(`Bank maximum refund amount (${nextBankMax}) must be greater than minimum (${nextBankMin})`, 'INVALID_BANK_LIMIT_RANGE');
        }
        if (nextWalletMax <= nextWalletMin) {
            throw new app_error_1.BadRequestError(`Wallet maximum refund amount (${nextWalletMax}) must be greater than minimum (${nextWalletMin})`, 'INVALID_WALLET_LIMIT_RANGE');
        }
        const now = new Date();
        const updatedRow = await database_1.prisma.$transaction(async (tx) => {
            const updated = await tx.refund_configurations.update({
                where: { id: current.id },
                data: {
                    bank_refund_enabled: dto.bankRefund?.enabled ?? current.bankRefund.enabled,
                    bank_minimum_amount: new client_1.Prisma.Decimal(nextBankMin).toDecimalPlaces(2),
                    bank_maximum_amount: new client_1.Prisma.Decimal(nextBankMax).toDecimalPlaces(2),
                    bank_maximum_policy: dto.bankRefund?.maximumPolicy ?? current.bankRefund.maximumPolicy,
                    bank_processing_mode: dto.bankRefund?.processingMode ?? current.bankRefund.processingMode,
                    bank_processing_days: dto.bankRefund?.processingDays ?? current.bankRefund.processingDays,
                    wallet_refund_enabled: dto.walletRefund?.enabled ?? current.walletRefund.enabled,
                    wallet_minimum_amount: new client_1.Prisma.Decimal(nextWalletMin).toDecimalPlaces(2),
                    wallet_maximum_amount: new client_1.Prisma.Decimal(nextWalletMax).toDecimalPlaces(2),
                    wallet_maximum_policy: dto.walletRefund?.maximumPolicy ?? current.walletRefund.maximumPolicy,
                    wallet_processing_mode: dto.walletRefund?.processingMode ?? current.walletRefund.processingMode,
                    currency: dto.currency ?? current.currency,
                    updated_by: adminUserId,
                    updated_at: now
                }
            });
            const nextFormatted = this.formatConfig(updated);
            await tx.refund_configuration_history.create({
                data: {
                    configuration_id: updated.id,
                    previous_configuration: current,
                    new_configuration: nextFormatted,
                    changed_by: adminUserId,
                    remarks: dto.remarks || 'Updated refund configuration policy'
                }
            });
            return updated;
        });
        return this.formatConfig(updatedRow);
    }
    /**
     * Lists audited configuration change history.
     */
    async getConfigurationHistory(params) {
        const page = Math.max(1, params.page || 1);
        const limit = Math.min(100, Math.max(1, params.limit || 20));
        const skip = (page - 1) * limit;
        const [total, items] = await Promise.all([
            database_1.prisma.refund_configuration_history.count(),
            database_1.prisma.refund_configuration_history.findMany({
                skip,
                take: limit,
                orderBy: { created_at: 'desc' },
                include: {
                    changer: { select: { user_id: true, full_name: true, mobile_no: true } }
                }
            })
        ]);
        return {
            history: items.map((h) => ({
                id: h.id,
                configurationId: h.configuration_id,
                previousConfiguration: h.previous_configuration,
                newConfiguration: h.new_configuration,
                changedBy: {
                    userId: Number(h.changer.user_id),
                    name: h.changer.full_name || 'Admin'
                },
                remarks: h.remarks,
                createdAt: h.created_at.toISOString()
            })),
            pagination: {
                total,
                page,
                limit,
                totalPages: Math.ceil(total / limit)
            }
        };
    }
}
exports.RefundConfigService = RefundConfigService;
exports.refundConfigService = new RefundConfigService();
