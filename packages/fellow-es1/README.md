# fellow-es1

An unofficial TypeScript client for the cloud API behind the Fellow Espresso Series 1 (ES1).

> **Unofficial.** This package is not affiliated with, endorsed by or supported by Fellow Industries. It talks to an undocumented API worked out by observing the Fellow app's own traffic. Fellow can change or close that API at any time, and using it may be against Fellow's terms of service. You are responsible for how you use it.

It follows the approach of [fellow-aiden](https://github.com/9b/fellow-aiden), the Python client for the Fellow Aiden brewer, with three differences:

- **Stateless.** The client keeps no session. Every call takes a `FellowSession`, so one client can serve many accounts, and the password is used only to sign in.
- **Refresh tokens.** Access tokens last 15 minutes. `refresh()` renews one with the refresh token instead of signing in again.
- **Errors are thrown.** A non-2xx answer throws `FellowApiError` with Fellow's `status` and `body`. Network failures and timeouts are thrown as they come.

The client speaks Fellow's own profile format (`Es1WireProfile`). Converting it to and from your app's model is up to you.

## Use

The client runs server-side only: the API sends no CORS headers, and browsers do not let scripts set a `User-Agent`.

```ts
import { createFellowClient, isEditable, type Es1WireProfileRead } from 'fellow-es1';

const fellow = createFellowClient({
  // Required. Fellow's API is picky about the User-Agent, and this package ships none.
  userAgent: '<the User-Agent to send>',
});

const session = await fellow.login(email, password);
const [es1] = (await fellow.listDevices(session)).filter((d) => d.family === 'espresso');
const profiles = (await fellow.listProfiles(session, es1.id)) as Es1WireProfileRead[];
const mine = profiles.filter(isEditable);
```

| Option      | Default              | Notes                                         |
| ----------- | -------------------- | --------------------------------------------- |
| `userAgent` | none (required)      | Sent on every request.                        |
| `host`      | Fellow's AWS gateway | Override to go through a proxy.               |
| `fetch`     | global `fetch`       | Looked up on each request.                    |
| `timeoutMs` | 20000                | Per attempt. 5xx and 408 are retried 3 times. |

## What the API accepts

- **Folders.** Write only into `CUSTOM_FOLDER` ("custom"). Factory profiles and Drops are not yours to change. `profileOrigin` and `isEditable` fail closed: an unknown folder reads as factory.
- **Text.** The ES1 shows only plain ASCII. `toMachineText` converts a name or notes, and `isMachineText` tells you whether that is needed.
- **Ranges.** Pre-infusion hold pressure is 1-9 whole bar, fill flow is 1-6.5 ml/s, and duration is 1-120 s. Fellow rejects whatever is out of range, and `FellowApiError.reason` carries its complaint.
- **Version.** Never send `version`: it is managed by Fellow.

## License

MIT
