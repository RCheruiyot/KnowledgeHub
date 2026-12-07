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

## Deploy the frontend to Cloudflare Workers

The root `wrangler.jsonc` builds and deploys the React frontend as static assets.
For a Git-connected Worker, use these settings:

- Root directory: repository root (`/`).
- Build command: leave empty; Wrangler runs `npm run build:web` before deployment.
- Deploy command: `npx wrangler deploy`.
- Build variable: `VITE_API_URL=https://<your-public-api-host>`.

Set `VITE_API_URL` before deploying: Vite embeds it into the frontend bundle.
Its default, `http://localhost:3000`, is only suitable for local development.
Use the existing Worker name in `wrangler.jsonc` if your Cloudflare project has
a different name.

This deployment hosts the frontend only. The NestJS API, PostgreSQL with
pgvector, and S3-compatible storage still need separate hosting. The current
Docker Compose stack is not deployed by Wrangler. Configure the hosted API's
`WEB_ORIGIN` to the exact HTTPS frontend origin, plus its database, storage,
`JWT_SECRET`, and `OPENAI_API_KEY` environment variables.

## What is implemented

- JWT registration/login and a default owner workspace
- Organization-scoped role checks (owner/admin/member)
- S3-compatible document storage with PDF, DOCX, Markdown, and text extraction
- OpenAI embeddings stored in PostgreSQL pgvector and semantic top-k retrieval
- OpenAI Responses API answers, stored conversation messages, and returned citations

Redis, Stripe, background queues, analytics, GitHub Actions, and Terraform deployment are the next layers; they are intentionally not wired into this first vertical slice.
