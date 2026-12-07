# IZAKHONO ONE API error contract

The API returns stable public error codes and HTTP statuses. Internal provider messages, SQL text, credentials and stack traces must never be returned to clients.

| Error code | HTTP | Meaning |
|---|---:|---|
| `owner_authentication_required` | 401 | Missing, invalid or expired owner identity |
| `forbidden` | 403 | Owner is authenticated but lacks permission |
| `not_found` | 404 | Requested account or metrics source does not exist |
| `invalid_input` | 400 | Invalid metrics import or marketing provider input |
| `provider_configuration_missing` | 409 | Provider OAuth app is not configured |
| `provider_unavailable` | 502 | External OAuth provider rejected or failed token exchange |
| `owner_email_verification_required` | 403 | Owner email is not verified |
| `owner_account_link_requires_existing_owner_credential` | 409 | First account link requires the existing owner credential |
| `owner_credential_email_mismatch` | 403 | Existing owner credential does not match verified email |
| `owner_account_inactive` | 403 | Linked owner account is not active |
| `owner_account_identity_mismatch` | 403 | Verified identity does not match the linked account |
| `owner_account_recovery_failed` | 503 | Atomic account recovery could not be completed |
| `backend_unavailable` | 503 | Auth or database dependency could not be reached or returned an unavailable response |
| `invalid_request` | 400 | Request body is not valid JSON or a declared validation error |

Unknown exceptions map to `500 internal_error`. Do not add provider response bodies or exception messages to public responses.

This contract is source-only until separately reviewed and approved. It does not alter the deployed Edge Function.
