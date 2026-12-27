"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.platformSettingsService = exports.PlatformSettingsService = exports.DEFAULT_FINANCE_SETTINGS = void 0;
const client_1 = require("@prisma/client");
const database_1 = require("../../config/database");
const cache_1 = require("../../common/utils/cache");
exports.DEFAULT_FINANCE_SETTINGS = {
    default_commission_pct: '20.00',
    gst_pct: '18.00',
    tds_pct: '10.00',
    min_withdrawal_inr: '100.00',
    pooja_late_cancel_fee_pct: '25.00'
};
class PlatformSettingsService {
    cacheKey(key) {
        return `platform_settings:${key}`;
    }
    async invalidateSettingCache(key) {
        await cache_1.appCache.del(this.cacheKey(key));
    }
    /**
     * Reads a numeric setting from platform_settings (cached 30s) and returns a 2-decimal Prisma.Decimal.
     * Falls back cleanly to fallbackValue when the row is absent.
     */
    async getNumericSetting(key, fallbackValue) {
        const rawCached = await cache_1.appCache.getOrSet(this.cacheKey(key), 30, async () => {
            const row = await database_1.prisma.platform_settings.findUnique({
                where: { key }
            });
            if (!row || row.value_json === null || row.value_json === undefined) {
                return new client_1.Prisma.Decimal(fallbackValue).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
            }
            const valJson = row.value_json;
            const extracted = typeof valJson === 'object' && valJson !== null && 'value' in valJson
                ? valJson.value
                : valJson;
            if (extracted === null || extracted === undefined || extracted === '') {
                return new client_1.Prisma.Decimal(fallbackValue).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
            }
            return new client_1.Prisma.Decimal(String(extracted))
                .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP)
                .toFixed(2);
        });
        return new client_1.Prisma.Decimal(rawCached).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
    }
    async getDefaultCommissionPercentage() {
        return this.getNumericSetting('default_commission_pct', exports.DEFAULT_FINANCE_SETTINGS.default_commission_pct);
    }
    /**
     * Resolves effective commission percentage for an astrologer or session:
     * - If astrologerCommission is NULL or undefined -> inherits global default_commission_pct from platform_settings.
     * - If astrologerCommission is explicitly set (including an intentional 0% admin override) -> uses that exact Decimal.
     */
    async resolveEffectiveCommissionPercentage(astrologerCommission) {
        if (astrologerCommission !== null && astrologerCommission !== undefined) {
            const parsed = new client_1.Prisma.Decimal(astrologerCommission).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
            if (parsed.gte(0) && parsed.lte(100)) {
                return parsed;
            }
        }
        return this.getDefaultCommissionPercentage();
    }
    /**
     * Computes platformCommission and astrologerEarning using pure Prisma.Decimal arithmetic (zero JS float drift).
     */
    computeCommissionSplit(grossAmountInput, commissionPercentageInput) {
        const grossAmount = new client_1.Prisma.Decimal(grossAmountInput).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const commissionPercentage = new client_1.Prisma.Decimal(commissionPercentageInput).toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const platformCommission = grossAmount
            .mul(commissionPercentage)
            .div(100)
            .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        const astrologerEarning = grossAmount
            .sub(platformCommission)
            .toDecimalPlaces(2, client_1.Prisma.Decimal.ROUND_HALF_UP);
        return {
            commissionPercentage,
            grossAmount,
            platformCommission,
            astrologerEarning
        };
    }
}
exports.PlatformSettingsService = PlatformSettingsService;
exports.platformSettingsService = new PlatformSettingsService();
