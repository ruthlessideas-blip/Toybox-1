// Puts the app online: npm run deploy
// The first run also needs .deploy-secrets.json with {"CREATE_PASSWORD": "..."}; delete it afterwards.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

const SECRETS = '.deploy-secrets.json';

function cf(args, capture = false) {
  const result = spawnSync('npx', ['cf', ...args], { encoding: 'utf8', stdio: ['inherit', capture ? 'pipe' : 'inherit', 'inherit'] });
  if (result.status !== 0) process.exit(result.status ?? 1);
  return result.stdout;
}

const databaseId = () => JSON.parse(cf(['d1', 'list', '--name', 'tripdeck'], true)).find((d) => d.name === 'tripdeck')?.uuid;
const migrate = (id) => cf(['d1', 'migrations', 'apply', id]);

// Existing database: upgrade it before the code that expects the new tables.
// First deploy: the database does not exist until the deploy creates it.
const existing = databaseId();
if (existing) migrate(existing);
cf(['deploy', ...(existsSync(SECRETS) ? ['--secrets-file', SECRETS] : [])]);
if (!existing) migrate(databaseId());
