/**
 * Runs before every build. The Content-Security-Policy in vercel.json must
 * keep the console locked down, and it must let the console reach its own
 * API.
 *
 * - The production API (environment.production.ts) must be named in
 *   connect-src (requests) and img-src (brand pictures). Move the API
 *   without changing the policy and the deployed console could sign nobody
 *   in, so the build stops instead.
 * - The protections must stay: no inline or eval'd script, no plugins, no
 *   framing, no <base> or form posts elsewhere, and Trusted Types on.
 */
import { readFileSync } from 'node:fs';

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const api = readFileSync('src/environments/environment.production.ts', 'utf8')
  .match(/BASE_URL:\s*'([^']+)'/)?.[1]
  ?.replace(/\/+$/, '');

const policy = (vercel.headers ?? [])
  .flatMap((rule) => rule.headers ?? [])
  .find((header) => header.key.toLowerCase() === 'content-security-policy')?.value;

const problems = [];
if (!api) problems.push('BASE_URL could not be read from src/environments/environment.production.ts.');
if (!policy) problems.push('vercel.json sends no Content-Security-Policy.');

if (api && policy) {
  const directives = new Map(
    policy
      .split(';')
      .map((part) => part.trim().split(/\s+/))
      .filter((words) => words[0])
      .map(([name, ...sources]) => [name, sources]),
  );
  const has = (name, source) => (directives.get(name) ?? []).includes(source);
  const origin = new URL(api).origin;

  if (!has('connect-src', origin)) problems.push(`connect-src does not name the API, ${origin}.`);
  if (!has('img-src', origin)) problems.push(`img-src does not name the API, ${origin} (brand pictures come from it).`);
  if (!has('default-src', "'none'")) problems.push("default-src must be 'none'.");
  const scripts = directives.get('script-src') ?? [];
  if (scripts.join(' ') !== "'self'") problems.push(`script-src must be 'self' alone, not "${scripts.join(' ')}".`);
  for (const [name, source] of [
    ['object-src', "'none'"],
    ['frame-ancestors', "'none'"],
    ['base-uri', "'self'"],
    ['form-action', "'none'"],
    ['require-trusted-types-for', "'script'"],
  ]) {
    if (!has(name, source)) problems.push(`${name} must be ${source}.`);
  }
  if (!directives.has('trusted-types')) problems.push('trusted-types must list the policies the app may create.');
}

if (problems.length) {
  console.error('The Content-Security-Policy in vercel.json needs attention:');
  for (const problem of problems) console.error(`  - ${problem}`);
  process.exit(1);
}
