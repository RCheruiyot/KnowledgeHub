# KnowledgeHub
# Atlas

Atlas is the first working milestone of an AI knowledge-base SaaS: accounts create an organization, admins upload PDF/DOCX/Markdown files, and members can ask questions with retrieved source citations.

## Run locally

1. Copy `.env.example` to `.env` and set `OPENAI_API_KEY` and `JWT_SECRET`.
2. Start the local services: `docker compose up -d --build`.
3. Install dependencies: `npm install`.
4. Start web and API together: `npm run dev`.
5. Open `http://localhost:5173`, register, upload a document, then ask a question.

The API runs on port 3000, PostgreSQL with pgvector on 5432, Redis on 6379, and MinIO (S3-compatible storage) on 9000. The MinIO console is available on port 9001.

MinIO and its bucket-initialization client are built from pinned upstream source
releases using `infra/minio/Dockerfile`. The community `minio/minio` and `minio/mc`
images are no longer publicly available on Docker Hub. The first build downloads
Go dependencies and can take several minutes; Docker caches subsequent builds.
Existing MinIO data remains in the `minio_data` volume.

## What is implemented

- JWT registration/login and a default owner workspace
- Organization-scoped role checks (owner/admin/member)
- S3-compatible document storage with PDF, DOCX, Markdown, and text extraction
- OpenAI embeddings stored in PostgreSQL pgvector and semantic top-k retrieval
- OpenAI Responses API answers, stored conversation messages, and returned citations

Redis, Stripe, background queues, analytics, GitHub Actions, and Terraform deployment are the next layers; they are intentionally not wired into this first vertical slice.

## Try the demo

Choose **Try demo** on the home page, or open `/#/demo`, to explore the workspace
without an account. Each visit starts with sample documents, a conversation with
citations, and a sample team. Visitors can ask questions, follow citations, preview
documents, manage conversations and documents, and upload Markdown or text files
up to 1 MB. Demo answers quote matching passages locally; they do not call an AI
provider. PDF/Word uploads and account/team changes require a real account.

Demo data stays in memory in the current browser tab and resets when leaving the
demo or refreshing. Demo requests never reach the API, and entering or exiting the
demo preserves an existing signed-in session.

## Deploy the web app to Cloudflare Workers

This repository uses npm workspaces. Install dependencies from the repository
root with `npm ci`, then build the web app with `npm run build:web`. The app lives
in `apps/web`, and its build output is `apps/web/dist`.

For a Git-connected Worker, configure **Settings > Build** as follows:

| Setting | Value |
| --- | --- |
| Root directory | Repository root (leave empty) |
| Build command | `npm run build:web` |
| Deploy command | `npx wrangler deploy` |

Cloudflare automatically installs dependencies before running the build command.
Do not use `npm --prefix frontend ci`: there is no `frontend` directory in this
repository. The workspace uses the root `package-lock.json`.

The dashboard build command is stored separately from `wrangler.jsonc`, so changing
the repository's Wrangler configuration will not replace an old dashboard command.
See [Cloudflare's build configuration documentation](https://developers.cloudflare.com/workers/ci-cd/builds/configuration/).

For CLI deployments, run `npx wrangler deploy` from the repository root after
installing dependencies. The `build.command` in `wrangler.jsonc` builds the app
automatically. With that configuration, Git-connected builds can also leave the
dashboard build command empty to avoid building twice.

## Link previews

The public URL is `https://knowledgehub.roycheruiyot-10.workers.dev/`.
The Worker name in `wrangler.jsonc` is `knowledgehub` to match that deployment.
The `knowledgehub-web.roycheruiyot-10.workers.dev` hostname returns 404; do not use
it in LinkedIn posts.

Social preview metadata lives in `apps/web/index.html` so crawlers can read it
without running JavaScript. The preview image is `apps/web/public/social-preview.png`
(1200 × 630); its editable source is `social-preview.svg` in the same directory.
After editing the SVG, export it to PNG at those dimensions as well.
Set `VITE_PUBLIC_SITE_URL` at build time to change the public URL, including its
trailing slash. Vite uses it for the asset base path and the canonical, Open Graph,
and Twitter URLs. The default remains the Cloudflare Worker URL.

Deploy with `npx wrangler deploy` (the configured build runs automatically), then
inspect the public URL in [LinkedIn Post Inspector](https://www.linkedin.com/post-inspector/)
to refresh its cached preview before adding the project link again. Check that both
the page and `/social-preview.png` return HTTP 200 without authentication.
`apps/web/public/robots.txt` explicitly allows crawling and prevents the SPA
fallback from serving HTML at `/robots.txt`.
Refreshing in Post Inspector applies to new posts; existing posts retain their
cached previews. Create a new post after inspecting the URL.

If Post Inspector reports **Unable to connect to server. Bad DNS, bad gateway,
or invalid server address**, verify DNS and HTTPS before changing preview tags.
A successful request using the `LinkedInBot` user agent does not reproduce
LinkedIn's source IP or network path. Cloudflare also applies a managed Browser
Integrity Check to `workers.dev`; a rejected automated client can receive HTTP
403 with error 1010 before reaching the app. This check cannot be disabled on
`workers.dev`. See [Cloudflare's workers.dev documentation](https://developers.cloudflare.com/workers/configuration/routing/workers-dev/).

To control those checks, attach a hostname in a Cloudflare zone you own through
**Workers & Pages > knowledgehub > Settings > Domains & Routes > Add > Custom
Domain**. Set `VITE_PUBLIC_SITE_URL` to that hostname's HTTPS URL,
redeploy, and inspect the new URL. If it still fails, investigate the custom
domain's security events or contact LinkedIn support with the inspector error;
do not assume that changing metadata resolves a connection failure.

## Free demo URL with GitHub Pages

If you do not own a domain, `.github/workflows/deploy-pages.yml` provides an
alternate portfolio/demo deployment outside `workers.dev`. It runs manually;
Cloudflare deployment continues to use its existing configuration.

1. Push these changes to the default branch on GitHub.
2. In the repository's **Settings > Pages > Build and deployment**, set **Source**
   to **GitHub Actions**.
3. In **Actions > Deploy demo to GitHub Pages**, choose **Run workflow**.
4. After deployment succeeds, inspect `https://rcheruiyot.github.io/KnowledgeHub/`
   in LinkedIn Post Inspector, then use that URL in a new post.

The workflow reads the Pages URL from GitHub and builds the asset paths and social
metadata for that URL. Hash routes such as `/KnowledgeHub/#/demo` work without
server rewrites. This publishes the web app and its in-browser demo; account and
document features still need a deployed API and `VITE_API_URL`. GitHub Pages is
available free for public repositories; see [GitHub's Pages documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/what-is-github-pages).
