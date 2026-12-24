# CI, releases, and container images

## CI

GitHub Actions runs `.github/workflows/ci.yml` for pull requests targeting `main` and pushes to `main`. It verifies committed generated code, Go formatting/vet/golangci-lint (`backend/.golangci.yml`)/govulncheck/tests/build, the frontend dependency audit (`pnpm audit`), frontend lint/type checking/tests/build, real-PostgreSQL integration tests, the isolated full-stack Playwright suite, both production Docker images, and the production release bundle. The bundle smoke check starts an extracted deployment with `docker compose up -d`, verifies automatic migration and failure gating, reaches the frontend and proxied readiness endpoint, recreates the backend to verify dynamic nginx resolution, and confirms that only the frontend publishes a port.

CI also runs `make test-migrations` in its own disposable database to exercise goose Up/Down/Up. The production smoke check verifies non-root private-storage writes and that upload envelopes larger than nginx's default reach API authentication. H2D/X1C protocol, reducer, FTPS, archive, and fixture tests use synthetic inputs; private real-fixture replay and read-only printer hardware checks are release evidence recorded separately and must never be inferred from CI. CI uses read-only repository permission. Docker builds use the GitHub Actions BuildKit cache and set `push: false`; a pull request or ordinary commit cannot publish a container image.

## Creating a release

Release only a commit that belongs on `main`:

```sh
git checkout main
git pull
git tag v0.4.0
git push origin v0.4.0
```

