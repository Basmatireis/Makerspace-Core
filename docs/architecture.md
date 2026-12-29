# Architecture and domain model

## System shape

One deployment serves exactly one makerspace/location. The system is a modular monolith composed of a React browser application, one Go API process, and one PostgreSQL database. Modules share a process and database but expose behavior through explicit service boundaries. There is no multi-tenancy, queue, Redis, distributed cache, or eventual-consistency layer.

The browser calls relative `/api/v1` routes. In development Vite proxies `/api` to the Go container. PostgreSQL is reachable only as the transactional store. Development invokes goose explicitly. In production, the backend container entrypoint runs goose before replacing itself with the API process; a migration failure therefore prevents the API from starting. The API binary never changes the schema itself.

## Backend boundaries

Business features own their service, repository/query, domain model, and tests. The modules include people, accounts, auth, authorization, roles, audit, managed devices, attendance, surveys, notifications, files/storage, Lab Rules, OIDC, SCIM, visitor enrollment, supervisors, Open Days, the machine logbook, and Orders/payment/external-invoicing records. A single thin `httpapi` adapter implements the generated strict interface and delegates business behavior to those feature services; it owns only transport mapping, cookies, and HTTP middleware. Shared platform code is limited to configuration, database setup, HTTP/error plumbing, logging, and optional telemetry integration. Periodic background jobs run through one scheduler in `internal/platform/scheduler`; each run takes a PostgreSQL advisory lock, so several API replicas never run the same job at once.

Within a feature:

1. A generated strict OpenAPI interface defines transport inputs and outputs.
2. The handwritten HTTP adapter validates transport concerns, maps domain/transport values and safe errors, and delegates immediately.
3. A feature service enforces business rules, permissions, and transaction boundaries.
4. A feature repository or sqlc query performs explicit PostgreSQL operations.
5. The mutation and its audit event commit in the same transaction.

OpenAPI-generated types, domain types, and sqlc rows remain separate. Feature modules must not import each other's persistence packages. Cross-feature orchestration belongs in a service with narrow, concrete collaborators; cyclic package dependencies are not allowed.

## Current domain model

```text
Person 1 ─── 0..1 Account 1 ─── * AuthIdentity(password | oidc)
   │                 │                    ├── 0..1 PasswordCredential
   │                 │                    └── 0..1 PINCredential
   │                 ├── * Session
   │                 └── * AuthChallenge
   ├── * PersonRole * ─── 1 Role
   │                           └── * RolePermissionGrant
   ├── 0..1 private profile-image File
   └── * LabRulesRequest ─── 1 immutable published LabRulesVersion ─── 1 PDF File

DeviceType 1 ─── * ManagedDevice
     ├── * RolePermissionGrantDeviceType * ─── 1 RolePermissionGrant
     └── * VisitorEnrollmentContext
ManagedDevice ─── 0..1 SessionPolicy ─── * Session policy snapshot
Person 1 ─── * Visit ─── optional check-in/out ManagedDevice
Visit ─── * SurveyInvitation ─── 1 immutable SurveyVersion ─── * SurveyQuestion
SurveyInvitation ──redeems── SurveyResponse ─── * SurveyAnswer

SCIMConnector 1 ─── * SCIMUserMapping ─── 1 Person/Account
OIDCProvider 1 ─── * OIDC AuthIdentity

AuditEvent records an actor type and references an actor account and resource by nullable/minimal identifiers.

OpenDayPeriod 1 ─── * OpenDay 1 ─── 2 StaffRequirement
                              │              ├── * eligible Role
                              └── * Assignment ─── 1 Person

AcademicBreak provides independently versioned calendar context.

Process 1 ─── * Machine 1 ─── * MachineJob ─── * MaterialUsage ─── 1 Material
                                      │     │                              │
                                      │     └── * immutable PricingSnapshot│
                                      └── customer Person xor Organization │
Material 1 ─── 1 transactional Balance ─── * immutable InventoryTransaction
MachineJob / manual service ─── * immutable OrderItem ─── 1 Order
Order ─── * immutable PaymentAllocation ─── 1 Payment
Order ─── * ExternalInvoiceRequest ─── recipient/service snapshot + evidence events

PricingGroup 1 ─── * PricingRule (own rates)
      └── optional default assignment for Person or Organization
```

