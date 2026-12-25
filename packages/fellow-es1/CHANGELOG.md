# Changelog

## 0.3.0

- `setActiveProfile(session, deviceId, profileId)` selects a profile on an ES1, factory profiles and Drops included.
- `deleteProfile` sends a `settingsVersion` for an ES1 profile. Fellow is reported to refuse the delete without one.

## 0.2.0

- `signOut(session)` revokes a session's refresh token. Other sign-ins to the account carry on.
- `FellowApiError` no longer puts Fellow's whole answer in `message`, only its `reason`, and `body` is left out when the error is logged or serialized. Fellow's refusals can carry a refresh token.

## 0.1.1

Updated the README a bit.

## 0.1.0

First release.

- `createFellowClient` for Fellow's ES1 cloud API: sign-in, token refresh, devices, and profile list, create, update, share and delete. The client is stateless, and `userAgent` is required.
- `FellowApiError` for refusals, with Fellow's `status`, `body` and `reason`.
- The ES1 wire format as zod schemas and types: `es1WireProfileSchema` for payloads, and `es1WireProfileReadSchema` for what Fellow returns.
- Helpers: `profileOrigin`, `isEditable`, `toMachineText`, `isMachineText`, `classifyDevice`, `isEspressoDeviceId`, `tokenLifetime`, `isSessionExpired`.
