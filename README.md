# Mailing Server

Self-hosted mailing microservice built with NestJS and AWS SES. Every downstream application receives an API key bound to an encrypted service account definition stored in MongoDB. Each service account can choose between multiple SES credentials at send time and provides sensible sender defaults while leaving message templating up to the caller.

## How It Works

- Service accounts are stored encrypted (AES-256-GCM) in MongoDB and decrypted on demand. The API keys are hashed with SHA-256; the raw values are never persisted.
- Each account may reference multiple SES credential sets. Callers can pick one per message or rely on the account default.
- Clients authenticate requests with an `x-api-key` header. The request body supplies a `messages` array where each entry carries either a template (plus variables) or fully rendered content.
- The service renders templates, enforces sender allow-lists, falls back to configured defaults (from/reply-to/recipients), and submits one `SendEmail` command per message to AWS SES.

## Prerequisites

- Node.js 20+
- A MongoDB instance accessible from the service
- AWS SES verified identities for the sender addresses you configure

## Configuration

Environment variables drive the deployment. Start by copying the sample file and adjusting the values for your environment:

```bash
cp .env.example .env
```

Key variables:

- `MONGODB_URI` – connection string for the MongoDB instance (e.g. `mongodb://localhost:27017/mailing-server`).
- `SERVICE_ACCOUNT_ENCRYPTION_KEY` – 32-byte key (Base64, hex, or 32-character UTF-8) used to encrypt service account payloads.
  Generate strong values with a command such as `openssl rand -base64 32` or `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"` and paste the output into `.env`.
- `SERVICE_ACCOUNT_REGISTRATION_TOKEN` – shared secret required by the service-account registration endpoint.
- `PORT` (optional) – HTTP port, defaults to `3000`.

The server refuses to start the service-account layer if the encryption key is missing or malformed.

## Creating Service Accounts

Use the protected registration endpoint to add accounts at runtime. Supply the `x-admin-token` header with the value of `SERVICE_ACCOUNT_REGISTRATION_TOKEN` to prevent automated spam. Pair this endpoint with infrastructure-level rate limiting (API gateway, reverse proxy, or `@nestjs/throttler`) and keep it on a private network segment to minimise the attack surface.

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

Ensure the required environment variables are set (Mongo URI, encryption key, registration token, optional port) before starting the server. Routes are prefixed with `/v1`.

## Testing

Unit tests cover the controller, service-account persistence, guards, and SES orchestration logic. Run them with:

```bash
npm run test
```

## Environment Summary

- `MONGODB_URI`
- `SERVICE_ACCOUNT_ENCRYPTION_KEY`
- `SERVICE_ACCOUNT_REGISTRATION_TOKEN`
- `PORT` (optional)
