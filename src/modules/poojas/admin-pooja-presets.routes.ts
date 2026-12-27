import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { prisma } from '../../config/database';
import { authenticateAdmin, requirePermission } from '../../common/middleware/auth.middleware';
import { auditAdminWrites } from '../../common/middleware/admin-audit.middleware';
import { validate } from '../../common/middleware/validate';
import { createSuccessResponse } from '../../common/types/api-response';

const PRESETS_KEY = 'pooja_catalog_presets';

const benefitPresetSchema = z.object({
  id: z.string(),
  title: z.string().min(1),
  description: z.string().default(''),
  iconKey: z.string().default('shield'),
});

const includedItemPresetSchema = z.object({
  id: z.string(),
  icon: z.string().default('✨'),
  title: z.string().min(1),
  description: z.string().default(''),
});

const packagePerkSchema = z.object({
  id: z.string(),
  label: z.string().min(1),
  kind: z.enum(['highlight', 'perk']).default('perk'),
});

const DEFAULT_BENEFITS: Array<z.infer<typeof benefitPresetSchema>> = [
  {
    id: 'ben-1',
    title: 'Removes Planetary Doshas',
    description: 'Pacifies malefic planetary influences and long-standing karmic obstacles.',
    iconKey: 'shield',
  },
  {
    id: 'ben-2',
    title: 'Career & Financial Prosperity',
    description: 'Attracts stability, career growth, and abundance for the household.',
    iconKey: 'trending',
  },
  {
    id: 'ben-3',
    title: 'Fulfilling Long Pending Wishes',
    description: 'Strengthens sankalp and removes delays in important life milestones.',
    iconKey: 'sparkles',
  },
  {
    id: 'ben-4',
    title: 'Spiritual Protection & Peace',
    description: 'Creates a protective spiritual shield and brings mental clarity.',
    iconKey: 'lotus',
  },
  {
    id: 'ben-5',
    title: 'Health, Harmony & Family Wellbeing',
    description: 'Promotes emotional balance, harmony at home, and good health.',
    iconKey: 'heart',
  },
];

const DEFAULT_PACKAGE_PERKS: Array<z.infer<typeof packagePerkSchema>> = [
  { id: 'pk-hl-1', label: 'FREE prasad delivery to your home', kind: 'highlight' },
  { id: 'pk-hl-2', label: 'Complete Vedic Sankalp vidhi', kind: 'highlight' },
  { id: 'pk-hl-3', label: 'Special Bhog & Vedic Sankalp vidhi', kind: 'highlight' },
  { id: 'pk-1', label: 'Personal Sankalp for 1 devotee', kind: 'perk' },
  { id: 'pk-2', label: 'Family Sankalp for up to 2 members', kind: 'perk' },
  { id: 'pk-3', label: 'Family Sankalp for up to 6 members', kind: 'perk' },
  { id: 'pk-4', label: 'Full puja video shared with you', kind: 'perk' },
  { id: 'pk-5', label: 'Live updates via WhatsApp', kind: 'perk' },
  { id: 'pk-6', label: 'Divine protection & blessings for your household', kind: 'perk' },
  { id: 'pk-7', label: 'Blessed Prasad delivered to your home', kind: 'perk' },
];

const packageTemplateSchema = z.object({
  id: z.string(),
  packageCode: z.string(),
  title: z.string().min(1),
  maxDevotees: z.coerce.number().int().positive(),
  defaultPrice: z.coerce.number().positive(),
  defaultDiscountPrice: z.coerce.number().positive().nullable().optional(),
  badge: z.string().nullable().optional(),
  highlights: z.array(z.string()).default([]),
  inclusions: z.array(z.string()).default([]),
});

const faqPresetSchema = z.object({
  faqId: z.string().optional(),
  question: z.string().min(2).max(300),
  answer: z.string().min(1),
});

const stepPresetSchema = z.object({
  stepId: z.string().optional(),
  stepNumber: z.coerce.number().int().positive(),
  title: z.string().min(2).max(160),
  description: z.string().min(1),
});

const updatePresetsBodySchema = z.object({
  benefits: z.array(benefitPresetSchema).optional(),
  includedItems: z.array(includedItemPresetSchema).optional(),
  packageTemplates: z.array(packageTemplateSchema).optional(),
  packagePerks: z.array(packagePerkSchema).optional(),
  faqs: z.array(faqPresetSchema).optional(),
  participationSteps: z.array(stepPresetSchema).optional(),
});

