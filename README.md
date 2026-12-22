# Makerspace Core

[![CI](https://github.com/Basmatireis/Makerspace-Core/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Basmatireis/Makerspace-Core/actions/workflows/ci.yml)
[![Latest release](https://img.shields.io/github/v/release/Basmatireis/Makerspace-Core?sort=semver)](https://github.com/Basmatireis/Makerspace-Core/releases/latest)
[![License](https://img.shields.io/github/license/Basmatireis/Makerspace-Core)](LICENSE)

Makerspace Core is a self-hosted application for running a makerspace. Volunteers can plan staffing for open days, check visitors in at a kiosk, verify acceptance of the current lab rules, and record machine use and material costs. Each installation serves one location.

[Project vision](#project-vision) · [What it looks like](#what-it-looks-like) · [What you can do](#what-you-can-do) · [Run your own instance](#run-your-own-instance) · [Contribute](#development-and-contributions) · [Roadmap](ROADMAP.md)

![Open days page for a spring period: 65 % of supervisor places are filled, 9 open days are short-staffed, and the 18:00 slot on 12 January is marked "1 supervisor missing".](docs/images/open-days.webp)

_Open days: see which shifts are covered and where a supervisor is still missing. All screenshots show fictional demo data._

## In use at HTU Graz

We use Makerspace Core in production at the student-run makerspace of HTU Graz, the Students’ Union at Graz University of Technology in Austria. Around 60 volunteer supervisors help run the space, which welcomes about 60 visitors per month and is growing.

An open day shows how the parts work together:

1. **Before the day**, the open-day page lists every time slot with its supervisors. A slot with an empty supervisor place is marked as short-staffed, and supervisors can sign up for it themselves.
2. **At the door**, visitors check in at a kiosk with a code sent to their email address. If their role requires the lab rules and they have not accepted the current version, the kiosk shows the rules and asks them to confirm.
3. **During the day**, the team can look up which version of the lab rules a person accepted, when, and how. Machine jobs record who used which machine, for how long, and with how much material.

## Project vision

Makerspace Core started as a tool for one makerspace, and parts of it still follow how HTU Graz works. The long-term goal is a configurable open-source platform that other makerspaces, fab labs, universities, and non-profit workshops can run independently and adapt to their own needs.

That goal is ongoing work, not a finished feature. Today the software runs in production at HTU Graz. Other spaces can install it, but should expect to work around some HTU-specific terms, forms, and processes. The roadmap section [Generalization & Adoption by Other Makerspaces](ROADMAP.md#generalization--adoption-by-other-makerspaces) lists what you can already configure and what still has to change.

Two things stay as they are: each makerspace runs its own installation, and HTU Graz remains fully supported. A shared multi-tenant service is not planned.

## What it looks like

### Check visitors in and out

![Visitor kiosk start screen with large Check in and Check out buttons, a price lookup, and a list of the five people currently in the makerspace.](docs/images/visitor-kiosk.webp)

_The kiosk at the entrance: check in, look up prices, and see who is here. Names are shortened to the first name and an initial._

### Record machine use and cost

![Jobs page with print runs reported by machines and a table of jobs. The selected job shows 3 h 25 min of runtime, 113.8 g of ASA and a price of €6.15.](docs/images/machine-logbook.webp)

_The machine logbook: each job has a recipient, an operator, runtime, material, and price. Runs reported by a connected printer can be claimed for a job._

### Keep track of material

![Inventory page with filament spools, the remaining weight of each spool and the printer slot it is mounted in. The selected spool has 533.4 g of 1,000 g left.](docs/images/filament-spools.webp)

_The inventory: see how much filament is left on each spool and which printer it is mounted in._

## What you can do

**As a supervisor or trainee**

- Sign up for open-day shifts and [events](docs/events.md), and subscribe to your shifts in a calendar app.
- Check visitors in and out, and see who is in the space.
- Record [machine jobs](docs/machine-logbook.md), claim print runs, and book material from stock.
- Create [orders](docs/orders.md) from jobs and record cash or card payments.
- Work in [groups](docs/working-groups.md) that look after machines, with tickets, to-dos, purchases, and projects.

**As a visitor**

- Register and check in at the [kiosk](docs/kiosk-attendance-surveys.md) with an emailed code. No password is needed.
- Read and accept the lab rules.
- Look up prices for machine time and material, and send files from your phone where the team allows it.
- Give feedback in [surveys](docs/surveys.md).

**As an operator**

- Plan [open-day periods and weekly series](docs/open-days.md), set [minimum shifts](docs/staffing-and-dashboard.md), and keep [training records](docs/trainings.md).
- Publish new versions of the lab rules and choose per role whether they are required.
- Manage [roles and permissions](docs/authorization.md), [sign-in methods](docs/authentication.md) including passkeys and single sign-on, and an audit log.
- Set [retention periods and handle data-subject requests](docs/privacy-and-retention.md).
- Set prices per user group, and show information on [screens in the space](docs/signage.md).

**With a connected 3D printer (optional)**

The [printer connector](docs/printer-connector.md) records prints from supported printers without manual entry. It reports status, runtime, and material use to the logbook, and can relay the printer camera to your screens. It has adapters for the Bambu Lab H2D and X1 Carbon. The X1 Carbon connection is not yet proven stable in daily use. It only observes: it never starts, pauses, or stops a print. All other machines work with manual entries.

### Good to know before you adopt it

- Versions are still `0.x`. Read the [changelog](CHANGELOG.md) before each upgrade.
- The interface is in English and amounts are in euros. The default cashbook and project request PDFs are German HTU forms. You can edit them as templates.
- Most of the web interface and some emails and documents use the `Europe/Vienna` time zone, whatever you set as `MAKERSPACE_TIME_ZONE`.
- Invoicing requests and working-group projects follow the process of HTU Graz and its accounting office (wiRef). You can leave these parts unused.
- HTU Graz names, colours, and logo are the defaults. You can [replace them in the settings](docs/operations.md#branding-and-legal-configuration).
- Orders are internal records, not legally binding invoices.
- See also the [known limitations](docs/known-limitations.md).

## Run your own instance

You need a server with Docker Compose and a reverse proxy that provides HTTPS. You do not need a copy of this repository.

### Install a release

1. Download `makerspace-core-VERSION-compose.tar.gz` from the [latest release](https://github.com/Basmatireis/Makerspace-Core/releases/latest) and extract it into an empty directory.
2. Create the configuration file:

   ```sh
   cp .env.example .env
   chmod 600 .env
   ```

3. Fill in these values in `.env`:

   | Variable | Value |
   |---|---|
   | `PUBLIC_BASE_URL` | the exact HTTPS address people open, without a path or trailing slash |
   | `POSTGRES_PASSWORD` | a long random password |
   | `AUTH_CHALLENGE_HMAC_KEY`, `PIN_PEPPER`, `APP_ENCRYPTION_KEYS` | three different secrets, each from `openssl rand -base64 32` |

   Keep a protected copy of `.env`. If you lose the encryption keys, stored mail, single sign-on, and printer credentials become unreadable.

4. Start the application. This also applies database migrations:

   ```sh
   docker compose up -d
   ```

5. Point your reverse proxy at `127.0.0.1:8080`. See [reverse proxy and health checks](docs/operations.md#tls-reverse-proxy-and-health).

Read [production operations](docs/operations.md#production-compose-deployment) before you store real data. It covers backups, retention, and recovery.

### Create the first administrator

There is no default account and no public registration page for administrators. Once the application is healthy, run this in the same directory:

```sh
docker compose run --rm --entrypoint /app/admin backend bootstrap-master
```

The command asks for a name, an email address, and a password that is not shown while you type. It never accepts a password as an argument, from a pipe, or from an environment variable. You can safely retry it: it refuses to run once a first administrator ("master") exists. For lost access, see [master recovery](docs/operations.md#master-recovery).

Then sign in and set up [email delivery](docs/operations.md#email-delivery). Kiosk check-in needs it to send codes.

### Update

Back up the database, the private files, and `.env` first. Then extract the new release over the same directory, keep your `.env`, and run `docker compose up -d` again. See [upgrades](docs/operations.md#upgrade-and-stop) and [rollback](docs/operations.md#failure-and-rollback).

### Add the printer connector

You need the separate connector only to connect supported printers or their cameras. It runs on a machine in the same local network as the printers and connects outwards to Makerspace Core, so you do not open any ports in that network.

| Stack | Runs | Where | Release file |
|---|---|---|---|
| `makerspace-core` | web interface, API, PostgreSQL | server or cloud host | `makerspace-core-VERSION-compose.tar.gz` |
| `makerspace-connector` | printer connector and go2rtc for cameras | local network of the makerspace | `makerspace-printer-connector-VERSION-compose.tar.gz` |

The [hosting guide](docs/hosting.md) explains both stacks, all settings, and how to enroll a connector.

## Development and contributions

Contributions are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) leads you from a fresh checkout to your first pull request, and the [roadmap](ROADMAP.md) shows where help is useful.

To try the application locally you need Docker with Compose, Git, and Make:

```sh
cp .env.example .env      # then set POSTGRES_PASSWORD
make migrate-up           # create the database schema
make dev                  # start everything; keep this terminal open
make bootstrap-master     # in a second terminal: create your administrator
make seed-dev             # optional: add fictional demo data
```

Open <http://localhost:5173>. Run `make help` to list all commands.

### How it is built

Makerspace Core is a modular monolith: one Go API, one React application, and one PostgreSQL database per installation.

- **Backend:** Go 1.27 with `net/http`, Chi, pgx, sqlc, and goose; PostgreSQL 18
- **Frontend:** React 19, TypeScript, Vite, IBM Carbon, TanStack Query, and React Hook Form
- **API contract:** OpenAPI 3.0.3 with server code from oapi-codegen and a client from Orval

```text
api/openapi.yaml     HTTP contract; the source for generated code
backend/             Go application, migrations, and SQL
frontend/            React application and generated API client
printer-connector/   printer connector image and Compose stack
local-updater/       optional updater for the connector stack
desktop-kiosk/       optional desktop app for kiosks with hardware such as NFC readers
docs/                architecture and operating documentation
```

Generated Go, TypeScript, and sqlc files are committed but never edited by hand. Change the contract or the SQL query, then run `make generate`.

Every pull request to `main` runs the checks in [CI](docs/ci-cd.md). Releases are published from version tags.

### Documentation

- [All documentation](docs/README.md)
- [Hosting](docs/hosting.md) and [operations](docs/operations.md)
- [Architecture](docs/architecture.md), [development](docs/development.md), and [CI and releases](docs/ci-cd.md)
- [Repository rules](AGENTS.md) and [style guide](docs/styleguide.md)

## License

Makerspace Core is licensed under the [Apache License 2.0](LICENSE). The [NOTICE](NOTICE) file records the project copyright and third-party attributions. Browser builds include the Carbon and IBM Plex notices at `/THIRD_PARTY_NOTICES.txt`.
