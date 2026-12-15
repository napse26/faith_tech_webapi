import { prisma } from '../../config/database';
import { NotFoundError } from '../../common/errors/app-error';
import { appCache } from '../../common/utils/cache';
import {
  CreateFaqDto,
  FaqItemDto,
  FaqListResponseDto,
  GetPoojaFaqsOptions,
  ListAdminFaqsQuery,
  ListPublicFaqsQuery,
  UpdateFaqDto
} from './faq.types';

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FAQ_CACHE_PREFIX = 'faqs:';
const FAQ_CACHE_TTL_SECONDS = 300;

export const DEFAULT_GLOBAL_POOJA_FAQS: FaqItemDto[] = [
  {
    id: 'faq-1',
    poojaId: null,
    question: 'How does online puja booking work on DharmaDarshan?',
    answer:
      'Choose your preferred puja and package, complete your dakshina payment securely, and submit your family Name & Gotra in the Sankalp form. Our verified temple Acharyas perform the Vedic ritual on your behalf and share the darshan video with you.',
    sortOrder: 1
  },
  {
    id: 'faq-2',
    poojaId: null,
    question: 'Will I receive prasad at home after the puja?',
    answer:
      'Yes. Authentic consecrated temple prasad, sacred kumkum, raksha sutra, and holy Gangajal are packed carefully after the ritual and delivered to your address via Speed Post within 7–10 days.',
    sortOrder: 2
  },
  {
    id: 'faq-3',
    poojaId: null,
    question: 'Who performs the puja and is it authentic?',
    answer:
      'Every puja on DharmaDarshan is performed by verified, authorized Vedic Acharyas affiliated with renowned temples following strict Agamic and Shastric traditions. Your Name and Gotra are recited aloud during Sankalp.',
    sortOrder: 3
  },
  {
    id: 'faq-4',
    poojaId: null,
    question: 'Can I book a puja for someone else?',
    answer:
      'Yes! You can easily book a puja for your parents, spouse, children, or loved ones. Simply enter their Name, Gotra, and preferred prasad delivery address in the Sankalp form during checkout.',
    sortOrder: 4
  },
  {
    id: 'faq-5',
    poojaId: null,
    question: 'What payment methods are accepted?',
    answer:
      'DharmaDarshan accepts UPI, credit cards, debit cards, net banking, and DharmaDarshan Wallet. All transactions are processed through a secure payment gateway with full encryption.',
    sortOrder: 5
  }
];

function mapFaqRow(row: {
  faq_id: string;
  pooja_id: string | null;
  question: string;
  answer: string;
  sort_order: number | null;
  is_active?: boolean | null;
}, includeAdminFields = false): FaqItemDto {
  const base: FaqItemDto = {
    id: row.faq_id,
    poojaId: row.pooja_id,
    question: row.question,
    answer: row.answer,
    sortOrder: row.sort_order ?? 0
  };
  if (includeAdminFields) {
    base.isActive = row.is_active ?? true;
  }
  return base;
}

export class FaqService {
  /**
   * Centralized public FAQ resolver:
   * - If poojaId or poojaSlug is supplied, resolves pooja-specific FAQs (with global fallback or merge).
   * - Otherwise returns global pooja FAQs (pooja_id = null).
   */
  async listPublicFaqs(query: ListPublicFaqsQuery = {}): Promise<FaqListResponseDto> {
    const targetPooja = query.poojaId || query.poojaSlug;
    if (targetPooja) {
      return this.getFaqsByPooja(targetPooja, { includeGlobal: query.includeGlobal });
    }
    return this.getGlobalFaqs();
  }

