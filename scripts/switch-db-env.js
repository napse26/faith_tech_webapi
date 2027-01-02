#!/usr/bin/env node
/**
 * Switch faith_tech_webapi/.env between:
 *   - dev         : Supabase PostgreSQL (local development)
 *   - prod        : AWS Mumbai EC2 PostgreSQL (dharma_prod @ 127.0.0.1:5432) + AWS S3
 *   - prod-tunnel : AWS Mumbai EC2 PostgreSQL via SSH tunnel (127.0.0.1:15432) + AWS S3
 *   - status      : Print currently active DB_ENV, database host/name, and storage provider
 *
 * Only updates DB & Storage keys in .env; all other secrets (JWT, OTP, Razorpay, Agora, Firebase) stay untouched.
 * Override connection strings via .env.db-profiles.local (gitignored) if needed.
 */
const fs = require('fs');
const path = require('path');

const rootDir = path.resolve(__dirname, '..');
const envPath = path.join(rootDir, '.env');
const localProfilesPath = path.join(rootDir, '.env.db-profiles.json');

function loadProfiles() {
  if (!fs.existsSync(localProfilesPath)) {
    console.error(
      `Missing ${localProfilesPath}.\n` +
        'Copy .env.db-profiles.example.json to .env.db-profiles.json and fill in your credentials.'
    );
    process.exit(1);
  }
  try {
    return JSON.parse(fs.readFileSync(localProfilesPath, 'utf8'));
  } catch (err) {
    console.error(`Failed to parse ${localProfilesPath}:`, err.message);
    process.exit(1);
  }
}

function maskUrl(raw) {
  if (!raw) return '(unset)';
  return raw.replace(/:\/\/([^:]+):([^@]+)@/, '://$1:****@');
}

function parseEnvMap(content) {
  const map = {};
  for (const line of content.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    map[trimmed.slice(0, idx).trim()] = trimmed.slice(idx + 1).trim();
  }
  return map;
}

function upsertEnvKeys(content, updates) {
  const eol = content.includes('\r\n') ? '\r\n' : '\n';
  const lines = content.split(/\r?\n/);
  const seen = new Set();

  const updatedLines = lines.map((line) => {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) return line;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) return line;
    const key = trimmed.slice(0, idx).trim();
    if (Object.prototype.hasOwnProperty.call(updates, key)) {
      seen.add(key);
      return `${key}=${updates[key]}`;
    }
    return line;
  });

  const missingKeys = Object.keys(updates).filter((k) => !seen.has(k));
  if (missingKeys.length > 0) {
    if (updatedLines.length > 0 && updatedLines[updatedLines.length - 1].trim() !== '') {
      updatedLines.push('');
    }
    updatedLines.push('# Database & Storage Environment Switch');
    for (const k of missingKeys) {
      updatedLines.push(`${k}=${updates[k]}`);
    }
  }

  return updatedLines.join(eol);
}

const arg = (process.argv[2] || 'status').trim().toLowerCase();

if (!fs.existsSync(envPath)) {
  console.error(`.env not found at ${envPath}`);
  process.exit(1);
}

const currentContent = fs.readFileSync(envPath, 'utf8');

if (arg === 'status') {
  const map = parseEnvMap(currentContent);
  console.log('Active faith_tech_webapi environment:');
  console.log(`  DB_ENV           : ${map.DB_ENV || '(unset)'}`);
  console.log(`  NODE_ENV         : ${map.NODE_ENV || '(unset)'}`);
  console.log(`  DATABASE_URL     : ${maskUrl(map.DATABASE_URL)}`);
  console.log(`  STORAGE_PROVIDER : ${map.STORAGE_PROVIDER || '(unset)'}`);
  console.log(`  AWS_REGION       : ${map.AWS_REGION || '(unset)'}`);
  console.log(`  AWS_S3_BUCKET    : ${map.AWS_S3_BUCKET || '(unset)'}`);
  process.exit(0);
}

const profiles = loadProfiles();
if (!profiles[arg]) {
  console.error(`Unknown target "${arg}". Use one of: dev | prod | prod-tunnel | status`);
  process.exit(1);
}

const nextContent = upsertEnvKeys(currentContent, profiles[arg]);
fs.writeFileSync(envPath, nextContent, 'utf8');

const map = parseEnvMap(nextContent);
console.log(`Switched faith_tech_webapi/.env -> ${arg.toUpperCase()}`);
console.log(`  DB_ENV           : ${map.DB_ENV}`);
console.log(`  NODE_ENV         : ${map.NODE_ENV}`);
console.log(`  DATABASE_URL     : ${maskUrl(map.DATABASE_URL)}`);
console.log(`  STORAGE_PROVIDER : ${map.STORAGE_PROVIDER}`);
console.log(`  AWS_S3_BUCKET    : ${map.AWS_S3_BUCKET}`);
if (arg === 'prod-tunnel') {
  console.log(
    '\nReminder: open the SSH tunnel before starting local dev against AWS Postgres:\n' +
      '  ssh -i "D:\\napse\\Dharma-Darshan\\mumbai-region-ppm\\dharma-app-key-pair.pem" -L 15432:127.0.0.1:5432 ubuntu@13.201.210.124'
  );
}
