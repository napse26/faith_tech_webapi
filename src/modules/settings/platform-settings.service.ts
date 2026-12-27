import { Prisma } from '@prisma/client';
import { prisma } from '../../config/database';
import { appCache } from '../../common/utils/cache';

export const DEFAULT_FINANCE_SETTINGS = {
  default_commission_pct: '20.00',
  gst_pct: '18.00',
  tds_pct: '10.00',
  min_withdrawal_inr: '100.00',
  pooja_late_cancel_fee_pct: '25.00'
} as const;

export type FinanceSettingKey = keyof typeof DEFAULT_FINANCE_SETTINGS;

export interface CommissionSplitResult {
  commissionPercentage: Prisma.Decimal;
  grossAmount: Prisma.Decimal;
  platformCommission: Prisma.Decimal;
  astrologerEarning: Prisma.Decimal;
}

export class PlatformSettingsService {
  private cacheKey(key: string): string {
    return `platform_settings:${key}`;
  }

  async invalidateSettingCache(key: string): Promise<void> {
    await appCache.del(this.cacheKey(key));
  }

  /**
   * Reads a numeric setting from platform_settings (cached 30s) and returns a 2-decimal Prisma.Decimal.
   * Falls back cleanly to fallbackValue when the row is absent.
   */
  async getNumericSetting(
    key: string,
    fallbackValue: Prisma.Decimal.Value
  ): Promise<Prisma.Decimal> {
    const rawCached = await appCache.getOrSet<string>(this.cacheKey(key), 30, async () => {
      const row = await prisma.platform_settings.findUnique({
        where: { key }
      });
      if (!row || row.value_json === null || row.value_json === undefined) {
        return new Prisma.Decimal(fallbackValue).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
      }

      const valJson = row.value_json as unknown;
      const extracted =
        typeof valJson === 'object' && valJson !== null && 'value' in (valJson as Record<string, unknown>)
          ? (valJson as Record<string, unknown>).value
          : valJson;

      if (extracted === null || extracted === undefined || extracted === '') {
        return new Prisma.Decimal(fallbackValue).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP).toFixed(2);
      }

      return new Prisma.Decimal(String(extracted))
        .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP)
        .toFixed(2);
    });

    return new Prisma.Decimal(rawCached).toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
  }

  async getDefaultCommissionPercentage(): Promise<Prisma.Decimal> {
    return this.getNumericSetting(
      'default_commission_pct',
      DEFAULT_FINANCE_SETTINGS.default_commission_pct
    );
  }

  /**
   * Resolves effective commission percentage for an astrologer or session:
   * - If astrologerCommission is NULL or undefined -> inherits global default_commission_pct from platform_settings.
   * - If astrologerCommission is explicitly set (including an intentional 0% admin override) -> uses that exact Decimal.
   */
  async resolveEffectiveCommissionPercentage(
    astrologerCommission: Prisma.Decimal | number | string | null | undefined
  ): Promise<Prisma.Decimal> {
    if (astrologerCommission !== null && astrologerCommission !== undefined) {
      const parsed = new Prisma.Decimal(astrologerCommission).toDecimalPlaces(
        2,
        Prisma.Decimal.ROUND_HALF_UP
      );
      if (parsed.gte(0) && parsed.lte(100)) {
        return parsed;
      }
    }
    return this.getDefaultCommissionPercentage();
  }

  /**
   * Computes platformCommission and astrologerEarning using pure Prisma.Decimal arithmetic (zero JS float drift).
   */
  computeCommissionSplit(
    grossAmountInput: Prisma.Decimal.Value,
    commissionPercentageInput: Prisma.Decimal.Value
  ): CommissionSplitResult {
    const grossAmount = new Prisma.Decimal(grossAmountInput).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP
    );
    const commissionPercentage = new Prisma.Decimal(commissionPercentageInput).toDecimalPlaces(
      2,
      Prisma.Decimal.ROUND_HALF_UP
    );
    const platformCommission = grossAmount
      .mul(commissionPercentage)
      .div(100)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);
    const astrologerEarning = grossAmount
      .sub(platformCommission)
      .toDecimalPlaces(2, Prisma.Decimal.ROUND_HALF_UP);

    return {
      commissionPercentage,
      grossAmount,
      platformCommission,
      astrologerEarning
    };
  }
}

export const platformSettingsService = new PlatformSettingsService();
