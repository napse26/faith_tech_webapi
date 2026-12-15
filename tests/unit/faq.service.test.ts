jest.mock('../../src/config/database', () => ({
  prisma: {
    poojas: {
      findFirst: jest.fn(),
      findUnique: jest.fn()
    },
    pooja_faqs: {
      findMany: jest.fn(),
      findUnique: jest.fn(),
      create: jest.fn(),
      update: jest.fn(),
      delete: jest.fn()
    }
  }
}));

jest.mock('../../src/common/utils/cache', () => ({
  appCache: {
    getOrSet: jest.fn((_key: string, _ttl: number, loader: () => Promise<unknown>) => loader()),
    invalidatePrefix: jest.fn().mockResolvedValue(undefined)
  }
}));

import { prisma } from '../../src/config/database';
import { appCache } from '../../src/common/utils/cache';
import { DEFAULT_GLOBAL_POOJA_FAQS, faqService } from '../../src/modules/faqs/faq.service';

describe('FaqService — Centralized Pooja FAQ Resolution & Admin CRUD (Unit)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  const poojaId = '11111111-1111-1111-1111-111111111111';
  const poojaSlug = 'rahu-ketu-shanti';

  const globalFaqRows = [
    {
      faq_id: '3f658a55-e156-4117-988f-70d8faff25e3',
      pooja_id: null,
      question: 'How does online puja booking work on DharmaDarshan?',
      answer: 'Choose your preferred puja and package...',
      sort_order: 1,
      is_active: true
    },
    {
      faq_id: '28a02416-ea2f-4c04-8061-52ec3623ddf1',
      pooja_id: null,
      question: 'Will I receive prasad at home after the puja?',
      answer: 'Yes. Authentic consecrated temple prasad...',
      sort_order: 2,
      is_active: true
    }
  ];

  const specificFaqRows = [
    {
      faq_id: 'aaaa1111-1111-4111-8111-111111111111',
      pooja_id: poojaId,
      question: 'Who should perform Rahu-Ketu Grahan Dosh Shanti?',
      answer: 'Devotees experiencing Rahu-Ketu Mahadasha or Grahan Yog in their horoscope.',
      sort_order: 1,
      is_active: true
    }
  ];

  it('returns pooja-specific FAQs when configured for a pooja', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce({ pooja_id: poojaId, slug: poojaSlug });
    (prisma.pooja_faqs.findMany as jest.Mock)
      .mockResolvedValueOnce(specificFaqRows)
      .mockResolvedValueOnce(globalFaqRows);

    const res = await faqService.getFaqsByPooja(poojaSlug);

    expect(res.poojaId).toBe(poojaId);
    expect(res.poojaSlug).toBe(poojaSlug);
    expect(res.scope).toBe('POOJA_SPECIFIC');
    expect(res.total).toBe(1);
    expect(res.faqs[0].poojaId).toBe(poojaId);
    expect(res.faqs[0].question).toContain('Rahu-Ketu');
  });

  it('merges pooja-specific and non-duplicate global FAQs when includeGlobal=true', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce({ pooja_id: poojaId, slug: poojaSlug });
    (prisma.pooja_faqs.findMany as jest.Mock)
      .mockResolvedValueOnce(specificFaqRows)
      .mockResolvedValueOnce(globalFaqRows);

    const res = await faqService.getFaqsByPooja(poojaId, { includeGlobal: true });

    expect(res.scope).toBe('MERGED');
    expect(res.total).toBe(3);
    expect(res.faqs[0].poojaId).toBe(poojaId);
    expect(res.faqs[1].poojaId).toBeNull();
  });

  it('falls back to global DB FAQs when a pooja has no specific FAQs yet', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce({ pooja_id: poojaId, slug: poojaSlug });
    (prisma.pooja_faqs.findMany as jest.Mock)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce(globalFaqRows);

    const res = await faqService.listPublicFaqs({ poojaId: poojaSlug });

    expect(res.scope).toBe('GLOBAL_FALLBACK');
    expect(res.total).toBe(2);
    expect(res.faqs[0].id).toBe('3f658a55-e156-4117-988f-70d8faff25e3');
  });

  it('returns default global FAQs when listPublicFaqs is called without poojaId and DB is empty', async () => {
    (prisma.pooja_faqs.findMany as jest.Mock).mockResolvedValueOnce([]);

    const res = await faqService.listPublicFaqs();

    expect(res.poojaId).toBeNull();
    expect(res.scope).toBe('GLOBAL');
    expect(res.total).toBe(DEFAULT_GLOBAL_POOJA_FAQS.length);
  });

  it('throws NotFoundError when pooja does not exist or is unpublished', async () => {
    (prisma.poojas.findFirst as jest.Mock).mockResolvedValueOnce(null);

    await expect(faqService.getFaqsByPooja('non-existent-pooja')).rejects.toThrow(
      'Pooja not found or not published'
    );
  });

  it('creates a pooja-specific FAQ and invalidates FAQ caches', async () => {
    (prisma.poojas.findUnique as jest.Mock).mockResolvedValueOnce({ pooja_id: poojaId });
    (prisma.pooja_faqs.create as jest.Mock).mockResolvedValueOnce({
      faq_id: 'bbbb2222-2222-4222-8222-222222222222',
      pooja_id: poojaId,
      question: 'Is live darshan included in this pooja?',
      answer: 'Yes, live video darshan link is shared before sankalp.',
      sort_order: 3,
      is_active: true
    });

    const created = await faqService.createFaq({
      poojaId,
      question: 'Is live darshan included in this pooja?',
      answer: 'Yes, live video darshan link is shared before sankalp.',
      sortOrder: 3
    });

    expect(created.id).toBe('bbbb2222-2222-4222-8222-222222222222');
    expect(created.poojaId).toBe(poojaId);
    expect(appCache.invalidatePrefix).toHaveBeenCalledWith('faqs:');
  });
});
