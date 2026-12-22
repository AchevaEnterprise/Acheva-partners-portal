# Acheva Partners — the partner console

Where a white-label partner's team sets their brand, chooses which features
each of their universities gets, runs their team and reads their activity.

## Run it

```
cp .env.example .env        # then set ACHEVA_PAYLOAD_KEY (the API's PAYLOAD_ENCRYPTION_KEY)
npm install
npm start                   # http://localhost:4500, against the API on :3000
```

## Build and deploy

```
npm run build               # dist/acheva-partner-WEB-UI/browser
```

Deployed on Vercel. Set `ACHEVA_PAYLOAD_KEY` there (the build fails without
it). `vercel.json` carries the security headers; the API origin in its
Content-Security-Policy must match `src/environments/environment.production.ts`,
and the build checks that it does.

To try the production build locally under those headers:

```
npm run build
npm run serve:dist -- --port 4501 --api http://localhost:3000
```

## More

`CLAUDE.md` explains how the console works, its security design and how it
is tested.
