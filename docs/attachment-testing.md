# Attachment Testing Scenarios

Use these request bodies with `POST /v1/emails` to exercise the attachment logic. Replace the recipient addresses with ones that are valid for your SES environment and ensure the API key header points at a service account that allows the sender identity.

Each example assumes `Content-Type: application/json` and an `x-api-key` header with the service-account key.

## 1. Basic Downloadable Attachment

```json
{
  "messages": [
    {
      "from": "Reports <reports@example.com>",
      "to": ["you@example.com"],
      "content": {
        "subject": "Daily CSV Export",
        "text": "Find the CSV export attached."
      },
      "attachments": [
        {
          "filename": "daily-export.csv",
          "contentType": "text/csv",
          "content": "Q29sdW1uMSxDb2x1bW4yCjEsMg=="
        }
      ]
    }
  ]
}
```

**Expected behaviour**

- SES is called with a Raw email payload because an attachment is present.
- `daily-export.csv` downloads as a file; decoding the Base64 string yields:
  ```
  Column1,Column2
  1,2
  ```
- The API responds with HTTP 201 and a payload similar to `{"results":[{"index":0,"messageId":"...","sesAccountId":"primary"}]}`.

## 2. Inline Image With CID

```json
{
  "messages": [
    {
      "from": "Marketing <marketing@example.com>",
      "to": ["you@example.com"],
      "content": {
        "subject": "Welcome with Inline Image",
        "html": "<p>Thanks for joining!</p><img src=\"cid:hero-image@example.com\" alt=\"Hero\">",
        "text": "Thanks for joining! (Inline image available in HTML version)"
      },
      "attachments": [
        {
          "filename": "hero.png",
          "contentType": "image/png",
          "content": "iVBORw0KGgoAAAANSUhEUgAAANwAAADcCAYAAAAbWs+BAAAGwElEQVR4Ae3cwZFbNxBFUY5rkrDTmKAUk5QT03Aa44U22KC7NHptw+DRikVAXf8fzC3u8Hj4R4AAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAgZzAW26USQT+e4HPx+Mz+RRvj0e0kT+SD2cWAQK1gOBqH6sEogKCi3IaRqAWEFztY5VAVEBwUU7DCNQCgqt9rBKICgguymkYgVpAcLWPVQJRAcFFOQ0jUAsIrvaxSiAqILgop2EEagHB1T5WCUQFBBflNIxALSC42scqgaiA4KKchhGoBQRX+1glEBUQXJTTMAK1gOBqH6sEogKCi3IaRqAWeK+Xb1z9iN558fHxcSPS9p2ezx/ROz4e4TtIHt+3j/61hW9f+2+7/+UXbifjewIDAoIbQDWSwE5AcDsZ3xMYEBDcAKqRBHYCgtvJ+J7AgIDgBlCNJLATENxOxvcEBgQEN4BqJIGdgOB2Mr4nMCAguAFUIwnsBAS3k/E9gQEBwQ2gGklgJyC4nYzvCQwICG4A1UgCOwHB7WR8T2BAQHADqEYS2AkIbifjewIDAoIbQDWSwE5AcDsZ3xMYEEjfTzHwiK91B8npd6Q8n8/oGQ/ckRJ9vvQwv3BpUfMIFAKCK3AsEUgLCC4tah6BQkBwBY4lAmkBwaVFzSNQCAiuwLFEIC0guLSoeQQKAcEVOJYIpAUElxY1j0AhILgCxxKBtIDg0qLmESgEBFfgWCKQFhBcWtQ8AoWA4AocSwTSAoJLi5pHoBAQXIFjiUBaQHBpUfMIFAKCK3AsEUgLCC4tah6BQmDgTpPsHSTFs39p6fQ7Q770UsV/Ov19X+2OFL9wxR+rJQJpAcGlRc0jUAgIrsCxRCAtILi0qHkECgHBFTiWCKQFBJcWNY9AISC4AscSgbSA4NKi5hEoBARX4FgikBYQXFrUPAKFgOAKHEsE0gKCS4uaR6AQEFyBY4lAWkBwaVHzCBQCgitwLBFICwguLWoegUJAcAWOJQJpAcGlRc0jUAgIrsCxRCAt8J4eePq89B0ar3ZnyOnve/rfn1+400/I810lILirjtPLnC4guNNPyPNdJSC4q47Ty5wuILjTT8jzXSUguKuO08ucLiC400/I810lILirjtPLnC4guNNPyPNdJSC4q47Ty5wuILjTT8jzXSUguKuO08ucLiC400/I810lILirjtPLnC4guNNPyPNdJSC4q47Ty5wuILjTT8jzXSUguKuO08ucLiC400/I810l8JZ/m78+szP/zI47fJo7Q37vgJ7PHwN/07/3TOv/9gu3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhAcMPAxhNYBQS3avhMYFhg4P6H9J0maYHXuiMlrXf+vOfA33Turf3C5SxNItAKCK4lsoFATkBwOUuTCLQCgmuJbCCQExBcztIkAq2A4FoiGwjkBASXszSJQCsguJbIBgI5AcHlLE0i0AoIriWygUBOQHA5S5MItAKCa4lsIJATEFzO0iQCrYDgWiIbCOQEBJezNIlAKyC4lsgGAjkBweUsTSLQCgiuJbKBQE5AcDlLkwi0Akff//Dz6U+/I6U1/sUNr3bnytl3kPzi4bXb/cK1RDYQyAkILmdpEoFWQHAtkQ0EcgKCy1maRKAVEFxLZAOBnIDgcpYmEWgFBNcS2UAgJyC4nKVJBFoBwbVENhDICQguZ2kSgVZAcC2RDQRyAoLLWZpEoBUQXEtkA4GcgOByliYRaAUE1xLZQCAnILicpUkEWgHBtUQ2EMgJCC5naRKBVkBwLZENBHIC/4M7TXIv+3PS22d24qvdQfL3C/7N5P5i/MLlLE0i0AoIriWygUBOQHA5S5MItAKCa4lsIJATEFzO0iQCrYDgWiIbCOQEBJezNIlAKyC4lsgGAjkBweUsTSLQCgiuJbKBQE5AcDlLkwi0AoJriWwgkBMQXM7SJAKtgOBaIhsI5AQEl7M0iUArILiWyAYCOQHB5SxNItAKCK4lsoFATkBwOUuTCBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIAAAQIECBAgQIDAvyrwDySEJ2VQgUSoAAAAAElFTkSuQmCC",
          "contentDisposition": "inline",
          "contentId": "hero-image@example.com"
        }
      ]
    }
  ]
}
```

