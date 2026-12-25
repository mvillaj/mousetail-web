# fellow-es1

An unofficial TypeScript client for the Fellow Espresso Series 1 (ES1) cloud API.

Connect to your Fellow account, discover your machines, and manage extraction profiles programmatically. Originally developed for [Mousetail](https://mousetail.app), an espresso logbook and profile studio.

> This project is not affiliated with, endorsed by, or supported by Fellow Industries. It uses an undocumented API reverse-engineered from the Fellow app's network traffic. The API may change without notice, and its use may be subject to Fellow's terms of service.

## Installation

```sh
npm install fellow-es1
```

Requires Node.js 20 or later. The package is distributed as an ES module and includes TypeScript declarations.

The client is intended for server-side use. Fellow's API does not provide CORS headers, and the package requires control over the `User-Agent` header.

## Quick start

```ts
import { createFellowClient } from 'fellow-es1';

const fellow = createFellowClient({
  userAgent: '<your User-Agent>',
});

const session = await fellow.login(email, password);

const devices = await fellow.listDevices(session);
const es1 = devices.find((device) => device.family === 'espresso');

if (!es1) {
  throw new Error('No ES1 found on this account');
}

const profiles = await fellow.listProfiles(session, es1.id);
```

Fellow's API is particular about the `User-Agent` header. This package does not provide a default value, so you must supply one accepted by the API.

Profiles are returned in Fellow's native format. See [Profile validation](#profile-validation) for how to validate them.

## Session management

The client is stateless. Each authenticated request takes a `FellowSession`, allowing a single client instance to serve multiple accounts.

Access tokens currently expire after 15 minutes. If the session contains a refresh token, it can be renewed without signing in again:

```ts
let session = await fellow.login(email, password);

// Renew the session when the access token expires.
session = await fellow.refresh(session);
```

Token refresh is not automatic. Your application is responsible for managing sessions and storing tokens securely. The client does not retain the account password.

Sign out when you no longer need a session, so its refresh token stops working:

```ts
await fellow.signOut(session);
```

This needs a live access token, so refresh the session first if it has expired. Only this session ends: other sign-ins to the account, such as the Fellow app, carry on. The access token itself keeps working until it expires.

## API reference

| Method | Description |
| --- | --- |
| `login(email, password)` | Authenticate with a Fellow account. |
| `refresh(session)` | Renew an existing session. |
| `signOut(session)` | Revoke a session's refresh token. |
| `listDevices(session)` | List devices associated with the account. |
| `listProfiles(session, deviceId)` | Retrieve extraction profiles for a device. |
| `createProfile(session, deviceId, payload)` | Create a custom extraction profile. |
| `updateProfile(session, deviceId, profileId, payload)` | Update an existing profile. |
| `deleteProfile(session, deviceId, profileId)` | Delete a profile. |
| `shareProfile(session, deviceId, profileId)` | Generate a `brew.link` sharing URL. |
| `setActiveProfile(session, deviceId, profileId)` | Select a profile on an ES1. |

Only custom profiles should be modified or deleted. Your application is responsible for checking whether a profile is editable before making changes.

## Client options

| Option | Default | Description |
| --- | --- | --- |
| `userAgent` | Required | User-Agent header sent with each request. |
| `host` | Fellow's API gateway | Override the API host, for example to use a trusted proxy. |
| `fetch` | Global `fetch` | Provide a custom fetch implementation. |
| `timeoutMs` | `20000` | Request timeout in milliseconds, per attempt. |

Requests that receive a `408` or `500`–`504` response are retried up to three times.

## Profile validation

The client works with Fellow's native profile format, represented by the `Es1WireProfile` type. Mapping profiles to and from your application's data model is up to you.

The `listProfiles()` method returns unvalidated data so that changes to Fellow's response format do not cause the request itself to fail.

Two Zod schemas are provided for validation:

- `es1WireProfileReadSchema` validates profiles returned by Fellow while preserving unrecognized fields.
- `es1WireProfileSchema` validates outgoing profile payloads and removes read-only fields such as `id` and `version`.

### Reading profiles

```ts
import { es1WireProfileReadSchema } from 'fellow-es1';

const rawProfiles = await fellow.listProfiles(session, es1.id);

const profiles = rawProfiles.flatMap((item) => {
  const result = es1WireProfileReadSchema.safeParse(item);

  return result.success ? [result.data] : [];
});
```

### Creating a copy of a profile

```ts
import {
  CUSTOM_FOLDER,
  es1WireProfileSchema,
} from 'fellow-es1';

const original = profiles[0];

if (original) {
  const payload = es1WireProfileSchema.parse({
    ...original,
    title: 'My custom profile',
    folder: CUSTOM_FOLDER,
  });

  await fellow.createProfile(session, es1.id, payload);
}
```

### Checking editability

```ts
import { isEditable } from 'fellow-es1';

const customProfiles = profiles.filter(isEditable);
```

## Profile constraints

Fellow's API and the ES1 impose several constraints on extraction profiles.

- **Folders:** Write profiles to `CUSTOM_FOLDER` (`custom`). Factory profiles and Fellow Drops should not be modified or deleted. The `profileOrigin()` and `isEditable()` helpers treat unrecognized folders as non-editable.
- **Text:** The ES1 supports plain ASCII text. Use `toMachineText()` to convert profile names and notes, or `isMachineText()` to check compatibility.
- **Pre-infusion:** Hold pressure accepts whole numbers from 1–9 bar, fill flow ranges from 1–6.5 ml/s, and duration ranges from 1–120 seconds.
- **Version:** Profile versions are managed by Fellow and should not be included in outgoing payloads.

Validate outgoing profiles with `es1WireProfileSchema` before sending them to the API.

## Error handling

Non-successful HTTP responses throw a `FellowApiError` containing the response status, body, request path, and any validation message returned by Fellow.

Do not log or display `error.body`: Fellow's responses can include a refresh token. It is left out of `error.message` and of the error when logged.

```ts
import { FellowApiError } from 'fellow-es1';

try {
  await fellow.createProfile(session, es1.id, payload);
} catch (error) {
  if (error instanceof FellowApiError) {
    console.error(error.status, error.reason ?? error.message);
  } else {
    throw error;
  }
}
```

Network errors and request timeouts propagate to the caller.

The `isSessionExpired()` helper can be used to identify HTTP `401` responses, and `tokenLifetime()` extracts the issue and expiration dates from an access token.

## Acknowledgments

Inspired by [fellow-aiden](https://github.com/9b/fellow-aiden), an unofficial Python client for the Fellow Aiden brewer.

This package is developed and maintained as part of [Mousetail](https://github.com/mvillaj/mousetail-web).

## License

MIT
