# Exam Portal Frontend

Vite + React 19 + TypeScript + Tailwind CSS v4 + Radix UI frontend for the Exam Portal.

## Local Development with Mock API (MSW)

Because the backend API may not be running locally during UI development, this repository includes a dev-only Mock Service Worker (MSW) layer in `src/mocks/`.

- Start with mocks enabled:
  ```bash
  VITE_USE_MOCKS=true npm run dev
  ```
- Demo admin credentials (mock mode): `admin@example.com` / `admin123`
- Demo candidate resume (mock mode):
  - Pending: `priya.sharma@example.com` / `EXM-4821`
  - Approved: `rohan.verma@example.com` / `EXM-7390`
  - Rejected: `vikram.nair@example.com` / `EXM-1044`
  - In progress: `ananya.iyer@example.com` / `EXM-5512`

## Production Build & Connecting to Live Backend

- Production builds (`npm run build`) exclude `src/mocks/` and `mockServiceWorker.js` automatically unless `VITE_USE_MOCKS=true` is explicitly set.
- All components talk exclusively to `src/lib/api.ts` (base `/api`, `credentials: "include"`), typed by `src/lib/contract.ts`.
- When the live backend is ready, simply run `npm run dev` (or `npm run build`) without `VITE_USE_MOCKS`, or delete `src/mocks/` and `public/mockServiceWorker.js`.
