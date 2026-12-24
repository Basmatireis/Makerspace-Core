# Roadmap

This page shows where Makerspace Core is heading and where help is useful. It has no dates and promises no versions. Released changes are in the [changelog](CHANGELOG.md), and bugs and smaller requests are in the [issues](https://github.com/Basmatireis/Makerspace-Core/issues).

- [In progress](#in-progress)
- [Next priorities](#next-priorities)
- [Generalization & Adoption by Other Makerspaces](#generalization--adoption-by-other-makerspaces) (long-term focus)
- [Longer-term ideas](#longer-term-ideas)

## In progress

Work with an open pull request:

- **One status per machine.** Set "Working", "Limited", "Maintenance", or "Out of order" in one place, and see it everywhere the machine appears. [#201](https://github.com/Basmatireis/Makerspace-Core/pull/201)
- **Events redesign.** Add attendees, sign-up rules per position, and control over what the public event page shows. Draft: [#196](https://github.com/Basmatireis/Makerspace-Core/pull/196)

## Next priorities

### Reliable printer connections

The connector has adapters for the Bambu Lab H2D and X1 Carbon. It reconnects by itself and keeps events while the network is down. The X1 Carbon connection is not yet proven stable in daily use. Some of its steps, including recovery after a disconnect, are [documented as not yet verified on hardware](docs/printer-connector.md#offline-artifact-and-fixture-diagnostics).

- **Open:** verify the documented hardware assumptions, test interrupted connections at every stage of a print, and support more printer models.
- **Done when:** the docs list each supported model with what was verified on real hardware, and automated tests show that a connection lost before, during, or at the end of a print neither loses nor duplicates a run.

### Better material tracking per print and spool

The connector already reports material per print, and the logbook books it from the mounted spool. Some prints still end without a usable amount, for example when the print file cannot be retrieved or a reported line has no spool.

- **Open:** reduce the cases that need manual correction, and define what happens when a print uses more than the spool holds. [#51](https://github.com/Basmatireis/Makerspace-Core/issues/51)
- **Done when:** the behaviour for each case is documented and covered by a test, and staff can see why an amount is missing.

### Targeted tests for permissions and security

An [automated test](backend/tests/integration/authorization_sweep_test.go) already calls every operation that needs a session as a person without permissions, and expects a refusal.

- **Open:** cover people who hold some permissions but not the right one, access to other people's data, and hidden sensitive fields just as systematically. Update vulnerable dependencies of the desktop kiosk. [#167](https://github.com/Basmatireis/Makerspace-Core/issues/167)
- **Done when:** each operation that reads or changes another person's data has a test for allowed and refused access.

### Easier installation, updates, and handover

Installing and updating take one Compose command, but the operator has to assemble the backup, restore, and handover steps from several documents.

- **Open:** write one guide for setup, backup, restore, and update checks, plus a handover checklist for new volunteer operators.
- **Done when:** someone who did not set up the installation can restore a backup and install an update on a test server using only that guide.

### Easier start for contributors

- **Open:** keep a small set of well-described [good first issues](https://github.com/Basmatireis/Makerspace-Core/labels/good%20first%20issue), and fix the unclear steps new contributors report in [CONTRIBUTING.md](CONTRIBUTING.md).
- **Done when:** a new contributor can get from a fresh checkout to a passing local check without asking for help.

### Usability

- Fix [layout problems on phones](https://github.com/Basmatireis/Makerspace-Core/issues/54), starting with [tables](https://github.com/Basmatireis/Makerspace-Core/issues/62) and [button groups](https://github.com/Basmatireis/Makerspace-Core/issues/63).
- Let each kiosk [scale its text and controls](https://github.com/Basmatireis/Makerspace-Core/issues/122).
- Show the lab rules [as readable text, with machine briefings at check-in](https://github.com/Basmatireis/Makerspace-Core/issues/174).

## Generalization & Adoption by Other Makerspaces

Makerspace Core was built for the makerspace of HTU Graz. The long-term goal is a platform that other makerspaces, fab labs, universities, and non-profit workshops can run and adapt without changing the code.

Three principles guide this work:

- **HTU Graz stays fully supported.** Where it makes sense, HTU-specific features become optional integrations or settings instead of being removed.
- **One installation per makerspace.** The modular monolith stays. A multi-tenant service is not planned.
- **Small steps.** Each change must work for the existing installation, including its data.

### Where things stand

This overview is based on the code of version 0.22.0.

| Area | You can already configure | Still tied to HTU Graz or Austria |
|---|---|---|
| Branding | Organization and application names, logos, favicon, backgrounds, four brand colours, imprint, and privacy policy | HTU names, logo, and colours are the defaults, also in the [page title](frontend/index.html) that shows before the settings load. Exported calendars carry an HTU Graz [product identifier](backend/internal/calendarfeed/ics.go). |
| Roles and permissions | Permissions of every role except `master`, and any number of extra roles | The membership roles Supervisor, Trainee, and Visitor have [fixed names](docs/staffing-and-dashboard.md#membership). Every person holds exactly one. |
| Organizational structure | Working groups, organizations, and staffing rules | Budgets assume that money comes ["From HTU"](frontend/src/features/workinggroups/BudgetPage.tsx). Project forms offer only [HTU unit types](backend/internal/workinggroups/projects_types.go). |
| Workflows | Spending limits for projects and offers, and notification rules | Project approval includes a fixed step at the HTU accounting office, called [wiRef](docs/working-groups.md#projects). |
| Invoicing | Whether requests are mailed to wiRef, the recipient, and the texts | wiRef is part of the [API](api/openapi.yaml), the data model, and the interface, not a replaceable integration. |
| Documents | All PDF templates, with drafts, versions, and your own images | The default cashbook and project request are [German HTU forms](backend/internal/pdftemplates/engine/builtin). HTU letterhead artwork is built in. |
| Prices and payments | Pricing groups per role or organization, and prices for time and material | The [database accepts only euros](backend/migrations/00027_orders.sql). Payments are recorded as cash, card, or a wiRef invoice. |
| Language and region | Public holidays by country and region, and the server time zone | The interface is only in English, without a translation layer. `Europe/Vienna` is fixed in the [frontend](frontend/src/app/dateTime.ts) and in some [emails](backend/internal/notifications/service.go) and documents. |
| Machines | Any machine type with manual entries, and your own processes and measures | Automatic recording exists only for two Bambu Lab printers. The process setting knows only one integration, `fdm_printer`. |
| Setup | [Export and import](docs/configuration-transfer.md) of most settings between installations | There is no guided first setup and no neutral starting configuration. |

### Work packages

1. **Find and remove fixed assumptions.** Keep the table above up to date and turn each entry into an issue.
   _Done when_ a new installation shows no HTU name, logo, address, or form unless the operator chooses it.
2. **Language and region.** Use the configured time zone everywhere, add a translation layer with English and German, and make the number format and currency configurable.
   _Done when_ an installation outside Austria shows correct local times in the interface, emails, and documents, and people can switch between English and German.
3. **Organization, roles, and permissions.** Make the names of membership roles, funding sources, and unit types configurable.
   _Done when_ an operator can describe their own organization in the settings. Permission checks must keep using registered permissions, not role names.
4. **Adaptable workflows.** Make approval steps for purchases and projects configurable, with the HTU process as one available setup.
   _Done when_ a makerspace without an external accounting office can approve a project from start to finish.
5. **Separate institution-specific integrations.** Put wiRef behind a clear boundary in the code, so that it can be switched off or replaced.
   _Done when_ no wiRef term appears in the interface while the integration is off, and the HTU workflow still passes its tests.
6. **Pricing, billing, and payments.** Make payment methods and the invoicing process configurable.
   _Done when_ an operator can choose which payment methods and which invoicing process staff see.
7. **Machines from any manufacturer.** Document the connector's [adapter interface](backend/internal/printerconnector/adapter.go), and extend it beyond 3D printers.
   _Done when_ a contributor can add an adapter by following the guide, without changing Core for a single manufacturer.
8. **Simple first setup.** Offer a neutral starting configuration and guide the first administrator through the required settings.
   _Done when_ a new operator can go from an empty server to a first open day without editing the database or the code.
9. **Documentation for independent operation.** Cover self-hosting, updates, migrations, and maintenance without assuming knowledge of the HTU installation.
   _Done when_ a makerspace outside HTU Graz has installed and updated its own instance with the documentation alone.
10. **Room for other makerspaces to contribute.** Collect requirements from other spaces in issues, and document how to add an optional integration.
    _Done when_ a change proposed by another makerspace has been released.

Do you run a makerspace and want to try the software? [Open an issue](https://github.com/Basmatireis/Makerspace-Core/issues/new) and describe what would have to be different for your space. That helps to decide which package comes first.

## Longer-term ideas

These ideas are not planned in detail:

- Return an unpaid order to draft instead of reversing it. [#100](https://github.com/Basmatireis/Makerspace-Core/issues/100)
- Let operators repair failed file deletions, and prune expired sign-in data. See [known limitations](docs/known-limitations.md).
- Test single sign-on and SCIM with more identity providers.
