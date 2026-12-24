# Contributing to Makerspace Core

Thank you for helping. This guide takes you from a fresh checkout to your first pull request. You do not need a printer, a kiosk, or access to a running makerspace.

- [Find something to work on](#find-something-to-work-on)
- [Set up your environment](#set-up-your-environment)
- [Make a change](#make-a-change)
- [Run the right checks](#run-the-right-checks)
- [Open a pull request](#open-a-pull-request)
- [Report a bug](#report-a-bug)
- [Report a security problem](#report-a-security-problem)

## Find something to work on

- Look for open issues labelled [good first issue](https://github.com/Basmatireis/Makerspace-Core/issues?q=is%3Aissue%20state%3Aopen%20label%3A%22good%20first%20issue%22). If there are none, small documentation fixes and missing tests are good starting points.
- The [roadmap](ROADMAP.md) shows the larger goals.
- For a new feature or a larger change, open an issue first so that we can agree on the scope before you write code.

## Set up your environment

You need Git, Make, and Docker with Compose. Go, Node.js, and PostgreSQL run in containers. Ports 5173, 8080, and 5432 must be free on your machine. You can change them in `.env`.

1. Fork the repository on GitHub, then clone your fork:

   ```sh
   git clone https://github.com/YOUR-USERNAME/Makerspace-Core.git
   cd Makerspace-Core
   ```

2. Create your local configuration:

   ```sh
   cp .env.example .env
   ```

   Set `POSTGRES_PASSWORD` in `.env` to any local password made of letters and digits. Git ignores this file.

3. Create the database schema. In development, migrations never run by themselves:

   ```sh
   make migrate-up
   ```

4. Start the database, backend, and frontend. Keep this terminal open:

   ```sh
   make dev
   ```

5. In a second terminal, create the first administrator. The command asks for a name, an email address, and a password:

   ```sh
   make bootstrap-master
   ```

6. Optional: add fictional demo data. Do this after step 5. Otherwise the demo data creates an administrator of its own, and `make bootstrap-master` refuses to run.

   ```sh
   make seed-dev
   ```

7. Open <http://localhost:5173> and sign in. Administrators have to set up a second factor, such as an authenticator app, before they get full access.

The frontend reloads when you save. After a change to Go code, run `docker compose restart backend`. `make down` stops everything and keeps your data. After you pull new changes, run `make migrate-up` again.

To work on the printer connector, see [printer connector in development](docs/hosting.md#printer-connector-in-development). Its [simulator](docs/printer-connector.md#local-simulator-workflow) replaces a real printer.

## Make a change

Create a branch for your change:

```sh
git switch -c fix-short-description
```

Read [AGENTS.md](AGENTS.md) for the architecture, security, and privacy rules, and the [style guide](docs/styleguide.md) for code conventions. Both apply to people and coding agents. `make install-hooks` adds quick checks before each commit.

### Change the API or a database query

The API contract, the SQL queries, and the code generated from them must match:

1. Edit the source: [`api/openapi.yaml`](api/openapi.yaml) for the API, or the `queries.sql` file of the feature under `backend/internal/`.
2. For a schema change, add a new migration in `backend/migrations/` with `Up` and `Down` sections. Never edit a migration that is already on `main`.
3. Regenerate the code:

   ```sh
   make generate
   ```

4. Look at the result with `git diff`. It should contain only changes that follow from your edit. Commit the generated files together with the source.

Never edit generated files by hand. `make check-generated` tells you whether they are up to date.

### Protect personal data

- Use invented names and addresses such as `alex@example.org` in tests, screenshots, and issues.
- Never commit `.env` files, passwords, tokens, access codes, serial numbers, or database dumps.
- Do not attach raw printer logs or print files. They can contain access codes and project names. For printer messages, use the [sanitizer](docs/development.md#bambu-fixtures-and-offline-diagnostics) and check its output before you share it.

## Run the right checks

Run the checks that match your change. CI runs them all again on your pull request.

| You changed | Run locally | Needs |
|---|---|---|
| Documentation | `git diff --check`; preview the Markdown and click your links | nothing else |
| Frontend | `make check-frontend` | Docker |
| Frontend behaviour in the browser | `pnpm test:e2e` in `frontend/` ([setup](docs/development.md#browser-end-to-end-checks)) | Node.js 26, pnpm 11, and Chromium on your machine |
| Backend | `make check-backend` | Docker |
| Backend with database, API, or permissions | also `make test-integration` | Docker; uses a separate test database |
| Migration | also `make test-migrations` and `make lint-migrations` | Docker; uses a separate, disposable database |
| API contract or SQL query | also `make check-generated` | Docker |
| Printer connector code | `make check-backend`; the connector is part of the Go module | Docker, no printer |
| Printer connector Compose files | `make test-printer-connector-compose` | Docker |
| Desktop kiosk | `make test-desktop` | Rust, Go, Node.js 26, and pnpm on your machine |

`make test` runs only the unit tests and is the fastest first check. `make check` runs the generated-code, backend, and frontend checks together. It does not include the integration or browser tests.

CI also builds the production images and tests the release bundle. Pull requests that change only Markdown or files under `docs/` skip the code checks. No automated check covers documentation links, so please check them yourself. CI does not test with real printers. If you tested with one, name the model and what you tried in the pull request.

For a visible change, also open the page in a browser, once at normal width and once at phone width.

## Open a pull request

1. Keep it small: one topic per pull request.
2. Add or update tests when behaviour changes. A change to permissions needs one test for allowed and one for refused access.
3. Update the documentation. If users or operators will notice the change, add a line under `[Unreleased]` in [CHANGELOG.md](CHANGELOG.md).
4. Push the branch to your fork and open a pull request against `main`.
5. Describe the problem, your solution, and which checks you ran. Link the issue. Add screenshots with invented data for visible changes.

The project uses the [Apache License 2.0](LICENSE). As its section 5 describes, contributions you submit are licensed under the same terms.

## Report a bug

Search the [existing issues](https://github.com/Basmatireis/Makerspace-Core/issues) first. A good report contains:

- what you did, step by step
- what you expected, and what happened instead
- the version, shown on the About page, and your browser
- the error code and technical details, if the app shows an error screen

Remove names, email addresses, and internal addresses from logs and screenshots.

## Report a security problem

Please do not open a public issue for a vulnerability. [Report it privately on GitHub](https://github.com/Basmatireis/Makerspace-Core/security/advisories/new) instead. Only the maintainers can see your report. Do not include real personal data or working credentials.
