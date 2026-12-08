import { execSync } from 'node:child_process';

export default async function () {
  const url = process.env.TEST_DATABASE_URL ?? 'postgresql://tm:tm@localhost:5432/trustmatch_test';
  if (!/_test\b/.test(url)) throw new Error('Refusing to run tests against a non-test database');
  execSync('npx prisma migrate deploy', { env: { ...process.env, DATABASE_URL: url }, stdio: 'pipe' });
}
