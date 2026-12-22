/**
 * Serves the production build with the headers Vercel sends (vercel.json),
 * so the console can be checked under its Content-Security-Policy and
 * Trusted Types before it is deployed.
 *
 *   npm run build
 *   npm run serve:dist -- --port 4501 --api http://localhost:3000
 *
 * --api points the build at another API. The production API's address
 * (environment.production.ts) is replaced in the served scripts and in the
 * policy, and nowhere else.
 *
 * The page is served over plain http, so `upgrade-insecure-requests` is
 * left out of the policy: it would turn the local API's http calls into
 * https ones. Browsers ignore HSTS over http anyway.
 *
 * For local checks only. This is not a production server.
 */
import { createServer } from 'node:http';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback;
};

const PORT = Number(option('port', '4501'));
const API_OVERRIDE = option('api', null)?.replace(/\/+$/, '') ?? null;
const ROOT = resolve('dist/acheva-partner-WEB-UI/browser');

if (!existsSync(join(ROOT, 'index.html'))) {
  console.error('No production build in dist/. Run `npm run build` first.');
  process.exit(1);
}
if (API_OVERRIDE && !/^https?:\/\/[^\s/'";]+$/.test(API_OVERRIDE)) {
  console.error(`--api must be an origin such as http://localhost:3000, not "${API_OVERRIDE}".`);
  process.exit(1);
}

const vercel = JSON.parse(readFileSync('vercel.json', 'utf8'));
const PRODUCTION_API = readFileSync('src/environments/environment.production.ts', 'utf8')
  .match(/BASE_URL:\s*'([^']+)'/)?.[1]
  ?.replace(/\/+$/, '');
if (!PRODUCTION_API) {
  console.error('Could not read BASE_URL from src/environments/environment.production.ts.');
  process.exit(1);
}

// vercel.json sources are path patterns made of plain regular-expression
// groups, so they anchor as they are.
const headerRules = (vercel.headers ?? []).map((rule) => ({
  pattern: new RegExp(`^${rule.source}$`),
  headers: rule.headers,
}));
const rewriteRules = (vercel.rewrites ?? []).map((rule) => ({
  pattern: new RegExp(`^${rule.source}$`),
  destination: rule.destination,
}));

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
};

function policyFor(value) {
  let policy = value
    .split(';')
    .map((directive) => directive.trim())
    .filter((directive) => directive && directive !== 'upgrade-insecure-requests')
    .join('; ');
  if (API_OVERRIDE) policy = policy.split(PRODUCTION_API).join(API_OVERRIDE);
  return policy;
}

function headersFor(pathname) {
  const out = {};
  for (const rule of headerRules) {
    if (!rule.pattern.test(pathname)) continue;
    for (const { key, value } of rule.headers) {
      out[key] = key.toLowerCase() === 'content-security-policy' ? policyFor(value) : value;
    }
  }
  return out;
}

/** The file a path names, never one outside the build. */
function fileFor(pathname) {
  const rewrite = rewriteRules.find((rule) => rule.pattern.test(pathname));
  const target = rewrite ? rewrite.destination : pathname;
  const file = resolve(ROOT, `.${target}`);
  if (file !== ROOT && !file.startsWith(ROOT + sep)) return null;
  return existsSync(file) && statSync(file).isFile() ? file : null;
}

const server = createServer((request, response) => {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(request.url ?? '/', 'http://localhost').pathname);
  } catch {
    response.writeHead(400).end();
    return;
  }
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    response.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  const headers = headersFor(pathname);
  const file = fileFor(pathname);
  if (!file) {
    response.writeHead(404, { ...headers, 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found');
    return;
  }
  const type = TYPES[extname(file)] ?? 'application/octet-stream';
  let body = readFileSync(file);
  if (API_OVERRIDE && extname(file) === '.js') {
    body = Buffer.from(body.toString('utf8').split(PRODUCTION_API).join(API_OVERRIDE));
  }
  response.writeHead(200, { ...headers, 'Content-Type': type, 'Content-Length': body.length });
  response.end(request.method === 'HEAD' ? undefined : body);
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Production build on http://localhost:${PORT}, with vercel.json's headers.`);
  console.log(API_OVERRIDE ? `API: ${API_OVERRIDE} (in place of ${PRODUCTION_API})` : `API: ${PRODUCTION_API}`);
});