- **Person** is the human/business record and owns Roles and other Makerspace policy state. It has a UUIDv7, required first and last names, optional email, phone, matriculation number, a `member_since` date (default: creation day; changed only with `people.update.all`), and a private normalized profile-image File. At least one of email or phone must remain non-null. The old `photo_reference` field is preserved as read-only legacy metadata.
- **Account** is the optional application-access record for one Person. It owns authentication identities, sessions, and access lifecycle—not domain Roles. Its active/inactive lifecycle is independent of authentication methods: an active Account without a usable method is valid but cannot sign in. It has an enabled/disabled wire status and optimistic-concurrency version; disabling it revokes active sessions.
- **AuthIdentity** represents a password email or exact OIDC issuer/subject pair. A Person with an Account has exactly one email, the Account's password login email: `people.email` mirrors it and both change in one transaction (login-email update, Account creation, SCIM, OIDC JIT, visitor enrollment). A plain Person update of such an email is rejected with `email_managed_by_account`. People without an Account keep a free contact email. Accounts that predate this rule and could not adopt their Person email (none, non-ASCII or already used by another login) have `loginEmail: null` and are flagged in the UI.
- **PasswordCredential** contains only the dedicated password hash and reset-required state. Its absence means no password has been set.
- **Session** stores digests of opaque session and CSRF tokens, the account/identity, authentication method, ordered assurance, idle and absolute expiry, optional elevation expiry, and revocation state.
- **AuthChallenge** stores only a keyed code digest, expiry, attempts, single-use state, target account/identity, and non-secret delivery outcome for invitations, email verification, password reset, PIN setup, and emailed sign-in codes.
- **Role** is operator-configurable and assigned to a Person whether or not that Person has an Account. Each independently identified permission grant is global, valid on any authenticated managed device, or restricted to selected device types, and specifies minimum assurance. `master` is the sole protected system role; its permissions are computed from the application registry as global at minimum low assurance rather than copied into grant rows.
- **DeviceType** is administrator-maintained classification data used by scoped role grants; authorization never hard-codes names such as Reception or Laser Terminal.
- **ManagedDevice** stores a reusable device identity, its type, token digest, expiration/revocation state, throttled last-seen time, and optimistic version. It never authenticates a user.
- **SessionPolicy** defines idle and absolute server-side limits plus the post-session destination. A Session snapshots the effective policy and binds to the authenticated ManagedDevice when present; an unregistered browser uses the single database default without becoming a ManagedDevice.
- **Visit** is attendance state for an existing Person. Credential verification for check-in does not issue an application Session. Admission reuses Lab Rules evaluation; a person who must confirm the current version confirms it themselves while checking in.
- **Survey** owns immutable published versions, typed ordered questions, and a post-visit Trigger. Delivery identity stays on the invitation; an anonymous response is stored separately without a Person foreign key.
- **AuditEvent** contains a durable actor type (`user`, `system`, or historical `unknown`), an action, resource type/ID, nullable actor account, time, nullable HTTP request ID, changed field names, source, and selected non-sensitive metadata. Actions remain stable lowercase dot-separated domain/entity/action identifiers.
- **OpenDayPeriod** owns an inclusive local-date range and follows `draft ↔ staffing ↔ published → archived`. Backward transitions retain schedules and assignments; archive remains final and read-only. Its version serializes schedule edits and lifecycle changes.
- **OpenDay** stores UTC instants, a scheduled/cancelled state, an optimistic version, and a manager-only note. Each Open Day has stable supervisor and trainee requirements. Person assignments remain as history if eligibility Roles later change.
- **AcademicBreak** is operator-maintained inclusive date context. Public holidays are computed offline from pinned country/subdivision configuration.
- **Machine** has a versioned type and truthful administrative status. **MachineJob** records its UTC interval, source, review state, nullable customer/operator references, typed material usage, and immutable pricing-snapshot revisions.
- **Material** has one transactionally maintained balance and an immutable inventory ledger. Job confirmation and corrections lock materials deterministically and commit stock, price, job, and audit effects atomically.
- **PricingGroup** holds what differs from the normal prices of the default group. It resolves explicitly, from the organization or its kind, from the person's roles in the order of the groups, or to the default. Exact-decimal runtime/material rules are copied into immutable job snapshots; price changes are made on the Order.

