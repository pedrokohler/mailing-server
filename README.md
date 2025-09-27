# Mailing Server

Self-hosted mailing microservice built with NestJS and AWS SES. Each downstream application receives an API key bound to an encrypted service account definition stored in Cloudflare KV. The accounts control sender defaults, available SES credentials, and guardrails for callers.

## How It Works

- Service accounts are encrypted end-to-end (AES-256-GCM) and stored inside Cloudflare KV. API keys are hashed with SHA-256 and never persisted in plaintext. A KV index maps each hash back to its service account id.
- An account can provide multiple SES credential sets. Callers may pick specific credentials per message or fall back to the default configured for the account.
- Clients authenticate with an `x-api-key` header. The payload supplies a `messages` array where each entry carries either rendered content or a template plus variables.
- The service renders templates, enforces sender allow-lists, applies configured defaults (from/reply-to/recipients), and submits one `SendEmail` call per message to AWS SES.

## Prerequisites

- Node.js 20+
- AWS SES verified identities for the senders you intend to use
- A Cloudflare account with:
  - A KV namespace dedicated to service accounts
  - An API token with permission to read and write KV values within that namespace

## Configuration

Environment variables drive runtime configuration. Copy `.env.example` if you have one in your repo and adjust the values, or export the variables directly in your process manager.

Required values:

- `CLOUDFLARE_ACCOUNT_ID` – Cloudflare account id that owns the KV namespace.
- `CLOUDFLARE_KV_NAMESPACE_ID` – Identifier of the KV namespace storing service accounts (visible in the Cloudflare dashboard or via `wrangler kv:namespace list`).
- `CLOUDFLARE_API_TOKEN` – Scoped API token with at least `Account.KV Storage:Edit` permission for the account above.
- `SERVICE_ACCOUNT_ENCRYPTION_KEY` – 32-byte key (Base64, hex, or 32-character UTF-8) used to encrypt service account payloads. Generate one with `openssl rand -base64 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`.
- `SERVICE_ACCOUNT_REGISTRATION_TOKEN` – Shared secret required by the service-account registration endpoint.

Optional values:

- `CLOUDFLARE_API_BASE_URL` – Override the Cloudflare API endpoint (useful for local tunnels such as `cloudflared` during testing). Defaults to `https://api.cloudflare.com/client/v4`.
- `PORT` – HTTP port for the NestJS application. Defaults to `3000`.

> The server refuses to start the service-account layer if the encryption key or Cloudflare credentials are missing or malformed.

## Provisioning Cloudflare KV