async function bootstrapPresetsFromDb() {
  const poojas = await prisma.poojas.findMany({
    take: 10,
    orderBy: { created_at: 'desc' },
    select: {
      why_perform_items: true,
      included_items: true,
      benefits: true,
      pooja_packages: {
        where: { is_active: true },
        select: {
          package_code: true,
          title: true,
          description: true,
          price: true,
          discount_price: true,
          max_devotees: true,
        },
      },
    },
  });

  const benefitMap = new Map<string, z.infer<typeof benefitPresetSchema>>();
  const includedMap = new Map<string, z.infer<typeof includedItemPresetSchema>>();
  const pkgMap = new Map<string, z.infer<typeof packageTemplateSchema>>();

  for (const p of poojas) {
    if (Array.isArray(p.why_perform_items)) {
      for (const raw of p.why_perform_items as Array<Record<string, unknown>>) {
        const title = String(raw.title ?? '').trim();
        if (title && !benefitMap.has(title.toLowerCase())) {
          benefitMap.set(title.toLowerCase(), {
            id: `ben-${benefitMap.size + 1}`,
            title,
            description: String(raw.description ?? ''),
            iconKey: String(raw.iconKey ?? 'shield'),
          });
        }
      }
    }
    if (Array.isArray(p.included_items)) {
      for (const raw of p.included_items as Array<Record<string, unknown>>) {
        const title = String(raw.title ?? '').trim();
        if (title && !includedMap.has(title.toLowerCase())) {
          includedMap.set(title.toLowerCase(), {
            id: `inc-${includedMap.size + 1}`,
            icon: String(raw.icon ?? '✨'),
            title,
            description: String(raw.description ?? ''),
          });
        }
      }
    }
    for (const pkg of p.pooja_packages) {
      const code = (pkg.package_code || pkg.title).toUpperCase();
      if (!pkgMap.has(code)) {
        pkgMap.set(code, {
          id: `tpl-${pkgMap.size + 1}`,
          packageCode: code,
          title: pkg.title,
          maxDevotees: pkg.max_devotees ?? 1,
          defaultPrice: Number(pkg.price),
          defaultDiscountPrice: pkg.discount_price ? Number(pkg.discount_price) : null,
          badge: code === 'PARTNER' ? 'Most Chosen' : code === 'FAMILY' ? 'Best Value' : null,
          highlights: [
            'FREE prasad delivery to your home',
            code === 'FAMILY' ? 'Special Bhog & Vedic Sankalp vidhi' : 'Complete Vedic Sankalp vidhi',
          ],
          inclusions: pkg.description ? [pkg.description] : [],
        });
      }
    }
  }

  const benefits = Array.from(benefitMap.values());
  return {
    benefits: benefits.length > 0 ? benefits : DEFAULT_BENEFITS,
    includedItems: Array.from(includedMap.values()),
    packageTemplates: Array.from(pkgMap.values()),
    packagePerks: DEFAULT_PACKAGE_PERKS,
  };
}

export const adminPoojaPresetsRoutes = Router();
adminPoojaPresetsRoutes.use(authenticateAdmin, auditAdminWrites('poojas'));

/**
 * GET /api/v1/admin/poojas/presets
 * Returns reusable Benefits, Included Samagri items, Package Tier Templates, Global FAQs, and Participation Steps.
 */