**Expected behaviour**

- The outbound MIME has `Content-Disposition: inline` and a matching `Content-ID` so compatible mail clients render the PNG inside the HTML body.
- The HTML body references `cid:hero-image@example.com`; the client should display a 1x1 pixel image.
- The API returns HTTP 201 with a standard `results` array.

## 3. Validation Failure (Malformed Base64)

```json
{
  "messages": [
    {
      "from": "Alerts <alerts@example.com>",
      "to": ["you@example.com"],
      "content": {
        "subject": "Broken Attachment",
        "text": "This request should fail before hitting SES."
      },
      "attachments": [
        {
          "filename": "corrupt.bin",
          "content": "not_base64$$$"
        }
      ]
    }
  ]
}
```

**Expected behaviour**

- The request fails validation before SES is invoked.
- The service responds with HTTP 400 and a message similar to `Attachment corrupt.bin in message 0 does not contain valid Base64 content`.
- No emails are sent and the logger records the rejection.

## Helpful cURL Wrapper

```bash
curl -X POST \
  -H "Content-Type: application/json" \
  -H "x-api-key: <SERVICE_ACCOUNT_KEY>" \
  --data '<JSON_FROM_ABOVE>' \
  http://localhost:3000/v1/emails
```

Swap `<SERVICE_ACCOUNT_KEY>` and the JSON payload as needed for each scenario.
