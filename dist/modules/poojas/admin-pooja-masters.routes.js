"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.adminPriestRoutes = exports.adminPoojaCategoryRoutes = void 0;
const express_1 = require("express");
const zod_1 = require("zod");
const database_1 = require("../../config/database");
const auth_middleware_1 = require("../../common/middleware/auth.middleware");
const admin_audit_middleware_1 = require("../../common/middleware/admin-audit.middleware");
const validate_1 = require("../../common/middleware/validate");
const api_response_1 = require("../../common/types/api-response");
const app_error_1 = require("../../common/errors/app-error");
const categoryBodySchema = zod_1.z.object({
    name: zod_1.z.string().min(2).max(100),
    code: zod_1.z.string().min(2).max(50).optional(),
    description: zod_1.z.string().max(1000).nullable().optional(),
    imageUrl: zod_1.z.string().url().max(500).nullable().optional(),
    sortOrder: zod_1.z.number().int().min(0).optional(),
    isActive: zod_1.z.boolean().optional(),
});
const categoryStatusSchema = zod_1.z.object({
    isActive: zod_1.z.boolean(),
});
const priestBodySchema = zod_1.z.object({
    name: zod_1.z.string().min(2).max(150),
    phone: zod_1.z.string().min(6).max(20).nullable().optional(),
    email: zod_1.z.string().email().max(100).nullable().optional(),
    qualification: zod_1.z.string().max(200).nullable().optional(),
    templeAffiliation: zod_1.z.string().max(200).nullable().optional(),
    city: zod_1.z.string().max(120).nullable().optional(),
    experienceYears: zod_1.z.number().int().min(0).max(100).optional(),
    isVerified: zod_1.z.boolean().optional(),
    isActive: zod_1.z.boolean().optional(),
});
const priestStatusSchema = zod_1.z.object({
    isActive: zod_1.z.boolean().optional(),
    isVerified: zod_1.z.boolean().optional(),
});
// 1. Puja Categories Router (/api/v1/admin/pooja-categories)
exports.adminPoojaCategoryRoutes = (0, express_1.Router)();
exports.adminPoojaCategoryRoutes.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('poojas'));
exports.adminPoojaCategoryRoutes.get('/', (0, auth_middleware_1.requirePermission)('poojas.read'), async (req, res, next) => {
    try {
        const rows = await database_1.prisma.pooja_categories.findMany({
            orderBy: [{ sort_order: 'asc' }, { category_id: 'asc' }],
            include: { _count: { select: { poojas: true } } },
        });
        const items = rows.map((c) => ({
            categoryId: String(c.category_id),
            name: c.name,
            code: c.code,
            slug: c.code.toLowerCase().replace(/_/g, '-'),
            description: c.description,
            imageUrl: c.image_url,
            sortOrder: c.sort_order ?? 0,
            isActive: c.is_active ?? true,
            poojasCount: c._count.poojas,
            createdAt: c.created_at,
        }));
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items, total: items.length }, 'Puja categories retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPoojaCategoryRoutes.post('/', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: categoryBodySchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const code = (body.code || body.name)
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]+/g, '_')
            .replace(/^_+|_+$/g, '');
        const created = await database_1.prisma.pooja_categories.create({
            data: {
                name: body.name.trim(),
                code,
                description: body.description ?? null,
                image_url: body.imageUrl ?? null,
                sort_order: body.sortOrder ?? 0,
                is_active: body.isActive ?? true,
            },
        });
        res.status(201).json((0, api_response_1.createSuccessResponse)({
            categoryId: String(created.category_id),
            name: created.name,
            code: created.code,
            slug: created.code.toLowerCase().replace(/_/g, '-'),
            isActive: created.is_active ?? true,
        }, 'Puja category created', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPoojaCategoryRoutes.put('/:categoryId', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: categoryBodySchema.partial() }), async (req, res, next) => {
    try {
        const categoryId = parseInt(req.params.categoryId, 10);
        const existing = await database_1.prisma.pooja_categories.findUnique({ where: { category_id: categoryId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Puja category not found', 'CATEGORY_NOT_FOUND');
        const body = req.body;
        const updated = await database_1.prisma.pooja_categories.update({
            where: { category_id: categoryId },
            data: {
                ...(body.name !== undefined ? { name: body.name.trim() } : {}),
                ...(body.code !== undefined ? { code: body.code.trim().toUpperCase() } : {}),
                ...(body.description !== undefined ? { description: body.description } : {}),
                ...(body.imageUrl !== undefined ? { image_url: body.imageUrl } : {}),
                ...(body.sortOrder !== undefined ? { sort_order: body.sortOrder } : {}),
                ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
            },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            categoryId: String(updated.category_id),
            name: updated.name,
            code: updated.code,
            isActive: updated.is_active ?? true,
        }, 'Puja category updated', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPoojaCategoryRoutes.patch('/:categoryId/status', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: categoryStatusSchema }), async (req, res, next) => {
    try {
        const categoryId = parseInt(req.params.categoryId, 10);
        const existing = await database_1.prisma.pooja_categories.findUnique({ where: { category_id: categoryId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Puja category not found', 'CATEGORY_NOT_FOUND');
        const updated = await database_1.prisma.pooja_categories.update({
            where: { category_id: categoryId },
            data: { is_active: req.body.isActive },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({ categoryId: String(updated.category_id), isActive: updated.is_active ?? true }, 'Puja category status updated', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
// 2. Priests Directory Router (/api/v1/admin/priests)
exports.adminPriestRoutes = (0, express_1.Router)();
exports.adminPriestRoutes.use(auth_middleware_1.authenticateAdmin, (0, admin_audit_middleware_1.auditAdminWrites)('poojas'));
exports.adminPriestRoutes.get('/', (0, auth_middleware_1.requirePermission)('poojas.read'), async (req, res, next) => {
    try {
        const search = typeof req.query.search === 'string' ? req.query.search.trim() : '';
        const where = search
            ? {
                OR: [
                    { name: { contains: search, mode: 'insensitive' } },
                    { phone: { contains: search } },
                    { city: { contains: search, mode: 'insensitive' } },
                    { temple_affiliation: { contains: search, mode: 'insensitive' } },
                ],
            }
            : undefined;
        const rows = await database_1.prisma.priests.findMany({
            where,
            orderBy: { created_at: 'desc' },
        });
        const items = rows.map((p) => ({
            priestId: p.priest_id,
            fullName: p.name,
            mobileNo: p.phone ?? '—',
            email: p.email ?? null,
            qualification: p.qualification ?? null,
            templeAffiliation: p.temple_affiliation ?? null,
            city: p.city ?? null,
            experienceYears: p.experience_years ?? 0,
            totalPujasPerformed: p.total_pujas_performed ?? 0,
            rating: Number(p.rating ?? 5),
            isVerified: p.is_verified ?? true,
            isActive: p.is_active ?? true,
        }));
        res.status(200).json((0, api_response_1.createSuccessResponse)({ items, total: items.length }, 'Priests directory retrieved', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPriestRoutes.post('/', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: priestBodySchema }), async (req, res, next) => {
    try {
        const body = req.body;
        const created = await database_1.prisma.priests.create({
            data: {
                name: body.name.trim(),
                phone: body.phone ?? null,
                email: body.email ?? null,
                qualification: body.qualification ?? null,
                temple_affiliation: body.templeAffiliation ?? null,
                city: body.city ?? null,
                experience_years: body.experienceYears ?? 5,
                is_verified: body.isVerified ?? true,
                is_active: body.isActive ?? true,
            },
        });
        res.status(201).json((0, api_response_1.createSuccessResponse)({
            priestId: created.priest_id,
            fullName: created.name,
            mobileNo: created.phone ?? '—',
            isVerified: created.is_verified ?? true,
            isActive: created.is_active ?? true,
        }, 'Priest created', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPriestRoutes.put('/:priestId', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: priestBodySchema.partial() }), async (req, res, next) => {
    try {
        const priestId = req.params.priestId;
        const existing = await database_1.prisma.priests.findUnique({ where: { priest_id: priestId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');
        const body = req.body;
        const updated = await database_1.prisma.priests.update({
            where: { priest_id: priestId },
            data: {
                ...(body.name !== undefined ? { name: body.name.trim() } : {}),
                ...(body.phone !== undefined ? { phone: body.phone } : {}),
                ...(body.email !== undefined ? { email: body.email } : {}),
                ...(body.qualification !== undefined ? { qualification: body.qualification } : {}),
                ...(body.templeAffiliation !== undefined
                    ? { temple_affiliation: body.templeAffiliation }
                    : {}),
                ...(body.city !== undefined ? { city: body.city } : {}),
                ...(body.experienceYears !== undefined
                    ? { experience_years: body.experienceYears }
                    : {}),
                ...(body.isVerified !== undefined ? { is_verified: body.isVerified } : {}),
                ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
            },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            priestId: updated.priest_id,
            fullName: updated.name,
            isVerified: updated.is_verified ?? true,
            isActive: updated.is_active ?? true,
        }, 'Priest updated', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
exports.adminPriestRoutes.patch('/:priestId/status', (0, auth_middleware_1.requirePermission)('poojas.manage'), (0, validate_1.validate)({ body: priestStatusSchema }), async (req, res, next) => {
    try {
        const priestId = req.params.priestId;
        const existing = await database_1.prisma.priests.findUnique({ where: { priest_id: priestId } });
        if (!existing)
            throw new app_error_1.NotFoundError('Priest not found', 'PRIEST_NOT_FOUND');
        const body = req.body;
        const updated = await database_1.prisma.priests.update({
            where: { priest_id: priestId },
            data: {
                ...(body.isActive !== undefined ? { is_active: body.isActive } : {}),
                ...(body.isVerified !== undefined ? { is_verified: body.isVerified } : {}),
            },
        });
        res.status(200).json((0, api_response_1.createSuccessResponse)({
            priestId: updated.priest_id,
            isActive: updated.is_active ?? true,
            isVerified: updated.is_verified ?? true,
        }, 'Priest status updated', req.traceId));
    }
    catch (error) {
        next(error);
    }
});
