import { z } from 'zod';
import { prisma } from '../../config/database';
import { BadRequestError, NotFoundError } from '../../common/errors/app-error';
import { adminAuditService } from '../audit/admin-audit.service';
import { AdminAuditActorContext } from '../admin-customers/admin-customers.service';

const POLICY_PREFIX = 'policy:';

export const upsertPolicySchema = z.object({
  title: z.string().trim().min(2, 'Title is required').max(200),
  content: z.string().trim().min(10, 'Policy content must be at least 10 characters'),
  format: z.enum(['MARKDOWN', 'HTML', 'PLAIN']).default('MARKDOWN'),
  version: z.string().trim().min(1).max(30).default('1.0'),
  effectiveDate: z.string().trim().max(30).optional().nullable(),
  isPublished: z.boolean().default(true),
  audience: z.enum(['ALL', 'CUSTOMER', 'ASTROLOGER']).default('ALL'),
});

export interface PolicyRecord {
  slug: string;
  title: string;
  content: string;
  format: 'MARKDOWN' | 'HTML' | 'PLAIN';
  version: string;
  effectiveDate: string | null;
  isPublished: boolean;
  audience: 'ALL' | 'CUSTOMER' | 'ASTROLOGER';
  updatedAt: string;
}

function normalizeSlug(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9-]+/g, '-')
    .replace(/^-+|-+$/g, '');
  if (!clean || clean.length < 2) {
    throw new BadRequestError('Invalid policy slug', 'INVALID_POLICY_SLUG');
  }
  return clean;
}

function mapSettingRow(row: { key: string; value_json: unknown; updated_at: Date }): PolicyRecord {
  const slug = row.key.slice(POLICY_PREFIX.length);
  const val = (row.value_json ?? {}) as Record<string, unknown>;
  return {
    slug,
    title: String(val.title ?? slug),
    content: String(val.content ?? ''),
    format:
      val.format === 'HTML' || val.format === 'PLAIN' ? val.format : 'MARKDOWN',
    version: String(val.version ?? '1.0'),
    effectiveDate: val.effectiveDate ? String(val.effectiveDate) : null,
    isPublished: val.isPublished !== false,
    audience:
      val.audience === 'CUSTOMER' || val.audience === 'ASTROLOGER' ? val.audience : 'ALL',
    updatedAt: row.updated_at.toISOString(),
  };
}

export class PoliciesService {
  async listPublicPolicies(audience?: string): Promise<PolicyRecord[]> {
    const rows = await prisma.platform_settings.findMany({
      where: { key: { startsWith: POLICY_PREFIX } },
      orderBy: { key: 'asc' },
    });
    return rows
      .map(mapSettingRow)
      .filter((p) => p.isPublished)
      .filter((p) => !audience || p.audience === 'ALL' || p.audience === audience.toUpperCase());
  }

  async getPublicPolicyBySlug(rawSlug: string): Promise<PolicyRecord> {
    const slug = normalizeSlug(rawSlug);
    const row = await prisma.platform_settings.findUnique({
      where: { key: `${POLICY_PREFIX}${slug}` },
    });
    if (!row) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }
    const policy = mapSettingRow(row);
    if (!policy.isPublished) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }
    return policy;
  }

  async listAdminPolicies(): Promise<PolicyRecord[]> {
    const rows = await prisma.platform_settings.findMany({
      where: { key: { startsWith: POLICY_PREFIX } },
      orderBy: { key: 'asc' },
    });
    return rows.map(mapSettingRow);
  }

  async upsertAdminPolicy(
    rawSlug: string,
    body: z.infer<typeof upsertPolicySchema>,
    actor: AdminAuditActorContext
  ): Promise<PolicyRecord> {
    const slug = normalizeSlug(rawSlug);
    const key = `${POLICY_PREFIX}${slug}`;
    const existing = await prisma.platform_settings.findUnique({ where: { key } });

    const payload = {
      title: body.title,
      content: body.content,
      format: body.format,
      version: body.version,
      effectiveDate: body.effectiveDate ?? null,
      isPublished: body.isPublished,
      audience: body.audience,
    };

    const saved = await prisma.platform_settings.upsert({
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

    await adminAuditService.record(actor, {
      module: 'policies',
      action: existing ? 'policies.updated' : 'policies.created',
      entityType: 'POLICY',
      entityId: slug,
      before: existing ? existing.value_json : undefined,
      after: payload,
    });

    return mapSettingRow(saved);
  }

  async deleteAdminPolicy(rawSlug: string, actor: AdminAuditActorContext) {
    const slug = normalizeSlug(rawSlug);
    const key = `${POLICY_PREFIX}${slug}`;
    const existing = await prisma.platform_settings.findUnique({ where: { key } });
    if (!existing) {
      throw new NotFoundError('Policy not found', 'POLICY_NOT_FOUND');
    }

    await prisma.platform_settings.delete({ where: { key } });

    await adminAuditService.record(actor, {
      module: 'policies',
      action: 'policies.deleted',
      entityType: 'POLICY',
      entityId: slug,
      before: existing.value_json,
    });

    return { slug, deleted: true };
  }
}

export const policiesService = new PoliciesService();
