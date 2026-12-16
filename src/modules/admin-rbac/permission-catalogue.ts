export interface PermissionDefinition {
  key: string;
  module: string;
  label: string;
  description: string;
  isSensitive?: boolean;
}

export const ADMIN_PERMISSION_CATALOGUE: readonly PermissionDefinition[] = [
  // RBAC & Admin Staff
  { key: 'rbac.permissions.read', module: 'rbac', label: 'View Permission Catalogue', description: 'List available admin permission keys' },
  { key: 'rbac.groups.read', module: 'rbac', label: 'View Admin Groups', description: 'List and inspect admin permission groups' },
  { key: 'rbac.groups.create', module: 'rbac', label: 'Create Admin Groups', description: 'Create new admin permission groups' },
  { key: 'rbac.groups.update', module: 'rbac', label: 'Edit Admin Groups & Permissions', description: 'Update admin groups and assign permission keys' },
  { key: 'rbac.groups.delete', module: 'rbac', label: 'Delete Admin Groups', description: 'Delete non-system admin groups without members' },
  { key: 'rbac.users.read', module: 'rbac', label: 'View Admin Staff', description: 'List and inspect admin staff accounts and sessions' },
  { key: 'rbac.users.create', module: 'rbac', label: 'Create Admin Staff', description: 'Provision new admin staff accounts' },
  { key: 'rbac.users.update', module: 'rbac', label: 'Update / Deactivate Admin Staff', description: 'Edit admin staff profile or active status' },
  { key: 'rbac.users.assign_groups', module: 'rbac', label: 'Assign Admin Staff Groups', description: 'Assign or remove group memberships for admin staff' },
  { key: 'rbac.users.reset_password', module: 'rbac', label: 'Reset Admin Staff Password', description: 'Reset another admin staff member password and revoke sessions', isSensitive: true },

  // Immutable Audit Logs
  { key: 'audit_logs.read.all', module: 'audit_logs', label: 'View All Audit Logs', description: 'Search and inspect immutable audit logs across all modules', isSensitive: true },
  { key: 'audit_logs.read.scoped', module: 'audit_logs', label: 'View Scoped Audit Logs', description: 'Search audit logs restricted to modules the admin holds permissions in' },
  { key: 'audit_logs.export', module: 'audit_logs', label: 'Export Audit Logs', description: 'Stream CSV export of permitted audit logs', isSensitive: true },

  // Astrologers, Onboarding, KYC & Live Presence
  { key: 'astrologers.read', module: 'astrologers', label: 'View Astrologers', description: 'List and inspect astrologer applications and profiles' },
  { key: 'astrologers.review', module: 'astrologers', label: 'Review & Shortlist Onboarding', description: 'Request changes, shortlist, evaluate, and complete evaluation' },
  { key: 'astrologers.approve', module: 'astrologers', label: 'Approve / Reject Astrologers', description: 'Approve or reject astrologer onboarding applications' },
  { key: 'astrologers.suspend', module: 'astrologers', label: 'Suspend / Reactivate Astrologers', description: 'Suspend or reactivate astrologers and revoke partner sessions' },
  { key: 'astrologers.edit', module: 'astrologers', label: 'Edit Post-Approval Astrologer Profile', description: 'Edit post-approval astrologer commission, flags, and notes' },
  { key: 'kyc.read', module: 'kyc', label: 'View Masked KYC & Bank Info', description: 'View astrologer KYC submission status and masked identifiers' },
  { key: 'kyc.view_unmasked', module: 'kyc', label: 'View Unmasked KYC Docs & Bank', description: 'Generate signed URLs and inspect unmasked PII/bank details (audited)', isSensitive: true },
  { key: 'kyc.verify', module: 'kyc', label: 'Verify KYC, Documents & Go-Live', description: 'Verify/reject KYC documents and approve astrologer go-live' },
  { key: 'presence.read', module: 'astrologers', label: 'Monitor Live Presence', description: 'View real-time astrologer online/busy presence and analytics' },
  { key: 'presence.override', module: 'astrologers', label: 'Override Astrologer Presence', description: 'Force astrologer offline or override availability' },

  // Pricing & Offers
  { key: 'pricing.read', module: 'pricing', label: 'View Pricing Queue & History', description: 'Inspect astrologer pricing requests and audit history' },
  { key: 'pricing.approve', module: 'pricing', label: 'Approve / Reject Pricing Requests', description: 'Maker-checker approval or rejection of promotional rates' },

  // Pujas & Bookings
  { key: 'poojas.read', module: 'poojas', label: 'View Puja Catalogue', description: 'List and inspect poojas, packages, addons, and slots' },
  { key: 'poojas.manage', module: 'poojas', label: 'Manage Puja Catalogue', description: 'Create, edit, publish, and manage poojas, packages, addons, and slots' },
  { key: 'pooja_bookings.read', module: 'pooja_bookings', label: 'View Puja Bookings', description: 'List and inspect pooja bookings and audit logs' },
  { key: 'pooja_bookings.manage', module: 'pooja_bookings', label: 'Fulfill Puja Bookings', description: 'Assign priests, update booking status, and set live stream URLs' },
  { key: 'pooja_bookings.refund', module: 'pooja_bookings', label: 'Initiate Puja Booking Refund', description: 'Initiate audited booking refund via Refund Engine', isSensitive: true },

  // Finance: Wallets, Refunds, Payouts (Read-Only in v1)
  { key: 'wallets.read', module: 'wallets', label: 'View Wallets & Transactions', description: 'Search customer wallets, transactions, and financial reports' },
  { key: 'wallets.credit', module: 'wallets', label: 'Manual Wallet Credit', description: 'Issue audited manual wallet credit adjustments', isSensitive: true },
  { key: 'wallets.debit', module: 'wallets', label: 'Manual Wallet Debit', description: 'Issue audited manual wallet debit adjustments', isSensitive: true },
  { key: 'wallets.block', module: 'wallets', label: 'Block / Unblock Wallets', description: 'Block or unblock customer wallets' },
  { key: 'wallets.refunds.review', module: 'wallets', label: 'Review Wallet Refund Requests', description: 'Approve or reject customer wallet refund requests', isSensitive: true },
  { key: 'wallets.reconciliation.read', module: 'wallets', label: 'View Ledger Reconciliation', description: 'Run and inspect wallet ledger reconciliation reports' },
  { key: 'refunds.read', module: 'refunds', label: 'View Booking Refunds & Config', description: 'List booking refund requests and refund configuration' },
  { key: 'refunds.approve', module: 'refunds', label: 'Approve / Reject / Retry / Settle Refunds', description: 'Execute booking refund approvals, retries, rejections, and manual settlement', isSensitive: true },
  { key: 'refunds.config.update', module: 'refunds', label: 'Update Refund Policy Configuration', description: 'Modify bank/wallet refund thresholds and split policies', isSensitive: true },
  { key: 'payouts.read', module: 'payouts', label: 'View Astrologer Withdrawals (Read-Only)', description: 'Inspect real withdrawal requests and balances from DB (no execution in v1)' },

  // Executive Dashboard & Platform Ops (seeded early for P3–P6)
  { key: 'dashboard.read', module: 'dashboard', label: 'View Executive Dashboard', description: 'View dashboard overview, revenue metrics, and pending queues' },
  { key: 'customers.read', module: 'customers', label: 'View Customer Directory', description: 'Search and inspect customer profiles and activity' },
  { key: 'customers.block', module: 'customers', label: 'Block / Unblock Customers', description: 'Suspend, block, or unblock customer accounts' },
  { key: 'consultations.read', module: 'consultations', label: 'View Consultations', description: 'List and inspect chat and call consultation logs' },
  { key: 'tickets.read', module: 'tickets', label: 'View Support Tickets', description: 'List and inspect customer and partner support tickets' },
  { key: 'tickets.manage', module: 'tickets', label: 'Reply & Resolve Support Tickets', description: 'Assign, reply, add internal notes, and resolve support tickets' },
  { key: 'reviews.read', module: 'reviews', label: 'View All Reviews', description: 'List astrologer and pooja reviews across all moderation statuses' },
  { key: 'reviews.moderate', module: 'reviews', label: 'Moderate Reviews', description: 'Approve, hide, reject, or delete reviews' },
  { key: 'settings.read', module: 'settings', label: 'View Platform Settings', description: 'Inspect global finance and platform settings' },
  { key: 'settings.update', module: 'settings', label: 'Update Platform Settings', description: 'Modify global commission, TDS, and finance configuration', isSensitive: true },
] as const;

