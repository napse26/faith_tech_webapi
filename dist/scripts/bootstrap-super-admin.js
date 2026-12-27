"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.bootstrapSuperAdmin = bootstrapSuperAdmin;
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const database_1 = require("../config/database");
const admin_password_util_1 = require("../modules/admin-auth/admin-password.util");
/**
 * Idempotent CLI bootstrap for the initial SUPER_ADMIN account.
 * Reads credentials strictly from environment variables (zero hardcoded secrets):
 *   ADMIN_BOOTSTRAP_EMAIL (required)
 *   ADMIN_BOOTSTRAP_PASSWORD (required, min 10 chars)
 *   ADMIN_BOOTSTRAP_MOBILE (optional, defaults to +919999900001)
 *   ADMIN_BOOTSTRAP_NAME (optional, defaults to "Platform Super Admin")
 *   ADMIN_BOOTSTRAP_EMP_CODE (optional, defaults to "EMP-SUPER-001")
 */
async function bootstrapSuperAdmin(input) {
    const email = (input?.email ?? process.env.ADMIN_BOOTSTRAP_EMAIL ?? '').trim().toLowerCase();
    const password = input?.password ?? process.env.ADMIN_BOOTSTRAP_PASSWORD ?? '';
    const mobileNo = (input?.mobileNo ?? process.env.ADMIN_BOOTSTRAP_MOBILE ?? '+919999900001').trim();
    const fullName = (input?.fullName ?? process.env.ADMIN_BOOTSTRAP_NAME ?? 'Platform Super Admin').trim();
    const employeeCode = (input?.employeeCode ?? process.env.ADMIN_BOOTSTRAP_EMP_CODE ?? 'EMP-SUPER-001').trim();
    if (!email || !email.includes('@')) {
        throw new Error('ADMIN_BOOTSTRAP_EMAIL must be a valid email address');
    }
    if (!password || password.length < 10) {
        throw new Error('ADMIN_BOOTSTRAP_PASSWORD must be at least 10 characters');
    }
    const passwordHash = await (0, admin_password_util_1.hashAdminPassword)(password);
    return database_1.prisma.$transaction(async (tx) => {
        const superRole = await tx.roles.upsert({
            where: { role_name: 'SUPER_ADMIN' },
            create: { role_name: 'SUPER_ADMIN' },
            update: {},
        });
        const existingUser = await tx.users.findFirst({
            where: {
                OR: [{ email: { equals: email, mode: 'insensitive' } }, { mobile_no: mobileNo }],
            },
        });
        const user = existingUser
            ? await tx.users.update({
                where: { user_id: existingUser.user_id },
                data: {
                    email,
                    password_hash: passwordHash,
                    full_name: fullName,
                    is_email_verified: true,
                    is_active: true,
                    status: 'ACTIVE',
                    updated_on: new Date(),
                },
            })
            : await tx.users.create({
                data: {
                    mobile_no: mobileNo,
                    email,
                    password_hash: passwordHash,
                    auth_provider: 'LOCAL',
                    is_mobile_verified: true,
                    is_email_verified: true,
                    full_name: fullName,
                    is_active: true,
                    status: 'ACTIVE',
                },
            });
        await tx.admin_details.upsert({
            where: { user_id: user.user_id },
            create: {
                user_id: user.user_id,
                employee_code: employeeCode,
                first_name: fullName.split(' ')[0] || 'Super',
                last_name: fullName.split(' ').slice(1).join(' ') || 'Admin',
                designation: 'Super Administrator',
                department: 'Platform Operations',
                is_super_admin: true,
            },
            update: {
                employee_code: employeeCode,
                is_super_admin: true,
                updated_on: new Date(),
            },
        });
        const existingRoleLink = await tx.user_roles.findFirst({
            where: { user_id: user.user_id, role_id: superRole.role_id },
        });
        if (!existingRoleLink) {
            await tx.user_roles.create({
                data: { user_id: user.user_id, role_id: superRole.role_id },
            });
        }
        return {
            userId: Number(user.user_id),
            email: user.email,
            employeeCode,
            role: 'SUPER_ADMIN',
        };
    });
}
if (require.main === module) {
    bootstrapSuperAdmin()
        .then((res) => {
        console.log('Bootstrapped SUPER_ADMIN:', JSON.stringify(res));
        process.exit(0);
    })
        .catch((err) => {
        console.error('Failed to bootstrap SUPER_ADMIN:', err.message);
        process.exit(1);
    });
}
