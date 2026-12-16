import { Prisma } from '@prisma/client';
import { platformSettingsService } from '../../src/modules/settings/platform-settings.service';
import { prisma } from '../../src/config/database';
import { appCache } from '../../src/common/utils/cache';

describe('T-0014: Platform Settings & Nullable Commission Default Hotfix (G-05, D-0007)', () => {
  beforeEach(async () => {
    await appCache.del('platform_settings:default_commission_pct');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('inherits global default_commission_pct from platform_settings when astrologer commission_percentage is NULL', async () => {
    jest.spyOn(prisma.platform_settings, 'findUnique').mockResolvedValue({
      key: 'default_commission_pct',
      value_json: { value: 22.5 },
      description: 'Global default',
      updated_by: null,
      updated_at: new Date()
    });

    const pct = await platformSettingsService.resolveEffectiveCommissionPercentage(null);
    expect(pct.toFixed(2)).toBe('22.50');
  });

  it('falls back to 20.00% when platform_settings row is absent and astrologer commission is NULL/undefined', async () => {
    jest.spyOn(prisma.platform_settings, 'findUnique').mockResolvedValue(null);

    const pctNull = await platformSettingsService.resolveEffectiveCommissionPercentage(null);
    const pctUndef = await platformSettingsService.resolveEffectiveCommissionPercentage(undefined);

    expect(pctNull.toFixed(2)).toBe('20.00');
    expect(pctUndef.toFixed(2)).toBe('20.00');
  });

  it('honors explicit per-astrologer overrides including 15%, 35%, and intentional 0% without truthiness bug', async () => {
    const dbSpy = jest.spyOn(prisma.platform_settings, 'findUnique');

    const pct15 = await platformSettingsService.resolveEffectiveCommissionPercentage(
      new Prisma.Decimal('15.00')
    );
    const pct35 = await platformSettingsService.resolveEffectiveCommissionPercentage(
      new Prisma.Decimal('35.50')
    );
    const pctZero = await platformSettingsService.resolveEffectiveCommissionPercentage(
      new Prisma.Decimal('0.00')
    );

    expect(pct15.toFixed(2)).toBe('15.00');
    expect(pct35.toFixed(2)).toBe('35.50');
    expect(pctZero.toFixed(2)).toBe('0.00');
    expect(dbSpy).not.toHaveBeenCalled();
  });

  it('computes exact Prisma.Decimal commission and astrologer earning splits without floating-point drift', () => {
    // ₹99.99 gross @ 20% commission -> ₹20.00 commission, ₹79.99 earning (sum == ₹99.99)
    const split = platformSettingsService.computeCommissionSplit('99.99', '20.00');
    expect(split.grossAmount.toFixed(2)).toBe('99.99');
    expect(split.platformCommission.toFixed(2)).toBe('20.00');
    expect(split.astrologerEarning.toFixed(2)).toBe('79.99');
    expect(split.platformCommission.add(split.astrologerEarning).toFixed(2)).toBe('99.99');

    // Repeating decimal ₹33.33 @ 33.33% -> ₹11.11 commission, ₹22.22 earning (sum == ₹33.33)
    const split2 = platformSettingsService.computeCommissionSplit('33.33', '33.33');
    expect(split2.platformCommission.toFixed(2)).toBe('11.11');
    expect(split2.astrologerEarning.toFixed(2)).toBe('22.22');
    expect(split2.platformCommission.add(split2.astrologerEarning).toFixed(2)).toBe('33.33');
  });
});
