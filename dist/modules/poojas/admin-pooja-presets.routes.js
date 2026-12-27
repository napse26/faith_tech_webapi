"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPoojaPresetsRoutes = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const database_1 = require("../../config/database");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const api_response_1 = require("../../common/types/api-response");
const PRESETS_KEY = 'pooja_catalog_presets';
const benefitPresetSchema = zod_1.z.object({
    id: zod_1.z.string(),
    title: zod_1.z.string().min(1),
    description: zod_1.z.string().default(''),
    iconKey: zod_1.z.string().default('shield'),
});
const includedItemPresetSchema = zod_1.z.object({
    id: zod_1.z.string(),
    icon: zod_1.z.string().default('✨'),
    title: zod_1.z.string().min(1),
    description: zod_1.z.string().default(''),
});
const packagePerkSchema = zod_1.z.object({
    id: zod_1.z.string(),
    label: zod_1.z.string().min(1),
    kind: zod_1.z.enum(['highlight', 'perk']).default('perk'),
});
const DEFAULT_BENEFITS = [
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
const DEFAULT_PACKAGE_PERKS = [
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
const packageTemplateSchema = zod_1.z.object({
    id: zod_1.z.string(),
    packageCode: zod_1.z.string(),
    title: zod_1.z.string().min(1),
    maxDevotees: zod_1.z.coerce.number().int().positive(),
    defaultPrice: zod_1.z.coerce.number().positive(),
    defaultDiscountPrice: zod_1.z.coerce.number().positive().nullable().optional(),
    badge: zod_1.z.string().nullable().optional(),
    highlights: zod_1.z.array(zod_1.z.string()).default([]),
    inclusions: zod_1.z.array(zod_1.z.string()).default([]),
});
const faqPresetSchema = zod_1.z.object({
    faqId: zod_1.z.string().optional(),
    question: zod_1.z.string().min(2).max(300),
    answer: zod_1.z.string().min(1),
});
const stepPresetSchema = zod_1.z.object({
    stepId: zod_1.z.string().optional(),
    stepNumber: zod_1.z.coerce.number().int().positive(),
    title: zod_1.z.string().min(2).max(160),
    description: zod_1.z.string().min(1),
});
const updatePresetsBodySchema = zod_1.z.object({
    benefits: zod_1.z.array(benefitPresetSchema).optional(),
    includedItems: zod_1.z.array(includedItemPresetSchema).optional(),
    packageTemplates: zod_1.z.array(packageTemplateSchema).optional(),
    packagePerks: zod_1.z.array(packagePerkSchema).optional(),
    faqs: zod_1.z.array(faqPresetSchema).optional(),
    participationSteps: zod_1.z.array(stepPresetSchema).optional(),
});
async function bootstrapPresetsFromDb() {
    const poojas = await database_1.prisma.poojas.findMany({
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
    const benefitMap = new Map();
    const includedMap = new Map();
    const pkgMap = new Map();
    for (const p of poojas) {
        if (Array.isArray(p.why_perform_items)) {
            for (const raw of p.why_perform_items) {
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
            for (const raw of p.included_items) {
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
exports.adminPoojaPresetsRoutes = (0, express_1.Router)();
exports.adminPoojaPresetsRoutes.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('poojas'));
/**
 * GET /api/v1/admin/poojas/presets
 * Returns reusable Benefits, Included Samagri items, Package Tier Templates, Global FAQs, and Participation Steps.
 */
exports.adminPoojaPresetsRoutes.get('/', (0, auth_middleware_1.requirePermission)('poojas.read'), async (req, res, next) => {
    try {
        const [settingRow, globalFaqs, globalSteps] = await Promise.all([
            database_1.prisma.platform_settings.findUnique({ where: { key: PRESETS_KEY } }),
            database_1.prisma.pooja_faqs.findMany({
                where: { pooja_id: null, is_active: true },
                orderBy: { sort_order: 'asc' },
            }),
            database_1.prisma.pooja_participation_steps.findMany({
                where: { pooja_id: null, is_active: true },
                orderBy: { step_number: 'asc' },
            }),
        ]);
        let json = settingRow?.value_json ?? null;
        if (!json) {
            json = await bootstrapPresetsFromDb();
            await database_1.prisma.platform_settings.upsert({
                where: { key: PRESETS_KEY },
                update: { value_json: json, updated_by: req.user?.userId ?? null },
                create: {
                    key: PRESETS_KEY,
                    value_json: json,
                    description: 'Reusable Puja Catalog presets (benefits, included items, package templates)',
                    updated_by: req.user?.userId ?? null,
                },
            });
        }
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            benefits: Array.isArray(json.benefits) && json.benefits.length > 0
                ? json.benefits
                : DEFAULT_BENEFITS,
            includedItems: Array.isArray(json.includedItems) ? json.includedItems : [],
            packageTemplates: Array.isArray(json.packageTemplates) ? json.packageTemplates : [],
            packagePerks: Array.isArray(json.packagePerks) && json.packagePerks.length > 0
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
        }, 'Puja presets retrieved successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
/**
 * PUT /api/v1/admin/poojas/presets
 * Updates reusable Benefits, Included Items, Package Templates, Global FAQs, and Participation Steps.
 */
exports.adminPoojaPresetsRoutes.put('/', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: updatePresetsBodySchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const existing = await database_1.prisma.platform_settings.findUnique({ where: { key: PRESETS_KEY } });
        const prevJson = existing?.value_json ?? {};
        const nextJson = {
            benefits: body.benefits ?? prevJson.benefits ?? [],
            includedItems: body.includedItems ?? prevJson.includedItems ?? [],
            packageTemplates: body.packageTemplates ?? prevJson.packageTemplates ?? [],
            packagePerks: body.packagePerks ?? prevJson.packagePerks ?? DEFAULT_PACKAGE_PERKS,
        };
        await database_1.prisma.$transaction(async (tx) => {
            await tx.platform_settings.upsert({
                where: { key: PRESETS_KEY },
                update: {
                    value_json: nextJson,
                    updated_by: req.user?.userId ?? null,
                    updated_at: new Date(),
                },
                create: {
                    key: PRESETS_KEY,
                    value_json: nextJson,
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
            database_1.prisma.pooja_faqs.findMany({
                where: { pooja_id: null, is_active: true },
                orderBy: { sort_order: 'asc' },
            }),
            database_1.prisma.pooja_participation_steps.findMany({
                where: { pooja_id: null, is_active: true },
                orderBy: { step_number: 'asc' },
            }),
        ]);
        res.status(200).json((0, api_response_1.createSuccessResponse)({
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
        }, 'Puja presets updated successfully', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
