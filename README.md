# Real Estate Analyzer

A real estate deal analysis app that models a property's full financial life cycle — purchase, renovation, refinance, rental income, and sale — with interactive graphs, key investment metrics, and an AI chat assistant.

## Features

- **Build a deal timeline** with composable blocks: buy, renovate, refinance, rent, and sell
- **Live metrics** — ROI, cash-on-cash return, loan balances, monthly cash flow, and more, tracked as you build the timeline
- **Interactive graphs** of equity, cash flow, and loan payoff over time (Recharts)
- **AI chat assistant** for deal questions (Google Gemini)
- **Remote project storage** with user accounts (JWT auth, PostgreSQL via Prisma) or local browser storage
- **Excel export** of deal data, plus property tax lookups by zip code
- **reCAPTCHA** on signup/contact to deter abuse

## Tech Stack

- [Next.js 16](https://nextjs.org) (App Router) + React 19 + TypeScript
- [Tailwind CSS 4](https://tailwindcss.com)
- [Prisma 7](https://www.prisma.io) + PostgreSQL (Supabase)
- Jest + Testing Library (unit/component), Playwright (E2E)

## Getting Started

### Prerequisites

- Node.js
- A PostgreSQL database (Supabase works well; see the pooled/direct connection notes below)

### Setup

1. Install dependencies:

   ```sh
   npm install
   ```

2. Copy the environment template and fill in values:

   ```sh
   cp .env.example .env
   ```

   | Variable | Purpose |
   | --- | --- |
   | `DATABASE_URL` | Pooled Postgres connection used at runtime |
   | `DIRECT_URL` | Direct connection used for migrations only |
   | `JWT_SECRET` | Secret for signing auth tokens |
   | `NINJA_API_KEY` | API Ninjas key for property tax lookups |
   | `GEMINI_API_KEY` | Google Gemini key for the AI chat assistant |
   | `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` / `RECAPTCHA_SECRET_KEY` | reCAPTCHA v2 keys |

3. Run database migrations:

   ```sh
   npx prisma migrate deploy
   ```

4. Start the dev server:

   ```sh
   npm run dev
   ```

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the Next.js dev server |
| `npm run build` | Production build (standalone output) |
| `npm run start` | Start the production server |
| `npm run lint` | ESLint |
| `npm run test` | Unit tests + E2E tests |
| `npm run test:unit` | Jest unit/component tests |
| `npm run test:coverage` | Jest with coverage report |
| `npm run test:e2e` | Playwright E2E tests |
| `npm run test:ci` | Full pipeline: typecheck, lint, build, unit, E2E |
| `npm run security:scan` | OSV dependency vulnerability scan |

## Testing Notes

- E2E tests run against a real database and spin up a local dev server automatically (or use `TEST_BASE_URL` to target an existing server).
- A pre-commit hook (configured automatically via `npm install`) runs the security scan and the full test suite; bypass with `git commit --no-verify` if needed.