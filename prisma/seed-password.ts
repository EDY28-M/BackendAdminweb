import 'dotenv/config';

function readSeedPassword(): string {
  const value = process.env.SEED_PASSWORD;
  if (!value) {
    throw new Error('Set SEED_PASSWORD in BackendAdminweb/.env before seeding');
  }
  return value;
}

/** Password for seeded accounts; it lives only in the git-ignored `.env`. */
export const SEED_PASSWORD = readSeedPassword();
