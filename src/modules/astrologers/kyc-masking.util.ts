export function maskPan(pan?: string | null): string | null {
  if (!pan) return null;
  const clean = pan.trim().toUpperCase();
  if (clean.length <= 4) return 'XXXX';
  if (clean.length < 7) return `${clean.slice(0, 1)}XXX${clean.slice(-2)}`;
  return `${clean.slice(0, 2)}XXXX${clean.slice(-4)}`;
}

/**
 * Normalizes Aadhaar to masked-only `XXXX-XXXX-1234` format (never stores/returns full 12 digits per B-0007).
 */
export function maskAadhaar(aadhaar?: string | null): string | null {
  if (!aadhaar) return null;
  const digits = aadhaar.replace(/\D/g, '');
  if (digits.length < 4) return null;
  const last4 = digits.slice(-4);
  return `XXXX-XXXX-${last4}`;
}

export function maskBankAccount(accountNumber?: string | null): string | null {
  if (!accountNumber) return null;
  const clean = accountNumber.trim();
  if (clean.length <= 4) return `XXXX${clean}`;
  return `${'X'.repeat(Math.max(4, clean.length - 4))}${clean.slice(-4)}`;
}

export function maskUpiId(upi?: string | null): string | null {
  if (!upi) return null;
  const [local, domain] = upi.split('@');
  if (!domain) return '***';
  const visible = local.slice(0, 2);
  return `${visible}***@${domain}`;
}
