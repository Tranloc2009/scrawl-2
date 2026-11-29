# Run the Localfit Scout pilot

Use the matching `feature/localfit-scout-pilot` branches of `scrawl-2` and `fashion-map`. The pilot runs locally and sends a shop into an approval inbox. Reviewed records are stored in a local file and appear in the local directory and map after publication.

## Install

Use Node.js 22.12 or later and run `bun install --frozen-lockfile` in both repositories.

## Configure

Create a separate `.env` in each repository. Set the same import key in both, and use a different review key. Each key must contain at least 24 characters.

`fashion-map/.env`:

```dotenv
NODE_ENV=development
PORT=59102
APP_URL=http://127.0.0.1:59102
ENABLE_EXTERNAL_INTEGRATIONS=false
VITE_ENABLE_EXTERNAL_INTEGRATIONS=false
LOCALFIT_SCOUT_DATA_FILE=.local-pilot/drafts.json
LOCALFIT_SCOUT_IMPORT_KEY=
LOCALFIT_SCOUT_REVIEW_KEY=
```

`scrawl-2/.env`:

```dotenv
PORT=59101
SCOUT_DATA_DIR=.local-pilot/scout
LOCALFIT_SCOUT_URL=http://127.0.0.1:59102
LOCALFIT_SCOUT_IMPORT_KEY=
```

Run `bun run dev` in Localfit. In Scout, run `bun run build`, then run `node ./node_modules/tsx/dist/cli.mjs server.ts` with `NODE_ENV=production` to serve the build. With the handoff configured, both servers listen on the loopback interface.

## Submit and approve a draft

1. Open Scout at `http://127.0.0.1:59101` and create or sign in to a local administrator account.
2. Choose **Tìm cửa hàng → Dán link cửa hàng**, enter a public shop URL, wait for the crawl, and choose a Ho Chi Minh City branch with coordinates and a phone or social link.
3. Choose **Gửi bản nháp sang Localfit**. Open `http://127.0.0.1:59102/admin/shops#scout-drafts` and choose **Switch to Admin Role** in the local demo.
4. Enter the review key, choose **Tải bản nháp**, check the source and coordinate precision, then approve and publish if the data is correct.

Keep the keys private and both `.env` files and `.local-pilot` directories out of commits. The pilot uses local storage and demo administration. Production integration needs Localfit's real staff authentication and persistent production storage.
