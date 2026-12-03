import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
const secret = () => randomBytes(32).toString('base64url');
try {
  const env = readFileSync('.env.example', 'utf8')
    .replace(/^JWT_SECRET=$/m, 'JWT_SECRET=' + secret())
    .replace(/^ADMIN_PASSWORD=$/m, 'ADMIN_PASSWORD=' + secret());
  writeFileSync('.env', env, { flag: 'wx', mode: 0o600 });
  console.log(
    'Created .env with a unique owner password and session secret. Your login is owner. Find ADMIN_PASSWORD in .env.',
  );
} catch (err) {
  if (err.code !== 'EEXIST') throw err;
  console.log('The existing .env file is already configured.');
}
