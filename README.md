# Mailing Server

Self-hosted mailing microservice built with NestJS and AWS SES. It exposes a single authenticated HTTP endpoint that downstream applications can call to deliver e-mails using predefined service account configurations.

## How It Works

- Each client application is issued a _service account_ that defines the AWS SES credentials, sender identity, and message templates it can use.
- Clients authenticate every request with an `x-api-key` header that matches one of the configured service accounts.
- The request body supplies recipient lists and optional template variables. The service renders the configured subject/body, sends it through AWS SES, and returns the SES message id.

## Prerequisites

- Node.js 20+
- AWS SES verified identities for the sender addresses you configure

## Configuration

The service reads service account definitions from either the `SERVICE_ACCOUNTS` environment variable (JSON string) or from a JSON file referenced by `SERVICE_ACCOUNTS_FILE`.

Each entry must include the SES credentials, sender metadata, and at least one body template:

```json
[
  {
    "id": "billing-service",
    "displayName": "Billing Service",
    "apiKey": "super-secret-api-key",
    "ses": {
      "region": "us-east-1",
      "accessKeyId": "AKIA...",
      "secretAccessKey": "...",
      "configurationSetName": "optional-configuration-set",
      "defaultCharset": "UTF-8"
    },
    "mail": {
      "from": "Billing <no-reply@example.com>",
      "replyTo": ["support@example.com"],
      "defaultTo": ["billing-audit@example.com"],
      "template": {
        "subject": "Invoice {{invoiceNumber}} ready",
        "html": "<p>Hello {{userName}},</p><p>Your invoice is ready.</p>",
        "text": "Hello {{userName}}, your invoice is ready."
      }
    }
  }
]
```

Place the JSON directly in `SERVICE_ACCOUNTS` or store it in a file and set:

```bash
export SERVICE_ACCOUNTS_FILE=./config/service-accounts.json
```

> **Security note:** Store the SES secrets in a secure secret manager or encrypted environment file. Rotate API keys frequently.

### Collecting The Required SES Details

1. **Verify the sender identity** – In the [SES console](https://console.aws.amazon.com/ses/), navigate to _Verified identities_ and verify either the domain or the individual e-mail address you plan to use in the `mail.from` field. For sandbox accounts you must also verify each recipient.
2. **Create (or reuse) a configuration set** – Optional but recommended for delivery metrics. In _Configuration sets_ create a set and reference its name in `ses.configurationSetName` if you intend to use it.
3. **Provision programmatic credentials** – In IAM create a user or role restricted to `ses:SendEmail`/`ses:SendRawEmail` in the target region. Download the access key ID and secret access key; these values go into the `ses.accessKeyId` and `ses.secretAccessKey` fields.
4. **Note the AWS region** – Copy the region of your SES identity (e.g. `us-east-1`) and place it in `ses.region`. When running the service locally ensure the account has SES production access for that region if you need to mail unverified recipients.
5. **Decide on optional defaults** – If you want fallbacks, collect default recipient lists (`mail.defaultTo`, etc.) and reply-to addresses, and craft HTML/Text templates containing `{{ }}` placeholders you plan to substitute via `variables` in the request payload.

### Sandbox vs Production Access

- **Check your status:** In the SES console open *Account dashboard* → *Your account details*. The badge next to *SES sending status* shows either *Sandbox* or *Production*. From the CLI you can also run `aws sesv2 get-account --region <region>` and inspect `Details.MailType`/`ProductionAccessEnabled`.
- **Request production access:** From the same dashboard click *Edit* and choose *Request production access*, or open the [AWS Support Center](https://console.aws.amazon.com/support/home) → *Create case* → *Service limit increase* → *SES*. Fill out the required use-case information (expected send rate, compliance practices, etc.) and submit. AWS typically responds within 24 hours with approval or follow-up questions.
- **After approval:** You can send to unverified recipients and higher daily sending quotas apply. Update any automation to respect the new limits reported in the dashboard or via `aws sesv2 get-account`.

## Running the Server

Install dependencies and start the service:

```bash
npm install
npm run start:dev
```

The server listens on `PORT` (defaults to `3000`) and prefixes routes with `/v1`.

## Sending Mail

`POST /v1/emails`

Headers:

- `Content-Type: application/json`
- `x-api-key: <service-account-api-key>`

Body:

```json
{
  "to": ["recipient@example.com"],
  "cc": ["manager@example.com"],
  "bcc": ["auditor@example.com"],
  "replyTo": ["support@example.com"],
  "variables": {
    "userName": "Ada",
    "invoiceNumber": "INV-1001"
  }
}
```

Rules:

- If `to` is omitted, the service falls back to the account's `defaultTo` list.
- Templates may use `{{variableName}}`, `{{payload.to}}`, and other dotted paths based on the request payload and service account.
- The response contains the SES `messageId` on success: `{ "messageId": "0000000000" }`.

## Testing

Unit tests cover the conatroller and SES orchestration logic. Run them with:

```bash
npm run test
```

Ensure dependencies are installed locally before running the test suite.

## Environment Summary

- `PORT` (optional): HTTP port, defaults to `3000`.
- `SERVICE_ACCOUNTS`: JSON array of service account definitions.
- `SERVICE_ACCOUNTS_FILE`: Path to a JSON file with the same structure as above (used when `SERVICE_ACCOUNTS` is unset).