  /**
   * Returns active global FAQs (pooja_id IS NULL), falling back to defaults if DB table is empty.
   */
  async getGlobalFaqs(): Promise<FaqListResponseDto> {
    const cacheKey = `${FAQ_CACHE_PREFIX}public:global`;
    return appCache.getOrSet(cacheKey, FAQ_CACHE_TTL_SECONDS, async () => {
      const dbFaqs = await prisma.pooja_faqs.findMany({
        where: { pooja_id: null, is_active: true },
        orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }]
      });

      const faqs = dbFaqs.length > 0 ? dbFaqs.map((row) => mapFaqRow(row)) : DEFAULT_GLOBAL_POOJA_FAQS;
      return {
        poojaId: null,
        scope: 'GLOBAL',
        total: faqs.length,
        faqs
      };
    });
  }

  /**
   * Returns pooja-specific FAQs for a published pooja (by UUID or slug).
   * - When pooja-specific rows exist: returns them (optionally appending non-duplicate global FAQs if includeGlobal=true).
   * - When no pooja-specific rows exist yet: gracefully falls back to active global FAQs so the UI is never empty.
   */
  async getFaqsByPooja(
    idOrSlug: string,
    options: GetPoojaFaqsOptions = {}
  ): Promise<FaqListResponseDto> {
    const includeGlobal = Boolean(options.includeGlobal);
    const cacheKey = `${FAQ_CACHE_PREFIX}public:pooja:${idOrSlug}:global=${includeGlobal}`;

    return appCache.getOrSet(cacheKey, FAQ_CACHE_TTL_SECONDS, async () => {
      const isUuid = UUID_REGEX.test(idOrSlug);
      const pooja = await prisma.poojas.findFirst({
        where: isUuid
          ? { pooja_id: idOrSlug, status: 'PUBLISHED' }
          : { slug: idOrSlug, status: 'PUBLISHED' },
        select: { pooja_id: true, slug: true }
      });

      if (!pooja) {
        throw new NotFoundError('Pooja not found or not published', 'POOJA_NOT_FOUND');
      }

      const [specificRows, globalRows] = await Promise.all([
        prisma.pooja_faqs.findMany({
          where: { pooja_id: pooja.pooja_id, is_active: true },
          orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }]
        }),
        prisma.pooja_faqs.findMany({
          where: { pooja_id: null, is_active: true },
          orderBy: [{ sort_order: 'asc' }, { created_at: 'asc' }]
        })
      ]);

      const specificFaqs = specificRows.map((row) => mapFaqRow(row));
      const fallbackGlobalFaqs =
        globalRows.length > 0 ? globalRows.map((row) => mapFaqRow(row)) : DEFAULT_GLOBAL_POOJA_FAQS;

      if (specificFaqs.length > 0) {
        if (!includeGlobal) {
          return {
            poojaId: pooja.pooja_id,
            poojaSlug: pooja.slug,
            scope: 'POOJA_SPECIFIC',
            total: specificFaqs.length,
            faqs: specificFaqs
          };
        }

        const seenQuestions = new Set(specificFaqs.map((f) => f.question.trim().toLowerCase()));
        const merged = [
          ...specificFaqs,
          ...fallbackGlobalFaqs.filter((g) => !seenQuestions.has(g.question.trim().toLowerCase()))
        ];
        return {
          poojaId: pooja.pooja_id,
          poojaSlug: pooja.slug,
          scope: 'MERGED',
          total: merged.length,
          faqs: merged
        };
      }

      return {
        poojaId: pooja.pooja_id,
        poojaSlug: pooja.slug,
        scope: 'GLOBAL_FALLBACK',
        total: fallbackGlobalFaqs.length,
        faqs: fallbackGlobalFaqs
      };
    });
  }

  // =========================================================================
  // ADMIN FAQ MANAGEMENT
  // =========================================================================

  async listAdminFaqs(query: ListAdminFaqsQuery = {}) {
    const where: Record<string, unknown> = {};
    if (query.globalOnly) {
      where.pooja_id = null;
    } else if (query.poojaId) {
      where.pooja_id = query.poojaId;
    }
    if (!query.includeInactive) {
      where.is_active = true;
    }

    const rows = await prisma.pooja_faqs.findMany({
      where,
      orderBy: [{ pooja_id: 'asc' }, { sort_order: 'asc' }, { created_at: 'asc' }]
    });

    const faqs = rows.map((row) => mapFaqRow(row, true));
    return {
      total: faqs.length,
      faqs
    };
  }

  async createFaq(dto: CreateFaqDto): Promise<FaqItemDto> {
    if (dto.poojaId) {
      const poojaExists = await prisma.poojas.findUnique({
        where: { pooja_id: dto.poojaId },
        select: { pooja_id: true }
      });
      if (!poojaExists) {
        throw new NotFoundError('Referenced pooja not found', 'POOJA_NOT_FOUND');
      }
    }

    const created = await prisma.pooja_faqs.create({
      data: {
        pooja_id: dto.poojaId ?? null,
        question: dto.question.trim(),
        answer: dto.answer.trim(),
        sort_order: dto.sortOrder ?? 0,
        is_active: dto.isActive ?? true
      }
    });

    await this.invalidateFaqCaches();
    return mapFaqRow(created, true);
  }

  async updateFaq(faqId: string, dto: UpdateFaqDto): Promise<FaqItemDto> {
    const existing = await prisma.pooja_faqs.findUnique({
      where: { faq_id: faqId }
    });
    if (!existing) {
      throw new NotFoundError('FAQ not found', 'FAQ_NOT_FOUND');
    }

    if (dto.poojaId) {
      const poojaExists = await prisma.poojas.findUnique({
        where: { pooja_id: dto.poojaId },
        select: { pooja_id: true }
      });
      if (!poojaExists) {
        throw new NotFoundError('Referenced pooja not found', 'POOJA_NOT_FOUND');
      }
    }

    const updated = await prisma.pooja_faqs.update({
      where: { faq_id: faqId },
      data: {
        ...(dto.poojaId !== undefined ? { pooja_id: dto.poojaId } : {}),
        ...(dto.question !== undefined ? { question: dto.question.trim() } : {}),
        ...(dto.answer !== undefined ? { answer: dto.answer.trim() } : {}),
        ...(dto.sortOrder !== undefined ? { sort_order: dto.sortOrder } : {}),
        ...(dto.isActive !== undefined ? { is_active: dto.isActive } : {}),
        updated_at: new Date()
      }
    });

    await this.invalidateFaqCaches();
    return mapFaqRow(updated, true);
  }

  async deleteFaq(faqId: string): Promise<{ id: string; deleted: boolean }> {
    const existing = await prisma.pooja_faqs.findUnique({
      where: { faq_id: faqId }
    });
    if (!existing) {
      throw new NotFoundError('FAQ not found', 'FAQ_NOT_FOUND');
    }

    await prisma.pooja_faqs.delete({
      where: { faq_id: faqId }
    });

    await this.invalidateFaqCaches();
    return { id: faqId, deleted: true };
  }

  private async invalidateFaqCaches(): Promise<void> {
    await Promise.all([
      appCache.invalidatePrefix(FAQ_CACHE_PREFIX),
      appCache.invalidatePrefix('poojas:public:common-content')
    ]);
  }
}

export const faqService = new FaqService();