adminPoojaPresetsRoutes.get(
  '/',
  requirePermission('poojas.read'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const [settingRow, globalFaqs, globalSteps] = await Promise.all([
        prisma.platform_settings.findUnique({ where: { key: PRESETS_KEY } }),
        prisma.pooja_faqs.findMany({
          where: { pooja_id: null, is_active: true },
          orderBy: { sort_order: 'asc' },
        }),
        prisma.pooja_participation_steps.findMany({
          where: { pooja_id: null, is_active: true },
          orderBy: { step_number: 'asc' },
        }),
      ]);

      let json = (settingRow?.value_json as Record<string, unknown> | null) ?? null;
      if (!json) {
        json = await bootstrapPresetsFromDb();
        await prisma.platform_settings.upsert({
          where: { key: PRESETS_KEY },
          update: { value_json: json as any, updated_by: req.user?.userId ?? null },
          create: {
            key: PRESETS_KEY,
            value_json: json as any,
            description: 'Reusable Puja Catalog presets (benefits, included items, package templates)',
            updated_by: req.user?.userId ?? null,
          },
        });
      }

      res.status(200).json(
        createSuccessResponse(
          {
            benefits:
              Array.isArray(json.benefits) && json.benefits.length > 0
                ? json.benefits
                : DEFAULT_BENEFITS,
            includedItems: Array.isArray(json.includedItems) ? json.includedItems : [],
            packageTemplates: Array.isArray(json.packageTemplates) ? json.packageTemplates : [],
            packagePerks:
              Array.isArray(json.packagePerks) && json.packagePerks.length > 0
                ? json.packagePerks
                : DEFAULT_PACKAGE_PERKS,
            faqs: globalFaqs.map((f) => ({
              faqId: f.faq_id,
              question: f.question,
              answer: f.answer,
            })),
            participationSteps: globalSteps.map((s) => ({
              stepId: s.step_id,
              stepNumber: s.step_number,
              title: s.title,
              description: s.description,
            })),
          },
          'Puja presets retrieved successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);

/**
 * PUT /api/v1/admin/poojas/presets
 * Updates reusable Benefits, Included Items, Package Templates, Global FAQs, and Participation Steps.
 */
adminPoojaPresetsRoutes.put(
  '/',
  requirePermission('poojas.manage'),
  validate({ body: updatePresetsBodySchema }),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const body = req.body as z.infer<typeof updatePresetsBodySchema>;
      const existing = await prisma.platform_settings.findUnique({ where: { key: PRESETS_KEY } });
      const prevJson = (existing?.value_json as Record<string, unknown> | null) ?? {};

      const nextJson = {
        benefits: body.benefits ?? prevJson.benefits ?? [],
        includedItems: body.includedItems ?? prevJson.includedItems ?? [],
        packageTemplates: body.packageTemplates ?? prevJson.packageTemplates ?? [],
        packagePerks: body.packagePerks ?? prevJson.packagePerks ?? DEFAULT_PACKAGE_PERKS,
      };

      await prisma.$transaction(async (tx) => {
        await tx.platform_settings.upsert({
          where: { key: PRESETS_KEY },
          update: {
            value_json: nextJson as any,
            updated_by: req.user?.userId ?? null,
            updated_at: new Date(),
          },
          create: {
            key: PRESETS_KEY,
            value_json: nextJson as any,
            description: 'Reusable Puja Catalog presets (benefits, included items, package templates)',
            updated_by: req.user?.userId ?? null,
          },
        });

        if (body.faqs) {
          await tx.pooja_faqs.deleteMany({ where: { pooja_id: null } });
          if (body.faqs.length > 0) {
            await tx.pooja_faqs.createMany({
              data: body.faqs.map((f, idx) => ({
                pooja_id: null,
                question: f.question,
                answer: f.answer,
                sort_order: idx + 1,
                is_active: true,
              })),
            });
          }
        }

        if (body.participationSteps) {
          await tx.pooja_participation_steps.deleteMany({ where: { pooja_id: null } });
          if (body.participationSteps.length > 0) {
            await tx.pooja_participation_steps.createMany({
              data: body.participationSteps.map((s, idx) => ({
                pooja_id: null,
                step_number: s.stepNumber ?? idx + 1,
                title: s.title,
                description: s.description,
                sort_order: idx + 1,
                is_active: true,
              })),
            });
          }
        }
      });

      const [globalFaqs, globalSteps] = await Promise.all([
        prisma.pooja_faqs.findMany({
          where: { pooja_id: null, is_active: true },
          orderBy: { sort_order: 'asc' },
        }),
        prisma.pooja_participation_steps.findMany({
          where: { pooja_id: null, is_active: true },
          orderBy: { step_number: 'asc' },
        }),
      ]);

      res.status(200).json(
        createSuccessResponse(
          {
            ...nextJson,
            faqs: globalFaqs.map((f) => ({
              faqId: f.faq_id,
              question: f.question,
              answer: f.answer,
            })),
            participationSteps: globalSteps.map((s) => ({
              stepId: s.step_id,
              stepNumber: s.step_number,
              title: s.title,
              description: s.description,
            })),
          },
          'Puja presets updated successfully',
          req.traceId
        )
      );
    } catch (error) {
      next(error);
    }
  }
);
