# Operations

## First master bootstrap

Apply migrations before bootstrap. There is no default credential, public registration, or HTTP bootstrap endpoint.

```sh
make migrate-up
docker compose --profile tools run --rm --build admin bootstrap-master
```

The CLI requires an interactive TTY and prompts for first name, last name, one email address (login email and person email), and a non-echoed password. It does not accept passwords through flags, standard input, or environment variables. It creates the Person, Account, email/password identity, credential, master assignment, and secret-free audit event in one transaction.

Bootstrap locks the relevant database state and refuses to create a second “first” master if a master assignment already exists. A failed command leaves no partial Person or credential.

## Master recovery

Recovery is a local, deliberate administrative CLI workflow for an installation with no enabled master Account. It is never remotely exposed:

```sh
docker compose --profile tools run --rm --build admin recover-master
```

The command prompts for the existing target account's login email and a twice-entered, non-echoed password on its TTY. It runs only when no enabled master remains, enables the selected Account, provisions its password, assigns master, revokes stale sessions/reset tokens, and records an `admin_cli` audit event without secrets. Run it only with database-level administrative authority and record the operational reason outside the application if organizational policy requires it.

The three account-access commands have deliberately different scopes:

- `bootstrap-master` creates the first Person, Account, password identity, and Master assignment. It refuses once a Master assignment exists.
- `recover-master` repairs an existing Account only when no enabled Master remains; it enables that Account and assigns Master.
- `reset-password` changes only the local-password method of one unambiguously identified existing Account. It does not create a Person or Account, change status, or change the Person's Roles, and it works while an enabled Master exists.

For an enabled existing Account whose local password must be reset, run:

```sh
make admin ARGS='reset-password'
```

The command requires a TTY, prompts for the existing login email or identifier, and reads the new password twice without echo. Password arguments, environment variables, and piped stdin are not accepted. It preserves Person data and Roles, PIN/OIDC identities, revokes the Account's sessions, invalidates outstanding password reset/setup challenges, and records a secret-free `admin_cli` audit event. Ambiguous identifiers abort without changes.

## Cleanup and retention

`admin cleanup` runs the retention engine from the command line. Each category with an active retention policy is cleaned according to that policy; every other category keeps its legacy period (expired and revoked sessions, expired password-reset tokens and pending sign-in state, and the periods from `AUDIT_RETENTION`, `EVENT_SIGNUP_RETENTION` and the code), using the same queries as before. Each run is recorded and appears in the execution history of Settings › Data › Privacy & data retention.

```sh
docker compose --profile tools run --rm --build admin cleanup
```

Flags:

- `--dry-run` reports what would change without changing anything;
- `--category <id>` limits the run to one data category (repeatable, for example `--category audit.events`);
- `--audit-before <RFC 3339>` sets a one-off audit cutoff (non-secret), overriding the period from `AUDIT_RETENTION`; it is refused while audit events follow an active policy, which is changed in the privacy settings instead:

```sh
docker compose --profile tools run --rm --build admin cleanup --audit-before 2026-01-01T00:00:00Z
```

The output lists the run and one line per category with its affected count and status.

Audit retention must be based on a documented organizational/legal purpose. The initial default is `AUDIT_RETENTION=8760h` (365 days), and cleanup removes older events without retaining full before/after PII snapshots. Confirm this period against local policy before production use. `AUDIT_RETENTION=0` is the deliberate opt-out for installations whose confirmed policy requires externally managed retention; it must not arise from a missing configuration value. Test the policy on a backup before the first production audit purge.

Due post-visit survey emails are sent automatically by the API process every minute (`SURVEY_DELIVERY_INTERVAL`, a Go duration; `0` disables the loop), so no scheduler entry is needed any more. Claims are concurrency-safe across API replicas and retry failed or stale deliveries up to the configured database limit. The manual command remains available, for example when the loop is disabled:

```sh
docker compose run --rm --entrypoint /app/admin backend deliver-surveys --limit 100
```

External Event signup contact snapshots and management-token digests default to a 180-day retention period after an Event is completed or cancelled (`EVENT_SIGNUP_RETENTION=4320h`). The same cleanup erases those fields transactionally, retains only non-PII staffing history and any still-linked Person ID, and records a privacy-minimized audit event. Set `EVENT_SIGNUP_RETENTION=0` only as an explicit opt-out backed by the installation's documented retention policy.

