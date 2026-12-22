/**
 * The deployed console. The same address must be in vercel.json's
 * Content-Security-Policy (connect-src and img-src), or the browser refuses
 * every call: change both together.
 */
export const environment = {
  production: true,
  BASE_URL: 'https://acheva-nestjs-staging.up.railway.app',
};
