# Changelog

## 0.1.1

Updated the README a bit.

## 0.1.0

First release.

- `createFellowClient` for Fellow's ES1 cloud API: sign-in, token refresh, devices, and profile list, create, update, share and delete. The client is stateless, and `userAgent` is required.
- `FellowApiError` for refusals, with Fellow's `status`, `body` and `reason`.
- The ES1 wire format as zod schemas and types: `es1WireProfileSchema` for payloads, and `es1WireProfileReadSchema` for what Fellow returns.
- Helpers: `profileOrigin`, `isEditable`, `toMachineText`, `isMachineText`, `classifyDevice`, `isEspressoDeviceId`, `tokenLifetime`, `isSessionExpired`.