1. In the [Cloudflare dashboard](https://dash.cloudflare.com/), open the account that will host mailing-server.
2. Navigate to **Workers & Pages → KV** and create a namespace (e.g. `mailing-service-accounts`). Copy the namespace id.
3. Under **My Profile → API Tokens**, create a custom token starting from the **Edit Cloudflare Workers** template. Add the **KV Storage:Edit** permission for the account. Copy the token value; you will use it for `CLOUDFLARE_API_TOKEN` and CI pipelines.
4. Record the account id from the right-hand sidebar or from `wrangler whoami`.

## Creating Service Accounts

Use the protected registration endpoint to add accounts at runtime. Supply the `x-admin-token` header with the value of `SERVICE_ACCOUNT_REGISTRATION_TOKEN` to prevent unauthorised creation. Pair this endpoint with infrastructure-level rate limiting (API gateway, reverse proxy, or `@nestjs/throttler`) and keep it on a private network segment to minimise the attack surface.

`POST /v1/service-accounts`

Headers:

- `Content-Type: application/json`
- `x-admin-token: <SERVICE_ACCOUNT_REGISTRATION_TOKEN>`

Body:

```json
{
  "id": "billing-service",
  "displayName": "Billing Service",
  "apiKey": "super-secret-api-key",
  "defaultSesAccountId": "primary",
  "sesAccounts": [
    {
      "id": "primary",
      "region": "us-east-1",
      "accessKeyId": "AKIA...",
      "secretAccessKey": "...",
      "configurationSetName": "optional-set",
      "defaultCharset": "UTF-8"
    },
    {
      "id": "eu",
      "region": "eu-west-1",
      "accessKeyId": "AKIA...",
      "secretAccessKey": "..."
    }
  ],
  "mail": {
    "defaultFrom": "Billing <no-reply@example.com>",
    "allowedFroms": ["Billing <no-reply@example.com>"],
    "replyTo": ["support@example.com"],
    "defaultTo": ["audit@example.com"]
  }
}
```

Response (sensitive credentials omitted):

```json
{
  "id": "billing-service",
  "displayName": "Billing Service",
  "defaultSesAccountId": "primary",
  "sesAccounts": [
    {
      "id": "primary",
      "displayName": null,
      "region": "us-east-1",
      "configurationSetName": "optional-set",
      "defaultCharset": "UTF-8"
    },
    {
      "id": "eu",
      "displayName": null,
      "region": "eu-west-1",
      "configurationSetName": null,
      "defaultCharset": null
    }
  ],
  "mail": {
    "defaultFrom": "Billing <no-reply@example.com>",
    "allowedFroms": ["Billing <no-reply@example.com>"],
    "replyTo": ["support@example.com"],
    "defaultTo": ["audit@example.com"],
    "defaultCc": null,
    "defaultBcc": null
  }
}
```

## Sending Mail

`POST /v1/emails`

Headers:

- `Content-Type: application/json`
- `x-api-key: <service-account-api-key>`

Body example mixing template-driven and pre-rendered messages:

```json
{
  "messages": [
    {
      "sesAccountId": "primary",
      "from": "Billing <no-reply@example.com>",
      "to": ["ada@example.com"],
      "template": {
        "subject": "Invoice {{invoiceNumber}} ready",
        "html": "<p>Hello {{userName}},</p><p>Your invoice is ready.</p>",
        "text": "Hello {{userName}}, your invoice is ready."
      },
      "variables": {
        "userName": "Ada",
        "invoiceNumber": "INV-1001"
      }
    },
    {
      "sesAccountId": "eu",
      "to": ["ops@example.eu"],
      "content": {
        "subject": "Plain text alert",
        "text": "A critical event occurred"
      }
    }
  ]
}
```

Rules:

- Each message must provide either `template` or `content`. Templates are rendered with the union of `variables`, the message itself, and the owning service account.
- When `from`/`replyTo`/recipient arrays are omitted, the service falls back to the defaults stored with the service account.
- If `mail.allowedFroms` is defined, any `from` address must be listed. Otherwise callers may use any sender.
- Omit `sesAccountId` to use the service account’s default SES credentials.
- The response returns one entry per message: `{"results":[{"index":0,"messageId":"...","sesAccountId":"primary"}]}`.

## Collecting The Required SES Details

1. **Verify the sender identity** – In the [SES console](https://console.aws.amazon.com/ses/), navigate to _Verified identities_ and verify either the domain or the individual e-mail address you plan to use in `mail.defaultFrom` or `allowedFroms`. For sandbox accounts you must also verify each recipient.
2. **Create (or reuse) a configuration set** – Optional but recommended for delivery metrics. Reference it in `sesAccounts[].configurationSetName` as needed.
3. **Provision programmatic credentials** – In IAM create a user or role restricted to `ses:SendEmail`/`ses:SendRawEmail` in each required region. Store the access key ID and secret access key in the registration payload.
4. **Note the AWS region** – Copy the region of each SES identity (for example `us-east-1`) and store it in the corresponding SES account entry.

### Sandbox vs Production Access

- **Check your status:** In the SES console open _Account dashboard_ → _Your account details_. The badge next to _SES sending status_ shows either _Sandbox_ or _Production_. From the CLI you can also run `aws sesv2 get-account --region <region>` and inspect `Details.MailType`/`ProductionAccessEnabled`.
- **Request production access:** From the same dashboard click _Edit_ and choose _Request production access_, or open the [AWS Support Center](https://console.aws.amazon.com/support/home) → _Create case_ → _Service limit increase_ → _SES_. Fill out the required use-case information (expected send rate, compliance practices, etc.) and submit. AWS typically responds within 24 hours with approval or follow-up questions.
- **After approval:** You can send to unverified recipients and higher daily sending quotas apply. Update any automation to respect the new limits reported in the dashboard or via `aws sesv2 get-account`.

### Attachment Testing Scenarios

Sample request bodies that exercise attachment behaviour (inline vs download, validation failures, etc.) are available in `docs/attachment-testing.md`.

## Running the Server

Install dependencies and start the service:

```bash
npm install
npm run start:dev
```

Ensure the required environment variables are set (Cloudflare account id, namespace id, API token, encryption key, registration token, optional port) before starting the server. Routes are prefixed with `/v1`.

## Testing

Unit tests cover the controller, service-account persistence, guards, and SES orchestration logic. Run them with:

```bash
npm run test
```

## Environment Summary

- `CLOUDFLARE_ACCOUNT_ID`
- `CLOUDFLARE_KV_NAMESPACE_ID`
- `CLOUDFLARE_API_TOKEN`
- `SERVICE_ACCOUNT_ENCRYPTION_KEY`
- `SERVICE_ACCOUNT_REGISTRATION_TOKEN`
- `CLOUDFLARE_API_BASE_URL` (optional)
- `PORT` (optional)

## Cloudflare Workers Setup

1. Sign in to [Cloudflare](https://dash.cloudflare.com/) (create a free account if needed) and switch to the account that will own the Worker. Note the account ID from the right-hand sidebar – you will use it in `wrangler.toml` and GitHub secrets.
2. Create a scoped API token: Dashboard → My Profile → API Tokens → Create Token → Start with the **Edit Cloudflare Workers** template. Ensure the token has **Workers Scripts:Edit** and **KV Storage:Edit** permissions. Copy the generated token once – it is only shown a single time.
3. Install Wrangler and authenticate locally so you can test deployments before automations run:
   ```bash
   npm install --save-dev wrangler
   npx wrangler login
   ```
4. Add a `wrangler.toml` in the repository root (commit it). Update the placeholders before committing:

   ```toml
   name = "mailing-server-worker" # must be globally unique
   main = "dist-worker/worker.js"
   account_id = "<your-account-id>"
   compatibility_date = "2024-12-05"
   compatibility_flags = ["nodejs_compat"]
   workers_dev = true

   [[kv_namespaces]]
   binding = "SERVICE_ACCOUNTS"
   id = "<cloudflare-kv-namespace-id>"
   ```

   The project assumes `npm run build` (or your custom worker build script) produces `dist-worker/worker.js`.

5. Create the runtime secrets the Worker needs. Repeat the command for each key:
   ```bash
   npx wrangler secret put CLOUDFLARE_ACCOUNT_ID
   npx wrangler secret put CLOUDFLARE_KV_NAMESPACE_ID
   npx wrangler secret put CLOUDFLARE_API_TOKEN
   npx wrangler secret put SERVICE_ACCOUNT_ENCRYPTION_KEY
   npx wrangler secret put SERVICE_ACCOUNT_REGISTRATION_TOKEN
   ```
6. In GitHub, open the repository → Settings → Secrets and variables → Actions and add:
   - `CLOUDFLARE_ACCOUNT_ID` with the account ID from step 1.
   - `CLOUDFLARE_API_TOKEN` with the token from step 2.
   - `CLOUDFLARE_KV_NAMESPACE_ID` with the namespace id from step 4.
7. Trigger the first deployment manually to confirm everything is wired up:
   ```bash
   npm run build
   npx wrangler deploy
   ```
   Subsequent pushes to `master` will run the `Deploy Cloudflare Worker` workflow automatically; pull requests use the `PR Tests` workflow to execute `npm test` before merges.