Visits are not retained after check-out: the check-out transaction rolls the visit into non-identifying UTC daily attendance aggregates, keeps the person's last visit date and deletes the visit; voiding deletes an open visit ([details](kiosk-attendance-surveys.md#visits-are-anonymized-at-check-out)). Open Visits are never removed by retention cleanup.

Automatic policy runs are off by default. The scheduler then runs only the legacy routines for in-app notifications, announcements, printer telemetry and timelapses. Review the seeded retention policies in Settings › Data › Privacy & data retention (tab Retention policies) and confirm each period against the operating record before relying on them; an active policy replaces the legacy period of its category. See [Retention policies](privacy-and-retention.md#retention-policies) and [Scheduler and legacy behaviour](privacy-and-retention.md#scheduler-and-legacy-behaviour).

Person and Account deletion remains a separate authorized product operation. Hard deletion cascades credentials and sessions rather than retaining PII under a soft-delete flag. Audit actor references become null and resource UUIDs remain non-PII context.

Application-log and backup retention are separate deployment policies; neither inherits the 365-day audit default. Before production, the operator must record and approve all three periods:

- **Audit events:** confirm or replace the application default above.
- **Application logs:** configure the deployment platform's rotation and deletion period to the shortest duration needed for diagnosis. Logs are disposable, must keep the documented PII/secret exclusions, and must not be treated as an audit archive.
- **Database backups:** define encrypted backup frequency, retention, access control, restore testing, and final expiry. Backups can temporarily retain records that were hard-deleted from the live database, so the policy must also describe how deletion and legal-retention obligations apply to backup generations.

No production deployment is ready until these values and owners are explicit in that deployment's operating record. Repository defaults cannot decide the makerspace's legal or organizational obligations.

The privacy registry documents every personal-data category, its owner module and its legacy default period, so the installation's retention can be reviewed in one place; data-subject requests (access exports and erasure) are handled in Settings › Data › Privacy & data retention › Data requests. Note that backups can still hold data erased on request; the backup policy above must say how long. See [Privacy registry, retention and data-subject requests](privacy-and-retention.md).

Application-log and backup retention are separate deployment policies; neither inherits the 365-day audit default. Before production, the operator must record and approve all three periods:

- **Audit events:** confirm or replace the application default above.
- **Application logs:** configure the deployment platform's rotation and deletion period to the shortest duration needed for diagnosis. Logs are disposable, must keep the documented PII/secret exclusions, and must not be treated as an audit archive.
- **Database backups:** define encrypted backup frequency, retention, access control, restore testing, and final expiry. Backups can temporarily retain records that were hard-deleted from the live database, so the policy must also describe how deletion and legal-retention obligations apply to backup generations.

No production deployment is ready until these values and owners are explicit in that deployment's operating record. Repository defaults cannot decide the makerspace's legal or organizational obligations.

Each category, its owner module and its legacy period are listed in [Privacy registry, retention and data-subject requests](privacy-and-retention.md#handled-categories), so the installation's retention can be reviewed in one place.

## Production Compose deployment

This section is the Core stack in detail; [Hosting](hosting.md) gives the overview of both stacks (Core, and the local service with the printer connector and go2rtc) and the development commands.

Every GitHub Release includes `makerspace-core-VERSION-compose.tar.gz`. This is a standalone deployment bundle: it contains a conventional `compose.yaml` pinned to that exact immutable frontend/backend release and a secret-free `.env.example`. A production host needs Docker Compose and this bundle, not a repository checkout or build toolchain. The release images are public and require no registry login.

Extract the archive into an otherwise empty deployment directory, then prepare the installation-specific configuration once:

```sh
cp .env.example .env
chmod 600 .env
```

Populate all required blank values in `.env`: `PUBLIC_BASE_URL` is the exact HTTPS browser origin without a path or trailing slash; `POSTGRES_PASSWORD` is a long random database password; `AUTH_CHALLENGE_HMAC_KEY`, `PIN_PEPPER`, and `APP_ENCRYPTION_KEYS` are independent base64-encoded random secrets. Generate each with `openssl rand -base64 32`. The first two need at least 32 decoded bytes; each encryption key must be exactly 32 bytes. Keep them stable across restarts and include them in the protected recovery configuration. Losing the PIN pepper invalidates PIN verification; losing encryption keys prevents decryption of OIDC/SMTP secrets and active OIDC flows. The optional `MAKERSPACE_IMAGE_PREFIX` override supports an approved public registry mirror while retaining the `-backend` and `-frontend` image-name suffixes. The production stack runs on a named Compose network with the fixed subnet `MAKERSPACE_NETWORK_SUBNET` (default `172.30.240.0/24`), and `HTTP_TRUSTED_PROXIES` defaults to that subnet: the bundled nginx and a TLS proxy on the Docker host (which reaches the published port through the network's gateway) are trusted, so rate limits and audit records see the real client address. Add your proxy's CIDR only if it reaches the backend another way. This default is safe only while the frontend port stays loopback-only or firewalled, because anything that reaches nginx directly could otherwise supply its own `X-Forwarded-For`. `SIGNAGE_PAIRING_ALLOWED_CIDRS` and `DEVICE_PAIRING_ALLOWED_CIDRS` optionally restrict display and kiosk pairing to given client networks; see `docs/signage.md` and `docs/managed-devices.md`.

`APP_ENV=production`, `SESSION_COOKIE_SECURE=true`, the backend listen address, and all internal service addresses are fixed in the Compose file. Do not weaken those settings through a deployment override.

### First deployment

Approve the audit, application-log, and backup retention policies above before creating live data. Start the complete deployment from its bundle directory:

```sh
docker compose up -d
```

Compose pulls missing images and waits for healthy PostgreSQL. The backend container waits up to a minute until it can connect (on a new volume PostgreSQL restarts once after initializing), runs `goose up` and starts the API process only after migration succeeds; the frontend starts only after the backend is healthy. The deployment defines and runs exactly three containers: database, backend, and frontend. The API binary itself never applies or reverts migrations.

Inspect startup and automatic migration state with:

```sh
docker compose ps
docker compose logs backend frontend
```

If migration fails, the backend exits before the API starts and the frontend cannot pass its backend-health dependency. The backend restart policy retries startup, leaving the migration error inspectable in `docker compose logs backend`. Correct the database or release issue and run the same startup command again.

Create the first master only after the migrated application is healthy:

```sh
docker compose run --rm --entrypoint /app/admin backend bootstrap-master
```

The same entrypoint override supports deliberate recovery and cleanup operations:

```sh
docker compose run --rm --entrypoint /app/admin backend recover-master
docker compose run --rm --entrypoint /app/admin backend reset-password
docker compose run --rm --entrypoint /app/admin backend cleanup
```

Verify that every database-referenced private file exists in the configured storage backend and still matches its recorded size and SHA-256 digest:

```sh
docker compose run --rm --entrypoint /app/admin backend verify-files
```

The command is read-only. It exits unsuccessfully and prints only opaque File IDs when an object is missing or corrupt; it does not expose storage keys, filenames, or creator data.

Back up the private file store alongside PostgreSQL. New local-storage volumes are owned by the unprivileged API user. Existing volumes retain their permissions when images change; verify their ownership and write access during an upgrade. Custom S3 endpoints must use HTTPS in production. The bundled nginx allows the API's 513 MiB maximum request envelope for connector-streamed 3MF archives; any external ingress must allow the same endpoint size. The API still enforces 512 MiB for connector artifacts and the smaller feature-specific JSON, image, and PDF limits.

## Signage and the local service

Digital signage ([signage](signage.md), [player setup](signage-player.md)) needs no extra services. Core settings:

- `HTTP_TRUSTED_PROXIES`: defaults to the Compose network (see above). If your proxy reaches the backend another way and is not trusted, every client appears as the proxy and the per-client limits (pairing, polling, failed connector authentications) throttle every display and connector together.
- `SIGNAGE_PAIRING_ALLOWED_CIDRS` (optional, comma-separated CIDRs): restricts `POST /public/signage/pairing` to the makerspace network; other clients get 403 `pairing_network_denied`.
- `DEVICE_PAIRING_ALLOWED_CIDRS` (optional, comma-separated CIDRs): the same for kiosk pairing codes (`POST /public/managed-devices/pairing`); see `docs/managed-devices.md`.
- `APP_ENCRYPTION_KEYS`: without it printer access codes cannot be stored, so no camera can be relayed.
- Camera video: Core relays it between the printer connector and the signage players over websockets, in one API process (an in-memory relay; no Redis or queue). The reverse proxy must pass websockets for `/api/v1/signage/player/cameras/*/stream` and `/api/v1/printer-connector/self/stream-*` and must not cut idle connections within minutes; see [Hosting](hosting.md#reverse-proxy-and-websockets). The API server clears its write deadline on these connections.

The optional local service (the printer connector and its go2rtc) runs on a computer in the makerspace network as its own Compose stack (`printer-connector/`) with its own `.env`; variables, enrollment, ports and upgrades are in [Hosting](hosting.md), camera streaming and its security model in [Printer connector](printer-connector.md#camera-streaming). The connector's credential expires after 90 days and is rotated by the connector itself.

## SCIM connectors

An administrator with `scim.manage` creates a connector under **Settings → Access & identity → Single sign-on** (tab **SCIM provisioning**; `/settings/single-sign-on?tab=scim`). Its bearer token is displayed exactly once, stored only as a digest, and must be copied directly into the provisioning system. Tokens have an explicit expiry and can be rotated or revoked without changing the connector URL, `/api/v1/scim/v2`.

SCIM supports discovery plus User create, get, list/filter, replace, patch, and delete. Groups, Roles, entitlements, Makerspace profile images, matriculation numbers, local Roles, device constraints, and Lab Rules confirmations are outside the SCIM contract. Binding a connector to an OIDC provider makes its scoped `externalId` that provider's subject; no email/name/phone correlation occurs. If SCIM provisioned a duplicate Person before an established local record was identified, run the UI preflight and resolve every reported preservation conflict before executing its atomic reconciliation.

## Controlled visitor kiosks

An administrator with `visitor_enrollment.manage` selects the approved managed-device types (a newly enrolled visitor becomes a Visitor, whose permissions are edited like any role's) under **Settings → Access & identity → Devices & sessions → Visitor sign-up**. A registration starts only at a kiosk of such a type whose check-in methods include the emailed code: an address that is no account's login email gets a registration code there, and entering it opens the enrollment context (see [kiosk attendance](kiosk-attendance-surveys.md#visitor-enrollment-steps)). The `/visitor-enrollment` endpoints also validate the native managed-device header or HttpOnly browser device cookie. The frontend never submits a Role ID.

Each kiosk enrollment context is short-lived, device-bound, CSRF-protected, and one-use. Final submission requires a real profile image (on kiosks that can take or upload one), an email address verified with a mailed code on the same context, and, when the visitor role asks for the Lab Rules, the visitor's acceptance of the pinned version, which records their confirmation. Visitor Accounts are active immediately and sign in at the kiosk with a code mailed to that address; enrollment needs working mail delivery. Authentication does not admit a visitor: the managed-device-only admission action returns admitted, warning, or blocked and records nothing. A blocking Role remains blocked until the person confirms the current version themselves.

## Email delivery

Transactional email is configured in **Settings → Communication & appearance → Email delivery** by an Account holding `mail.manage`. SMTP host, port, TLS mode, username, password, sender identity, and the public application URL are stored in PostgreSQL. The SMTP password is encrypted with the configured application encryption key, is write-only in the API, and is never returned to the browser. Leaving the password field empty preserves the current ciphertext.

Mail settings are applied dynamically; changing them does not require restarting the API. SMTP settings are deliberately absent from `.env` and Compose. `APP_ENCRYPTION_KEYS` remains deployment configuration in production because a database must not contain both ciphertext and the key that decrypts it. Development and test instances use a fixed development-only key when none is supplied.

When mail is disabled, an authorized administrator can still issue an invitation or password reset from a member's Authentication actions. The UI displays the one-time setup link exactly in that response so it can be copied to the intended recipient through a trusted channel. Anonymous forgot-password requests remain enumeration-safe and never return a code or link. A configured provider that fails delivery reports an error instead of silently exposing the secret.

## Branding and legal configuration

An administrator holding `branding.manage` configures the installation-wide identity under **Settings → Communication & appearance → Branding & legal**. The initial row preserves the bundled HTU Graz Makerspace names, four brand colors, symbol, and the workshop background image (`/brand/bg-makerspace.webp`, shown faintly behind the staff pages and the password-reset and setup pages and inverted in dark mode; while the authentication background is the bundled one, the sign-in page shows its animated drawing of the machines instead). Imprint and privacy default independently to empty internal pages that display a neutral not-configured notice; the application does not invent legal text. The same page holds the playful dashboard greetings (`funGreetings`, up to 50 of 120 characters, `{name}` for the first name; four English defaults) and how many of a hundred dashboard visits show one (`funGreetingShare`, default 10; 0 turns them off), see [Personal dashboard](staffing-and-dashboard.md#personal-dashboard). Existing configurable Roles do not receive this permission during migration, while `master` receives it through the registry.

Identity, colors, inactive legal drafts, and the active internal/external modes are stored in PostgreSQL and protected by optimistic version checks. External legal URLs are rendered as links and are never fetched by the API. Transactional email reads the current application name at send time, so an identity change applies without an API restart or frontend rebuild.

Custom logo, compact-logo, favicon, application-background, and authentication-background files use the configured local or S3 file store. Each slot distinguishes the bundled default, a custom file, and an intentional removal. The API validates the actual bytes, dimensions, and size rather than trusting extensions or request MIME types; accepted SVGs are reduced to a strict passive allowlist. Back up these files together with the database. A configuration relink and its privacy-minimized audit event commit together; replaced custom objects are hard-deleted after the new link succeeds.

Public configuration and legal JSON use `Cache-Control: no-cache` so browsers revalidate them. Active custom assets have SHA-256 versioned URLs, a one-year immutable cache policy, ETags, and `nosniff`; SVG responses additionally receive a restrictive CSP. A former digest stops resolving as soon as the corresponding slot no longer links it. When an external proxy or CDN is used, preserve these response headers and do not rewrite content-addressed asset paths.

### TLS reverse proxy and health

The frontend defaults to `127.0.0.1:8080` for a reverse proxy on the Docker host. Configure that proxy to terminate HTTPS and forward the complete site—not a separate API origin—to the frontend port. Preserve the public `Host`, append the client address to `X-Forwarded-For`, and send `X-Forwarded-Proto: https`. Keep port 8080 loopback-only or protected by a firewall; never publish the backend or PostgreSQL ports.

nginx sends the browser security headers from `frontend/nginx/`: a Content-Security-Policy without inline scripts and with `frame-ancestors 'none'` (it may frame HTTPS pages, because a kiosk shows an external imprint or privacy policy in a dialog; the signage player has its own, stricter policy: connections to its own origin only, which covers the camera websocket), `Strict-Transport-Security`, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy: same-origin`, `Permissions-Policy` (camera for visitor photos only) and `Cross-Origin-Opener-Policy`. Preserve them in an external proxy or CDN. Every API response is `Cache-Control: no-store` unless it is public configuration, legal text or a content-addressed asset; throttled requests carry `Retry-After` with the window of the limiter that fired.

If the reverse proxy itself runs in a container, adapt the example to attach it to the Compose network or deliberately override `FRONTEND_BIND_ADDRESS`. Binding to `0.0.0.0` makes unencrypted HTTP reachable on every host interface unless the host firewall prevents it.

Check the complete request path through nginx after deployment:

```sh
curl --fail http://127.0.0.1:8080/
curl --fail http://127.0.0.1:8080/api/v1/health/live
curl --fail http://127.0.0.1:8080/api/v1/health/ready
```

Use the configured `FRONTEND_PORT` instead of 8080 when overridden. Liveness reports that the API process runs; readiness additionally checks PostgreSQL.

### Upgrade and stop

Back up PostgreSQL and confirm restore readiness before each upgrade. Download the newer release bundle and extract its `compose.yaml` and `.env.example` over the deployment directory; keep the populated `.env`. The new Compose file carries the new immutable image version. Upgrade application containers and the schema with the same command used for initial startup:

```sh
docker compose up -d
```

Stopping the stack preserves the named PostgreSQL volume:

```sh
docker compose down
```

Do not add `--volumes` unless deliberate, irreversible database deletion is intended. The expected load is a handful of concurrent users: run one backend process with its conservative pgx pool. Domains, certificates, reverse-proxy products, backup infrastructure, and any external OTLP collector remain site-specific responsibilities.

## Staging copy of production data

A staging installation may hold a copy of production only after `admin anonymize-for-staging` has run on it. The command rewrites the whole database it is pointed at in one transaction and refuses to start unless `--confirm-irreversible-anonymization` is given and `PUBLIC_BASE_URL` is a loopback origin (production always serves a public one). Run it against a throwaway copy, never against a database a running installation uses; it needs to own the tables (or be a superuser) because the immutability triggers of booked records are switched off while their free text is rewritten.

```sh
DATABASE_URL=postgres://…/copy PUBLIC_BASE_URL=http://localhost:8080 admin anonymize-for-staging --confirm-irreversible-anonymization
```

What happens:

- **People** get a fake first and last name chosen by their ID (the same person gets the same name on every refresh) and an email `first.last.<tag>@example.invalid`; phone, matriculation number, photo reference and profile image are cleared. Login identities follow the new email. Order and invoice snapshots, contacts and external event sign-ups get fake names and addresses too.
- **Credentials and tokens** are deleted: passwords, PINs and their identities, passkeys, TOTP secrets, recovery codes, sessions, reset tokens, pending sign-ins, calendar feed links, visitor enrollment contexts, survey links, connector enrollments and credentials, signage pairing requests. Device tokens are replaced by random digests, so devices, printer connectors and signage displays stay listed but must be paired again with staging.
- **Production's identity provider and secrets**: OIDC providers, SCIM connectors and their users are deleted; the SMTP password and the printers' stored access codes, encrypted with production's `APP_ENCRYPTION_KEYS`, are cleared. Mail goes to staging's Mailpit (`mailpit:1025`, no TLS, sender `makerspace-staging@example.invalid`) and the wiRef recipient becomes `wiref@example.invalid`.
- **Free text written about people** is cleared or replaced by a neutral text: notes and reasons on jobs, runs, spools, inventory, visits, trainings, Lab Rules confirmations, open days, excusals, room access, payments, cash records, invoice requests and order lines, job titles, event task titles, survey free-text answers and run file names. Catalog content stays: machines, materials, trainings, events' public texts, signage, branding, privacy texts and notification rules.
- **History** is deleted: the audit log (one event records the anonymization), notifications and their deliveries, inbox, printer live status, connector activity and discovery, data subject requests. Printer event payloads, print file metadata and printer error contexts are cleared.
- **Files**: blobs are never copied. Files that belong to people (profile images, event attachments, subject request exports) are deleted with their rows; system files (Lab Rules PDFs, print files and previews, timelapses, media, branding) keep their metadata under a neutral name, so their downloads and previews fail on staging.
- **Running prints**: recorded runs still running when the copy was made end at their last report with an unknown result, because staging's connector does not know them.

Every table and every column that can hold text is classified in `backend/internal/staginganonymizer/treatments.go`. `TestStagingAnonymizerCoversEverySchemaColumn` fails when a migration adds a table or a text column that is not classified there, and a unit test refuses to keep a column the privacy registry declares as personal unless the exception is listed with its reason.

Afterwards nobody can sign in. The command prints the login emails of every master (a master who used only OIDC gets a password identity); give one of them a password with the interactive `admin reset-password`. The infra repository's `refresh-staging-data` job runs the whole refresh on the VM.

## Failure and rollback

Application rollback is safe only while its binary remains compatible with the migrated schema. Prefer forward fixes for data-bearing migrations. For production, restore `compose.yaml` from the previous immutable release bundle and run `docker compose up -d`; backend startup only applies missing forward migrations and never silently downgrades the schema. Revert a production migration only after reviewing its Down section and confirming that losing new schema/data is acceptable. `make migrate-down` remains the development-stack helper for deliberate manual work from a repository checkout.

Account disablement, password set/reset, and Person Role changes take effect through database-backed authorization on the next request. Deleting an Account retains its Person and Roles. If access is lost, use the recovery CLI rather than direct table edits. Never extract or manually alter password hashes or session/reset token digests.

Migration 00024 moves the only Role-membership source from Accounts to People and renames `accounts.roles.assign` to `people.roles.assign`. Its Down migration refuses to run while any role-bearing Person has no Account, preventing silent membership loss.

## Identity and visitor semantic migrations

Migration 00016 adds the pinned Lab Rules version to enrollment contexts. Existing unfinished contexts cannot prove the displayed version and are invalidated; kiosks must start a new enrollment. Migration 00017 binds sensitive OIDC flows to a session and adds reauthentication flows. Pending old linking flows are discarded. Existing OIDC sessions retain login validity, but their previous callback timestamp no longer serves as recent-authentication proof: reauthenticate before linking or other freshness-gated operations. Session cookies, credentials, Roles, and existing confirmation evidence are preserved.

Both Down paths invalidate incompatible transient flows before removing their new fields. Production still applies migrations through the existing entrypoint; no database reset or automatic provider-wide session revocation is introduced.
