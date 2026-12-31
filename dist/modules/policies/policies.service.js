"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.policiesService = exports.PoliciesService = exports.upsertPolicySchema = void 0;
const zod_1 = require("zod");
const database_1 = require("../../config/database");
const app_error_1 = require("../../common/errors/app-error");
const admin_audit_service_1 = require("../audit/admin-audit.service");
const POLICY_PREFIX = 'policy:';
exports.upsertPolicySchema = zod_1.z.object({
    title: zod_1.z.string().trim().min(2, 'Title is required').max(200),
    content: zod_1.z.string().trim().min(10, 'Policy content must be at least 10 characters'),
    format: zod_1.z.enum(['MARKDOWN', 'HTML', 'PLAIN']).default('MARKDOWN'),
    version: zod_1.z.string().trim().min(1).max(30).default('1.0'),
    effectiveDate: zod_1.z.string().trim().max(30).optional().nullable(),
    isPublished: zod_1.z.boolean().default(true),
    audience: zod_1.z.enum(['ALL', 'CUSTOMER', 'ASTROLOGER']).default('ALL'),
});
function normalizeSlug(raw) {
    const clean = raw
        .trim()
        .toLowerCase()
        .replace(/[^a-z0-9-]+/g, '-')
        .replace(/^-+|-+$/g, '');
    if (!clean || clean.length < 2) {
        throw new app_error_1.BadRequestError('Invalid policy slug', 'INVALID_POLICY_SLUG');
    }
    return clean;
}
function mapSettingRow(row) {
    const slug = row.key.slice(POLICY_PREFIX.length);
    const val = (row.value_json ?? {});
    return {
        slug,
        title: String(val.title ?? slug),
        content: String(val.content ?? ''),
        format: val.format === 'HTML' || val.format === 'PLAIN' ? val.format : 'MARKDOWN',
        version: String(val.version ?? '1.0'),
        effectiveDate: val.effectiveDate ? String(val.effectiveDate) : null,
        isPublished: val.isPublished !== false,
        audience: val.audience === 'CUSTOMER' || val.audience === 'ASTROLOGER' ? val.audience : 'ALL',
        updatedAt: row.updated_at.toISOString(),
    };
}
class PoliciesService {
    async listPublicPolicies(audience) {
        const rows = await database_1.prisma.platform_settings.findMany({
            where: { key: { startsWith: POLICY_PREFIX } },
            orderBy: { key: 'asc' },
        });
        return rows
            .map(mapSettingRow)
            .filter((p) => p.isPublished)
            .filter((p) => !audience || p.audience === 'ALL' || p.audience === audience.toUpperCase());
    }
    async getPublicPolicyBySlug(rawSlug) {
        const slug = normalizeSlug(rawSlug);
        const row = await database_1.prisma.platform_settings.findUnique({
            where: { key: `${POLICY_PREFIX}${slug}` },
        });
        if (!row) {
            throw new app_error_1.NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
        }
        const policy = mapSettingRow(row);
        if (!policy.isPublished) {
            throw new app_error_1.NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
        }
        return policy;
    }
    async listAdminPolicies() {
        const rows = await database_1.prisma.platform_settings.findMany({
            where: { key: { startsWith: POLICY_PREFIX } },
            orderBy: { key: 'asc' },
        });
        return rows.map(mapSettingRow);
    }
    async upsertAdminPolicy(rawSlug, body, actor) {
        const slug = normalizeSlug(rawSlug);
        const key = `${POLICY_PREFIX}${slug}`;
        const existing = await database_1.prisma.platform_settings.findUnique({ where: { key } });
        const payload = {
            title: body.title,
            content: body.content,
            format: body.format,
            version: body.version,
            effectiveDate: body.effectiveDate ?? null,
            isPublished: body.isPublished,
            audience: body.audience,
        };
        const saved = await database_1.prisma.platform_settings.upsert({
            where: { key },
            create: {
                key,
                value_json: payload,
                description: `Legal / Policy document: ${body.title}`,
                updated_by: actor.adminUserId ?? null,
            },
            update: {
                value_json: payload,
                description: `Legal / Policy document: ${body.title}`,
                updated_by: actor.adminUserId ?? null,
                updated_at: new Date(),
            },
        });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'policies',
            action: existing ? 'policies.updated' : 'policies.created',
            entityType: 'POLICY',
            entityId: slug,
            before: existing ? existing.value_json : undefined,
            after: payload,
        });
        return mapSettingRow(saved);
    }
    async deleteAdminPolicy(rawSlug, actor) {
        const slug = normalizeSlug(rawSlug);
        const key = `${POLICY_PREFIX}${slug}`;
        const existing = await database_1.prisma.platform_settings.findUnique({ where: { key } });
        if (!existing) {
            throw new app_error_1.NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
        }
        await database_1.prisma.platform_settings.delete({ where: { key } });
        await admin_audit_service_1.adminAuditService.record(actor, {
            module: 'policies',
            action: 'policies.deleted',
            entityType: 'POLICY',
            entityId: slug,
            before: existing.value_json,
        });
        return { slug, deleted: true };
    }
}
exports.PoliciesService = PoliciesService;
exports.policiesService = new PoliciesService();
