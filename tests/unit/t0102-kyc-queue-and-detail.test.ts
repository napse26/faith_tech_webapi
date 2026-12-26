import fs from 'fs';
import path from 'path';
import { prisma } from '../../src/config/database';
import {
  adminKycService,
  computeKycSla,
  getMissingMandatoryDocTypes,
} from '../../src/modules/astrologers/admin-kyc.service';

describe('T-0102: SLA-Sorted KYC Review Queue (24h/48h) & Masked KYC Detail', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('computeKycSla flags <24h ON_TRACK, 24-48h WARNING, and >=48h BREACHED', () => {
    const now = Date.now();
    expect(computeKycSla(new Date(now - 5 * 3_600_000), now).slaStatus).toBe('ON_TRACK');
    expect(computeKycSla(new Date(now - 30 * 3_600_000), now).slaStatus).toBe('WARNING');
    expect(computeKycSla(new Date(now - 50 * 3_600_000), now).slaStatus).toBe('BREACHED');
  });

  it('getMissingMandatoryDocTypes checks BANK_PROOF/CANCELLED_CHEQUE (app-uploaded document)', () => {
    expect(getMissingMandatoryDocTypes(['CANCELLED_CHEQUE'])).toEqual([]);
    expect(getMissingMandatoryDocTypes(['BANK_PROOF'])).toEqual([]);
    expect(getMissingMandatoryDocTypes(['PAN'])).toEqual(['CANCELLED_CHEQUE']);
  });

  it('listKycQueue sorts oldest pending first and computes slaSummary', async () => {
    const now = Date.now();
    jest.spyOn(prisma.astrologers, 'findMany').mockResolvedValue([
      {
        astrologer_id: 2n,
        user_id: 20n,
        display_name: 'Newer Astro',
        onboarding_status: 'UNDER_REVIEW',
        created_on: new Date(now - 5 * 3_600_000),
        users_astrologers_user_idTousers: { user_id: 20n, full_name: 'Newer', email: 'new@x.in', mobile_no: '+911' },
        astrologer_kyc: [{ verification_status: 'PENDING', created_on: new Date(now - 5 * 3_600_000) }],
        astrologer_documents: [
          { document_type: 'PAN', verification_status: 'PENDING_REVIEW', created_at: new Date(now - 5 * 3_600_000) },
        ],
      },
      {
        astrologer_id: 1n,
        user_id: 10n,
        display_name: 'Oldest Astro',
        onboarding_status: 'UNDER_REVIEW',
        created_on: new Date(now - 52 * 3_600_000),
        users_astrologers_user_idTousers: { user_id: 10n, full_name: 'Oldest', email: 'old@x.in', mobile_no: '+912' },
        astrologer_kyc: [{ verification_status: 'PENDING', created_on: new Date(now - 52 * 3_600_000) }],
        astrologer_documents: [
          { document_type: 'PAN', verification_status: 'PENDING_REVIEW', created_at: new Date(now - 52 * 3_600_000) },
        ],
      },
    ] as any);

    const res = await adminKycService.listKycQueue({});
    expect(res.items.map((i) => i.astrologerId)).toEqual(['1', '2']);
    expect(res.items[0].slaStatus).toBe('BREACHED');
    expect(res.items[1].slaStatus).toBe('ON_TRACK');
    expect(res.slaSummary).toEqual({ onTrack: 1, warning: 0, breached: 1 });
  });

  it('getMaskedKycDetail masks PAN, Aadhaar, Bank Account, and UPI without exposing raw values', async () => {
    jest.spyOn(prisma.astrologers, 'findUnique').mockResolvedValue({
      astrologer_id: 5n,
      user_id: 50n,
      display_name: 'Pandit Ji',
      onboarding_status: 'APPROVED',
      created_on: new Date(),
      users_astrologers_user_idTousers: { user_id: 50n, full_name: 'Pandit Ji', email: 'p@x.in', mobile_no: '+919999999905' },
      astrologer_kyc: [
        {
          astrologer_kyc_id: 9n,
          pan_number: 'ABCDE1234F',
          aadhaar_number: '111122223333',
          aadhaar_masked: null,
          account_holder_name: 'Pandit Ji',
          account_number: '998877665544',
          bank_name: 'HDFC',
          ifsc_code: 'HDFC0000123',
          payout_method: 'BANK_TRANSFER',
          upi_id: 'pandit@hdfcbank',
          verification_status: 'PENDING',
          digilocker_verified: false,
        },
      ],
      astrologer_documents: [],
      astrologer_qualifications: [],
    } as any);

    const detail = await adminKycService.getMaskedKycDetail(5n);
    expect(detail.kyc?.panMasked).toBe('ABXXXX234F');
    expect(detail.kyc?.aadhaarMasked).toBe('XXXX-XXXX-3333');
    expect(detail.kyc?.accountNumberMasked).toBe('XXXXXXXX5544');
    expect(detail.kyc?.upiIdMasked).toBe('pa***@hdfcbank');
  });

  it('admin-astrologer.routes.ts mounts /kyc/queue before /:astrologerId', () => {
    const content = fs.readFileSync(
      path.join(process.cwd(), 'src/modules/astrologers/admin-astrologer.routes.ts'),
      'utf8'
    );
    expect(content.indexOf("'/kyc/queue'")).toBeLessThan(content.indexOf("'/:astrologerId'"));
  });
});
