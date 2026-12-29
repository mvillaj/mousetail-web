# Mousetail

[![CI](https://github.com/mvillaj/mousetail-web/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/mvillaj/mousetail-web/actions/workflows/ci.yml)
[![CodeQL](https://github.com/mvillaj/mousetail-web/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/mvillaj/mousetail-web/actions/workflows/codeql.yml)
[![Quality Gate Status](https://sonarcloud.io/api/project_badges/measure?project=mvillaj_mousetail-web&metric=alert_status)](https://sonarcloud.io/summary/new_code?id=mvillaj_mousetail-web)
[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)

An open-source espresso logbook and profile studio built with the **Fellow Espresso Series 1** in mind.

I started Mousetail as a way to log my espresso shots and experiment with pressure profiles on my ES1. You can use it to dial in a coffee, keep track of recipes, compare grind settings, and create profiles to send to your Fellow account. Shot logging and coffee management work with other espresso machines, too.

**Live:** [mousetail.app](https://mousetail.app)

![Mousetail](docs/images/wordmark.svg)

## Features

- **Shot logging:** Record dose, yield, extraction time, temperature, pre-infusion, grind setting, and taste.
- **Bookoo scales:** Connect a Themis Ultra over Bluetooth to watch the weight and flow as a shot pours, fill in its yield and keep the curve beside the profile's planned pressure, in Chrome or Edge on a computer or Android. The Themis Mini uses the same messages but hasn't been tested.
- **Dial-in coach:** Get a suggestion for one adjustment to make on your next shot based on extraction time and taste.
- **Grinder calibration:** Compare grind settings across grinders using estimated micron equivalents, with support for custom grinders and calibration.
- **Coffee library:** Manage your coffees, import details from a roaster's website, bag text or a photo of the bag, and share or clone coffees through Explore.
- **Profile studio:** Build multi-stage pressure profiles with a live pressure curve, starting from scratch or from Fellow's factory profiles.
- **Profile suggestions:** Generate a starting profile based on a coffee's roast, process, altitude, and tasting notes.
- **Fellow integration:** Connect your Fellow account to send custom profiles to your ES1.

Mousetail can also be installed as a progressive web app (PWA). An internet connection is required to log shots and access your data.

## Technical highlights

### Fellow integration

Fellow's cloud API is not publicly documented. I built on reverse-engineering work for the Fellow Aiden ([fellow-aiden](https://github.com/9b/fellow-aiden) and [fellow-aiden-ts](https://github.com/simmerkaer/fellow-aiden-ts)) and inspected traffic from the Fellow iOS app to identify the ES1 endpoints and profile format.

The integration runs through a server-side adapter and requires explicit opt-in. Session tokens are encrypted at rest and deleted when the integration is disabled.

### Grind normalization

Grinder settings aren't standardized. Mousetail uses a linear calibration model to translate grinder-specific settings into estimated microns, making it possible to compare shots across grinders. Built-in calibrations are based on community estimates and can be refined using two reference points.

Each shot stores its micron equivalent at the time it was logged, so recalibrating a grinder doesn't change historical shot data.

### Profile generation

Profile suggestions use a deterministic baseline derived from Fellow's factory roast profiles and the characteristics of the coffee. Claude makes limited adjustments to that baseline and explains the result.

Generated and manually created profiles use the same shared validation schema. Suggestions open in the editor for review rather than being saved or sent automatically. Validation uses published machine limits where available; other bounds are inferred from factory profiles and identified in the UI.

### Coffee data extraction

When importing a coffee from a URL, the server extracts relevant page content and prioritizes structured product data before passing it to Claude. Fetches are restricted to public HTTP(S) addresses, including redirect destinations. Fields inferred by the model are flagged for review before saving.

## Tech stack

- **Frontend:** React, TypeScript, Vite, custom SVG charts
- **Backend:** Node.js, Express, SQLite (`node:sqlite`)
- **Shared:** TypeScript models and Zod validation schemas
- **Authentication:** Clerk
- **AI:** Anthropic Claude
- **Testing:** Node.js test runner, Vitest, Playwright
- **CI/CD:** GitHub Actions, Fly.io

## Getting started

Requires Node.js 22.9 or newer and a [Clerk](https://clerk.com) application for authentication.

```bash
cp .env.example .env
corepack enable pnpm
pnpm install
```

Fill in the Clerk keys in `.env`, then run:

```bash
pnpm seed  # Load demo data
pnpm dev   # API on :4000, frontend on :5173
```

Open [http://localhost:5173](http://localhost:5173) and create an account. The seed data populates Explore with demo content; your own bench starts empty.

### Configuration

See [`.env.example`](.env.example) for the full list of environment variables.

- Clerk credentials are required to run the app.
- `ANTHROPIC_API_KEY` enables coffee imports from URL or text and profile suggestions. Both features have configurable daily spending limits.
- `BREWLAB_ENCRYPTION_KEY` is required to connect a Fellow account.

The Fellow and AI integrations are optional.

## Project structure

```text
packages/shared/    Shared types, schemas, registries and espresso logic
packages/fellow-es1/ Unofficial client for Fellow's ES1 cloud API (MIT)
server/             Express API, SQLite, authentication and Fellow integration
client/             React application and SVG charts
e2e/               Playwright browser tests
```

## Development

```bash
pnpm test          # Unit tests
pnpm typecheck     # TypeScript checks
pnpm lint          # ESLint
pnpm format        # Prettier
pnpm test:e2e      # Browser tests
```

End-to-end tests require a Clerk development instance and Chromium (`pnpm exec playwright install chromium`). They run against a separate database and disable AI features.

See [DEVELOPMENT.md](DEVELOPMENT.md) for additional setup, testing, migrations, release procedures, and implementation notes.

## Fellow disclaimer

Mousetail is an independent project and is not affiliated with, endorsed by, or supported by Fellow Products. The optional Fellow integration uses a private API that may change or stop working without notice. Changes made through the integration can reach your real machine; use it at your own risk.

## License

Copyright (C) 2026 Michael Villafuerte. Licensed under the [GNU Affero General Public License v3.0](LICENSE). If you run a modified version of this app as a network service, you must offer its users the corresponding source.

Contributions are welcome under the terms in [CONTRIBUTING.md](CONTRIBUTING.md).

## Trademark

The Mousetail name and logo are trademarks of Michael Villafuerte. The AGPL covers the code, not the name or logo. A fork or hosted copy must use a different name and logo, and must not suggest it is Mousetail or endorsed by it.
