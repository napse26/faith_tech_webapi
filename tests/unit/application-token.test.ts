import {
  generateApplicationToken,
  isApplicationTokenUniqueViolation,
  withApplicationTokenRetry,
} from '../../src/common/utils/application-token';

describe('application-token utility', () => {
  it('generates #AP-YYMMDD-XXXXX format within VarChar(20) using Crockford Base32', () => {
    const fixedDate = new Date('2026-12-26T17:30:00.000Z');
    const token = generateApplicationToken('#AP', fixedDate);

    expect(token).toMatch(/^#AP-261226-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(token.length).toBe(16);
    expect(token.length).toBeLessThanOrEqual(20);
  });

  it('supports ADM prefix within VarChar(20)', () => {
    const fixedDate = new Date('2026-12-26T17:30:00.000Z');
    const token = generateApplicationToken('ADM', fixedDate);

    expect(token).toMatch(/^ADM-261226-[0-9A-HJKMNP-TV-Z]{5}$/);
    expect(token.length).toBe(16);
  });

  it('retries on P2002 unique violation for application_token and succeeds', async () => {
    const p2002 = Object.assign(new Error('Unique constraint failed'), {
      code: 'P2002',
      meta: { target: ['application_token'] },
    });

    const seenTokens: string[] = [];
    let calls = 0;

    const result = await withApplicationTokenRetry(async (token) => {
      seenTokens.push(token);
      calls += 1;
      if (calls < 3) throw p2002;
      return { token };
    });

    expect(calls).toBe(3);
    expect(seenTokens.length).toBe(3);
    expect(result.token).toBe(seenTokens[2]);
  });

  it('does not retry on P2002 for unrelated fields like mobile_no', async () => {
    const mobileError = Object.assign(new Error('Unique constraint failed'), {
      code: 'P2002',
      meta: { target: ['mobile_no'] },
    });

    expect(isApplicationTokenUniqueViolation(mobileError)).toBe(false);

    let calls = 0;
    await expect(
      withApplicationTokenRetry(async () => {
        calls += 1;
        throw mobileError;
      })
    ).rejects.toThrow('Unique constraint failed');

    expect(calls).toBe(1);
  });
});