export const ALL_PERMISSION_KEYS = ADMIN_PERMISSION_CATALOGUE.map((p) => p.key);

export interface DefaultGroupSeed {
  slug: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionKeys: string[];
  mapsFromLegacyRoles: string[];
}

export const DEFAULT_ADMIN_GROUPS: readonly DefaultGroupSeed[] = [
  {
    slug: 'super-admins',
    name: 'Super Admins',
    description: 'Full platform control across all modules, RBAC, finance, and audit logs.',
    isSystem: true,
    permissionKeys: ALL_PERMISSION_KEYS,
    mapsFromLegacyRoles: ['SUPER_ADMIN', 'ADMIN'],
  },
  {
    slug: 'partner-kyc-ops',
    name: 'Partner & KYC Operations',
    description: 'Astrologer onboarding, interviews, KYC verification, presence overrides, and consultations.',
    isSystem: false,
    permissionKeys: [
      'dashboard.read',
      'astrologers.read',
      'astrologers.review',
      'astrologers.approve',
      'astrologers.suspend',
      'astrologers.edit',
      'kyc.read',
      'kyc.view_unmasked',
      'kyc.verify',
      'presence.read',
      'presence.override',
      'consultations.read',
      'audit_logs.read.scoped',
    ],
    mapsFromLegacyRoles: ['OPERATIONS_MANAGER', 'PARTNER_MANAGER'],
  },
  {
    slug: 'puja-operations',
    name: 'Puja Operations',
    description: 'Puja catalogue, slots, priests directory, and booking fulfillment.',
    isSystem: false,
    permissionKeys: [
      'dashboard.read',
      'poojas.read',
      'poojas.manage',
      'pooja_bookings.read',
      'pooja_bookings.manage',
      'audit_logs.read.scoped',
    ],
    mapsFromLegacyRoles: ['PRIEST_COORDINATOR'],
  },
  {
    slug: 'finance-pricing',
    name: 'Finance & Pricing',
    description: 'Customer wallets, refunds, pricing maker-checker approvals, payouts view, and reconciliation.',
    isSystem: false,
    permissionKeys: [
      'dashboard.read',
      'wallets.read',
      'wallets.credit',
      'wallets.debit',
      'wallets.block',
      'wallets.refunds.review',
      'wallets.reconciliation.read',
      'refunds.read',
      'refunds.approve',
      'refunds.config.update',
      'pooja_bookings.refund',
      'payouts.read',
      'pricing.read',
      'pricing.approve',
      'settings.read',
      'audit_logs.read.scoped',
    ],
    mapsFromLegacyRoles: ['FINANCE_ADMIN', 'PRICING_ADMIN'],
  },
  {
    slug: 'support-moderation',
    name: 'Support & Moderation',
    description: 'Customer lookup/blocking, support tickets, consultation inspection, and review moderation.',
    isSystem: false,
    permissionKeys: [
      'dashboard.read',
      'customers.read',
      'customers.block',
      'consultations.read',
      'tickets.read',
      'tickets.manage',
      'reviews.read',
      'reviews.moderate',
      'audit_logs.read.scoped',
    ],
    mapsFromLegacyRoles: ['SUPPORT_EXECUTIVE', 'CONTENT_MODERATOR', 'QUALITY_ANALYST'],
  },
  {
    slug: 'compliance-auditors',
    name: 'Compliance & Auditors',
    description: 'Read-only access to financial reports, payouts, reconciliation, and full audit logs.',
    isSystem: false,
    permissionKeys: [
      'dashboard.read',
      'wallets.read',
      'wallets.reconciliation.read',
      'refunds.read',
      'payouts.read',
      'pricing.read',
      'audit_logs.read.all',
      'audit_logs.export',
    ],
    mapsFromLegacyRoles: ['AUDITOR', 'FINANCE_VIEWER', 'MARKETING_ADMIN'],
  },
];