**Orders** preserve internal service/financial snapshots and separate immutable Payments/allocation history from wiRef requests. Makerspace-Core does not issue invoices. Job corrections remain operational; charge corrections use full reversal/replacement. Anonymous job confirmation and paid immediate checkout share one database transaction. See [Orders](orders.md) for states, integrity, and retention boundaries.

UUIDv7 values are generated in application code. Timestamps use UTC `timestamptz`. Mutable people, accounts, and roles use a monotonically increasing version; Person membership changes use the Person version, and clients submit `expectedVersion`. Stale writes fail with HTTP 409 and the stable `stale_write` code. Person deletion and Person-role removal lock the Person before the last-master advisory lock and any attached Account. Login/session creation and security-sensitive Account mutations serialize on the Account row, preventing an in-flight login or password change from escaping a concurrent disable, identity change, administrative password action, or reset.

## Privacy and deletion

Person and Account records have genuine hard-delete paths. Deleting a Person cascades its Roles, Account, identity, credential, sessions, reset token, and assignments. Deleting only an Account retains the Person and their Roles. A Person with an Account requires both `people.delete` and `accounts.delete` to delete. Merging duplicates (`people.merge`, see [people-merge.md](people-merge.md)) re-points every reference to the target and then hard-deletes the duplicate People and Accounts. Data-subject requests (access exports and erasure) orchestrate the same deletion through `internal/subjectrequests`, with per-category subject handlers registered in the privacy registry (see [privacy-and-retention.md](privacy-and-retention.md#data-subject-requests)).

Audit rows do not hold actor names, target names, before/after PII snapshots, or arbitrary metadata. The one kind of before value they keep is financial: edits and deletions of cash register entries record the entry's reference and its previous kind, amount, time and reason (validated formats, never notes). A user actor retains `actor_type=user` when deletion sets its Account foreign key to null; system activity has no Account ID, and `unknown` is reserved for ambiguous migrated history. Resource IDs remain context-only UUIDs without retaining the deleted record. The audit read projection may resolve current names for a small allowlist of resource relationships. Those labels change when current records are renamed and disappear after deletion; the UI then presents the resource type and shortened opaque ID. Passwords, hashes, session/reset tokens, cookies, authorization headers, and request bodies are never written to logs or audit metadata.

## API contract and generated code

[`api/openapi.yaml`](../api/openapi.yaml) is the canonical REST contract at `/api/v1`. oapi-codegen produces Go models and strict Chi interfaces; Orval produces the fetch client and TypeScript models. Handlers implement generated interfaces, but generators never create business logic or persistence code. sqlc generates database bindings from reviewed SQL.

The contract uses lower-camel JSON properties. Optional nullable PATCH properties preserve omitted versus explicit `null`; generated Go configuration must retain this distinction. Error responses have the stable `{code, message, details, requestId}` envelope and never expose SQL/internal errors.

## Deliberate non-goals

The schema and code contain no general Trainings, Rental, or general-purpose document signing placeholders. Machine-logbook and attendance statistics are purpose-built operational reports, not a generic analytics platform. A Lab Rules confirmation records that a person confirmed a version themselves (checkbox in the app, at the kiosk or at enrollment); older confirmations record a supervisor's verification of a signed paper. Neither stores a drawn signature. SCIM supports Users only—Groups, Roles, and entitlements are deliberately unsupported. Visitor enrollment is available only on explicitly approved managed-device types and never creates a generic public registration route.

Visitor enrollment contexts pin the applicable Lab Rules version at creation. Their state and PDF reference that exact immutable version, even if another version becomes current while the visitor is enrolling; completing enrollment records the visitor's confirmation of it, and when it is no longer current at that moment the submission is refused with `lab_rules_changed` so the kiosk shows the new version. Device eligibility, enabled state, allowed methods, and initial-role configuration are still checked at submission; pinning the document does not freeze security configuration.
