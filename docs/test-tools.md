# Protected testing panel

Open `/test-tools` in the browser and enter the server's `RECOVERY_ADMIN_TOKEN` from `.env` (or the deployment environment). The login shell is public but the panel only appears after an authenticated data request. The token stays in component memory for the page session; it is not included in client bundles, cookies, local storage, or URLs. Every test and recovery API request independently checks the token. Lock or refresh the page to clear the session.

Use a demo database: these operations permanently save synthetic leads, payment events, and assignment history. Successful payment simulations reset the selected provider's quota. No actual payment gateway is contacted. Configure `NOTIFICATION_EMAIL_MODE=simulate` to avoid real email delivery while testing.

- Choose a service and generate one, ten or twenty simultaneous synthetic enquiries. These invoke the same lead route handler concurrently in the server process; they are not independent network clients. Each result reports allocated, pending or failed, its HTTP status and the assigned providers or reason. Quota exhaustion is expected to result in pending leads.
- Choose a provider to simulate successful, failed, duplicate or invalid-signature webhooks. The panel requests a pending payment through the subscription handler and signs callback bodies on the server. Duplicate testing replays the identical event and then sends a distinct event ID for the same payment; both must avoid resetting quota again. Invalid signatures must be rejected with HTTP 401 and leave the payment pending.
- View all provider quotas, pending allocation reasons and pending/failed notifications. Retry individual items or up to five at a time through the existing recovery API. Refresh to see background notification results.
- Operation results display per-request outcomes and the raw response without the token or signing secret.

## API

All requests require `Authorization: Bearer <RECOVERY_ADMIN_TOKEN>`.

- `GET /api/test-tools`: returns services, providers and recovery state.
- `POST /api/test-tools` with `{ "action": "generate-leads", "serviceId": "<service ID>", "count": 20 }` (allowed counts 1, 10, 20).
- `POST /api/test-tools` with `{ "action": "simulate-payment", "providerId": "<provider ID>", "scenario": "duplicate" }` (allowed scenarios success, failure, duplicate, invalid-signature).
- Recovery requests use `GET` and `POST /api/recovery` (see `recovery-api.md`).

The API is disabled if the admin token is absent. Payment actions are disabled server-side if the payment webhook secret is absent. Do not expose either secret to ordinary visitors or configure it with a `NEXT_PUBLIC_` prefix.

Run `npx --no-install tsx --test tests/test-tools.test.ts` for tests of generation, signing, replay scenarios and unauthorized requests. These tests substitute handler dependencies, not a live PostgreSQL database.
