import { URL } from 'node:url';
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';

const keys = [
  'MONGO_ROOT_PASSWORD',
  'NOTES_DB_PASSWORD',
  'SESSION_SECRET',
  'SONAR_DB_PASSWORD',
];
const values = keys.map((key) => key + '=' + randomBytes(32).toString('hex'));
writeFileSync(new URL('../.env', import.meta.url), values.join('\n') + '\n', {
  flag: 'wx',
  mode: 0o600,
});