The tag starts `.github/workflows/release.yml`. It accepts stable `vMAJOR.MINOR.PATCH` tags and release candidates `vMAJOR.MINOR.PATCH-rc.N`, makes sure the commit was validated by CI (reusing a green run or running the CI workflow, see [Release validation](#release-validation)), confirms that neither immutable `0.4.0` image tag already exists, publishes the images with `GITHUB_TOKEN`, verifies that they are anonymously pullable, and creates the `v0.4.0` GitHub Release with that version's notes from `CHANGELOG.md` plus version-pinned Core and printer-connector Compose bundles. Image digests are shown in the publish-job summaries and in GHCR. A failed validation publishes nothing.

A release candidate such as `v0.19.0-rc.1` goes through the same steps, but its GitHub Release is marked as a pre-release and takes its notes from `[Unreleased]`, because `CHANGELOG.md` keeps the changes there until the stable release. Release candidates are meant for a staging installation: tag `rc.1`, test it, fix and tag `rc.2` if needed, then tag the stable version from the commit that passed.

Semantic versioning uses:

- **PATCH** for backwards-compatible bug fixes;
- **MINOR** for backwards-compatible functionality;
- **MAJOR** for breaking changes.

Versions in the `0.x.y` range are appropriate while Makerspace Core is in active early development.

## Build speed

Image builds do not run tests: CI validates the commit (and a release only publishes a validated commit, see below), so the Dockerfiles only compile.

- **Cross-compilation instead of emulation.** The Go stages (`backend`, `printer-connector`, `local-updater`) use `FROM --platform=$BUILDPLATFORM` and `GOOS=$TARGETOS GOARCH=$TARGETARCH go build`, so a `linux/amd64,linux/arm64` build compiles natively on the runner. goose, which the backend image ships for migrations, is cross-compiled the same way; `oapi-codegen` and `sqlc` exist only in the `development` stage. The frontend installs dependencies and runs Vite once on the build platform (the output is architecture independent); its `nginx` final stage only copies files. QEMU is registered in the release only for the images whose Alpine final stage runs `apk add`/`adduser` (everything except the frontend).
- **BuildKit cache mounts** hold the Go build cache and the pnpm store for local rebuilds. `go mod download` and `pnpm install` stay separate layers keyed by `go.mod`/`go.sum` and the lockfile, which is what the GitHub Actions layer cache (`type=gha`, one scope per component) reuses. Release builds read the scopes written by CI on `main`.
- **Compose-based CI jobs** (generated code, backend integration, end-to-end, production bundle) build their images through `docker compose`/`docker build`. Those jobs first run `docker/build-push-action` for the same Dockerfile target with the same `type=gha` scope; because `setup-buildx-action` makes that builder the default for Compose too, the later build is a cache hit instead of compiling `sqlc`/`oapi-codegen`/goose again. A cache miss only makes the job slower, never different.
- **End-to-end shards.** The Playwright suite is `fullyParallel`, so three shard jobs each start their own isolated stack and run a third of the specs (`PLAYWRIGHT_SHARD`, read by `scripts/test-e2e.sh`). The `End-to-end` check that the ruleset requires is an aggregate job that fails unless all shards pass.
- **Desktop kiosk (macOS).** The job often waits long for a macOS runner, and no deployment depends on the desktop app. It therefore runs only for a pull request that changes `desktop-kiosk/` (or whose changed files cannot be listed) and in a manually started run (Actions > CI > Run workflow, or `gh workflow run ci.yml --ref <branch>`). Pushes to `main` and release validation skip it, and `CI result` counts the skipped job as passed. After changing the Go bridge that the app bundles (`backend/cmd/device-bridge`, `backend/internal/devicebridge`), start a run by hand or run `make test-desktop`. Rust build artifacts are cached.
- **Documentation-only pull requests.** Pull requests always start CI so the required check reports. When every changed file is Markdown or under `docs/`, the `Changed areas` job skips all other jobs, and `CI result` passes. Pushes to `main` still ignore documentation-only commits.
- Apart from the few seconds of `Changed areas`, which every job waits for, jobs in `ci.yml` do not depend on each other. If a job such as `Backend integration` starts late, that is runner queueing, not workflow ordering.
- **Migration lint.** On pull requests the `Backend` job runs `scripts/lint-migrations.sh` (squawk, rules in `.squawk.toml`) on the Up section of new or changed migrations. Lock and concurrent-traffic rules are off because production migrates before the API starts; dropping or renaming columns and tables and adding required columns must be acknowledged with `-- squawk-ignore <rule>` and a reason. Run it locally with `make lint-migrations`.

## Release validation

A release must publish a validated commit. The `Existing CI result` job asks the Actions API for a successful `push` run of `ci.yml` on `main` whose `head_sha` is the tagged commit. If there is one, the `Validate` job is skipped and publishing proceeds; in every other case (CI still running or failed, cancelled, a documentation-only commit that CI ignores, a tag on a commit that was never on `main`, any API error) `Validate` runs `ci.yml` as a push to `main` does, without the macOS desktop job. Publishing requires `Validate` to have succeeded or to have been skipped _because_ that proof exists, so a failed or cancelled validation can never be bypassed. Tagging right after merging therefore still works, only without the shortcut until CI is green; wait for CI on `main` to get the fast release. The arm64 images are compiled from the same sources but, as before, not executed by CI.

## Published images and tags

Images use the repository owner and name dynamically. For this repository, release `v0.4.0` publishes:

```text
ghcr.io/basmatireis/makerspace-core-backend:0.4.0
ghcr.io/basmatireis/makerspace-core-frontend:0.4.0
```

plus the `-printer-connector` and `-local-updater` images with the same tag. Each image gets only its full version tag (`0.4.0`, or `0.4.0-rc.1` for a release candidate), which is immutable; the release workflow refuses to overwrite it. There are no moving tags (no `latest`, minor, major or `edge` tags), so an installation changes only when its compose file names a new version. Tools that watch for new versions compare these tags as semantic versions, where `-rc.N` is a pre-release.

Each release attaches two bundles: `makerspace-core-VERSION-compose.tar.gz` and `makerspace-printer-connector-VERSION-compose.tar.gz` (the local service: connector and go2rtc; see [Hosting](hosting.md)); the release also publishes the `-printer-connector` and `-local-updater` images next to backend and frontend. The Core bundle contains only a `compose.yaml` with the exact immutable application version and a secret-free `.env.example`. Production hosts extract that bundle and do not need a repository checkout. All GHCR packages must be public before releasing; the unauthenticated image check deliberately blocks the GitHub Release otherwise.

Roll back by selecting an older full version tag, such as `0.3.2`, rather than rebuilding or replacing a published version. Application rollback still requires the older binary to be compatible with the deployed database schema; review [Failure and rollback](operations.md#failure-and-rollback).

## GitHub repository configuration

The branch ruleset `main` requires a pull request for every change (no approval needed, so a single maintainer can merge their own), the single successful check `CI result`, and blocks force pushes and branch deletion. `CI result` is the last job of `ci.yml` and fails when any other job failed or was cancelled, so the ruleset does not change when jobs are added, renamed or sharded. Repository administrators may bypass the ruleset only when merging a pull request, never with a direct push. Merged branches are deleted automatically, and auto-merge is available (`gh pr merge --auto --squash`).

GitHub may create GHCR packages as private initially. Set both backend and frontend package visibility to public before the first release. No additional registry secret is required: the publish job alone receives `packages: write`, and the GitHub Release job alone receives `contents: write`.

Every action is pinned to a full commit SHA with its version in a comment; update the SHA and the comment together. Dependabot (`.github/dependabot.yml`) proposes weekly Go, npm, Docker base image and GitHub Actions updates. govulncheck and `pnpm audit` fail the build on newly published advisories that affect the code or its dependencies, so a red run can come from the advisory databases rather than the change itself.
