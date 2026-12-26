-- +goose Up
-- The whole way of the money through HTU: its forms with digital signatures, budgets that are independent of the
-- group, projects of events, and purchases that can be changed instead of asked for again.
--
-- Money is numeric(20,2) euros. Person references are SET NULL.

-- Where the money of a project or an event comes from: the budget of a group (not necessarily the group that does
-- it), the part of the period that is kept back for everybody, or not this budget at all. A budget group cannot be
-- deleted by the foreign key alone; the application moves its budgets to 'shared' first.
ALTER TABLE working_group_projects
    ADD COLUMN budget_source text NOT NULL DEFAULT 'shared' CHECK (budget_source IN ('group', 'shared', 'external')),
    ADD COLUMN budget_group_id uuid REFERENCES working_groups(id) ON DELETE RESTRICT,
    ADD COLUMN event_id uuid REFERENCES events(id) ON DELETE SET NULL,
    ADD COLUMN awareness_file_id uuid UNIQUE REFERENCES files(id) ON DELETE SET NULL,
    ADD COLUMN advance_returned_at timestamptz,
    ALTER COLUMN group_id DROP NOT NULL,
    DROP CONSTRAINT working_group_projects_status_check,
    ADD CONSTRAINT working_group_projects_status_check
        CHECK (status IN ('draft', 'submitted', 'returned', 'declined', 'wiref', 'running', 'completed', 'stopped')),
    DROP CONSTRAINT working_group_projects_goal_check,
    ADD CONSTRAINT working_group_projects_goal_check CHECK (length(goal) <= 2100);

UPDATE working_group_projects
SET budget_source = CASE WHEN paid_from = 'external' THEN 'external' ELSE 'group' END,
    budget_group_id = CASE WHEN paid_from = 'external' THEN NULL ELSE group_id END,
    -- One text says what a project is for; it goes on the form as it is.
    goal = btrim(goal || CASE WHEN goal <> '' AND benefit <> '' THEN E'\n' ELSE '' END || benefit);

ALTER TABLE working_group_projects
    ALTER COLUMN budget_source DROP DEFAULT,
    ADD CONSTRAINT working_group_projects_budget_check CHECK ((budget_source = 'group') = (budget_group_id IS NOT NULL));

CREATE INDEX working_group_projects_budget_group_idx ON working_group_projects (budget_group_id) WHERE budget_group_id IS NOT NULL;
CREATE UNIQUE INDEX working_group_projects_event_idx ON working_group_projects (event_id) WHERE event_id IS NOT NULL;

ALTER TABLE events
    ADD COLUMN working_group_id uuid REFERENCES working_groups(id) ON DELETE SET NULL,
    ADD COLUMN budget_source text NOT NULL DEFAULT 'shared' CHECK (budget_source IN ('group', 'shared', 'external')),
    ADD COLUMN budget_group_id uuid REFERENCES working_groups(id) ON DELETE RESTRICT,
    -- False once somebody decided that the event needs no Projektantrag.
    ADD COLUMN project_request_needed boolean NOT NULL DEFAULT true,
    ADD CONSTRAINT events_budget_check CHECK ((budget_source = 'group') = (budget_group_id IS NOT NULL));

CREATE INDEX events_working_group_idx ON events (working_group_id) WHERE working_group_id IS NOT NULL;
CREATE INDEX events_budget_group_idx ON events (budget_group_id) WHERE budget_group_id IS NOT NULL;

-- A plan item has a number of pieces: HTU asks for three offers by the price of one piece. planned_amount stays the
-- price of the whole line.
ALTER TABLE working_group_project_items
    ADD COLUMN quantity integer NOT NULL DEFAULT 1 CHECK (quantity >= 1 AND quantity <= 100000);

-- The forms of HTU. The PDF is filled from these rows whenever somebody opens it; only the signed file is stored.
-- The IBAN and the signed files that show it are deleted as soon as the money has arrived.
CREATE TABLE working_group_forms (
    id uuid PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('project_request', 'incoming_invoice', 'advance')),
    status text NOT NULL DEFAULT 'sign' CHECK (status IN ('sign', 'sent', 'returned', 'declined', 'done')),
    -- Empty for an order of several groups and for a project without a group.
    group_id uuid REFERENCES working_groups(id) ON DELETE CASCADE,
    project_id uuid REFERENCES working_group_projects(id) ON DELETE CASCADE,
    -- The number of a request made elsewhere; a project brings its own.
    project_number text CHECK (project_number IS NULL OR (project_number <> '' AND length(project_number) <= 40)),
    title text NOT NULL CHECK (title = btrim(title) AND title <> '' AND length(title) <= 500),
    pay text CHECK (pay IS NULL OR pay IN ('refund', 'supplier', 'advance')),
    -- Whoever gets the money: a person of the makerspace, or the company of the invoice.
    payee_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    payee_name text CHECK (payee_name IS NULL OR (payee_name = btrim(payee_name) AND payee_name <> '' AND length(payee_name) <= 120)),
    iban text CHECK (iban IS NULL OR iban ~ '^[A-Z]{2}[0-9]{2}[A-Z0-9]{11,30}$'),
    advance_amount numeric(20,2) CHECK (advance_amount IS NULL OR advance_amount > 0),
    transfer_on date,
    created_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    -- An advance is signed by whoever receives it and then by the management.
    recipient_signed_at timestamptz,
    management_signed_at timestamptz,
    signed_file_id uuid UNIQUE REFERENCES files(id) ON DELETE SET NULL,
    -- What the signed file says about its signatures: [{signer, issuer, intact, qualified, signedAt}].
    signatures jsonb NOT NULL DEFAULT '[]',
    on_paper boolean NOT NULL DEFAULT false,
    sent_at timestamptz,
    sent_by_person_id uuid REFERENCES people(id) ON DELETE SET NULL,
    answer_reason text CHECK (answer_reason IS NULL OR length(answer_reason) <= 500),
    done_at timestamptz,
    version bigint NOT NULL DEFAULT 1 CHECK (version > 0),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((kind = 'incoming_invoice') = (pay IS NOT NULL)),
    CHECK (kind = 'incoming_invoice' OR project_id IS NOT NULL),
    CHECK ((kind = 'advance') = (advance_amount IS NOT NULL)),
    CHECK (status NOT IN ('done', 'declined') OR iban IS NULL)
);

CREATE INDEX working_group_forms_group_idx ON working_group_forms (group_id) WHERE group_id IS NOT NULL;
CREATE INDEX working_group_forms_project_idx ON working_group_forms (project_id, created_at) WHERE project_id IS NOT NULL;
CREATE INDEX working_group_forms_payee_idx ON working_group_forms (payee_person_id) WHERE payee_person_id IS NOT NULL;
CREATE INDEX working_group_forms_created_by_idx ON working_group_forms (created_by_person_id) WHERE created_by_person_id IS NOT NULL;
CREATE INDEX working_group_forms_sent_by_idx ON working_group_forms (sent_by_person_id) WHERE sent_by_person_id IS NOT NULL;
-- A project has one request and one advance on their way at a time.
CREATE UNIQUE INDEX working_group_forms_open_idx ON working_group_forms (project_id, kind)
    WHERE kind IN ('project_request', 'advance') AND status IN ('sign', 'sent', 'done');

CREATE TABLE working_group_form_invoices (
    id uuid PRIMARY KEY,
    form_id uuid NOT NULL REFERENCES working_group_forms(id) ON DELETE CASCADE,
    position integer NOT NULL CHECK (position >= 0),
    text text NOT NULL CHECK (text = btrim(text) AND text <> '' AND length(text) <= 500),
    invoice_date date NOT NULL,
    amount numeric(20,2) NOT NULL CHECK (amount > 0),
    -- The original is what the makerspace received: a file, or paper that has to go to HTU.
    original text NOT NULL CHECK (original IN ('digital', 'paper')),
    file_id uuid UNIQUE REFERENCES files(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX working_group_form_invoices_form_idx ON working_group_form_invoices (form_id, position, id);

-- A newer version of a form that HTU published; without a row the version built into the application is filled.
CREATE TABLE working_group_form_templates (
    kind text PRIMARY KEY CHECK (kind IN ('project_request', 'incoming_invoice', 'advance')),
    file_id uuid NOT NULL UNIQUE REFERENCES files(id) ON DELETE RESTRICT,
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Purchases: 'returned' asks the requester for a change, 'direct' is ordered by a member and paid by HTU, and a
-- purchase of a project without a group has none either.
ALTER TABLE working_group_purchases
    -- The invoice that pays it; receipt_file_id stays for receipts handed in before there were forms.
    ADD COLUMN invoice_id uuid REFERENCES working_group_form_invoices(id) ON DELETE SET NULL,
    ALTER COLUMN group_id DROP NOT NULL,
    DROP CONSTRAINT working_group_purchases_how_check,
    ADD CONSTRAINT working_group_purchases_how_check CHECK (how IN ('self', 'direct', 'central')),
    DROP CONSTRAINT working_group_purchases_status_check,
    ADD CONSTRAINT working_group_purchases_status_check
        CHECK (status IN ('planned', 'wanted', 'returned', 'approved', 'declined', 'ordered', 'received', 'bought', 'refunded')),
    DROP CONSTRAINT working_group_purchases_how_status_check,
    ADD CONSTRAINT working_group_purchases_how_status_check
        CHECK (status IN ('planned', 'wanted', 'returned', 'approved', 'declined')
            OR (how IN ('self', 'direct') AND status IN ('bought', 'refunded'))
            OR (how = 'central' AND status IN ('ordered', 'received'))),
    -- A collectively ordered purchase gets its real price from the invoice, too.
    DROP CONSTRAINT working_group_purchases_receipt_status_check,
    ADD CONSTRAINT working_group_purchases_receipt_status_check
        CHECK (CASE WHEN status IN ('bought', 'refunded') THEN receipt_amount IS NOT NULL
                    WHEN status IN ('ordered', 'received') THEN true ELSE receipt_amount IS NULL END),
    DROP CONSTRAINT working_group_purchases_decline_status_check,
    ADD CONSTRAINT working_group_purchases_decline_status_check CHECK (decline_reason IS NULL OR status IN ('declined', 'returned')),
    DROP CONSTRAINT working_group_purchases_decline_reason_check,
    ADD CONSTRAINT working_group_purchases_decline_reason_check
        CHECK (decline_reason IS NULL OR (decline_reason = btrim(decline_reason) AND decline_reason <> '' AND length(decline_reason) <= 500));

CREATE INDEX working_group_purchases_invoice_idx ON working_group_purchases (invoice_id) WHERE invoice_id IS NOT NULL;

-- A collective order may belong to a running project; the hand-kept project numbers stay for requests made elsewhere.
ALTER TABLE working_group_purchase_orders
    ADD COLUMN project_id uuid REFERENCES working_group_projects(id) ON DELETE SET NULL;
CREATE INDEX working_group_purchase_orders_wg_project_idx ON working_group_purchase_orders (project_id) WHERE project_id IS NOT NULL;

-- Requests and advances that are already on their way become forms. The mailed PDF is the signed file.
INSERT INTO working_group_forms (id, kind, status, group_id, project_id, title, created_by_person_id, signed_file_id, sent_at,
                                 sent_by_person_id, done_at, created_at)
SELECT uuidv7(), 'project_request',
       CASE WHEN status = 'wiref' THEN CASE WHEN wiref_request_sent_at IS NULL THEN 'sign' ELSE 'sent' END ELSE 'done' END,
       group_id, id, title, request_signed_by, request_pdf_file_id, wiref_request_sent_at, request_signed_by,
       CASE WHEN status <> 'wiref' THEN COALESCE(updated_at, now()) END, COALESCE(wiref_request_sent_at, updated_at)
FROM working_group_projects
WHERE status = 'wiref' OR (status IN ('running', 'completed') AND wiref_request_sent_at IS NOT NULL);

INSERT INTO working_group_forms (id, kind, status, group_id, project_id, title, payee_person_id, advance_amount, created_by_person_id,
                                 sent_at, done_at)
SELECT uuidv7(), 'advance', CASE WHEN pr.advance_status = 'received' THEN 'done' ELSE 'sent' END, pr.group_id, pr.id, pr.title,
       pr.requester_person_id, a.amount, pr.requester_person_id, pr.updated_at, CASE WHEN pr.advance_status = 'received' THEN pr.updated_at END
FROM working_group_projects pr
CROSS JOIN LATERAL (SELECT COALESCE(pr.advance_amount, (SELECT sum(i.planned_amount) FROM working_group_project_items i WHERE i.project_id = pr.id)) AS amount) a
WHERE pr.advance_status IS NOT NULL AND pr.status IN ('running', 'completed') AND a.amount > 0;

UPDATE working_group_projects p SET advance_returned_at = p.updated_at
WHERE p.status = 'completed' AND p.advance_status = 'received';

-- HTU does not accept drawn signatures any more: the pictures and their files go.
CREATE TEMP TABLE dropped_signature_files ON COMMIT DROP AS
SELECT file_id FROM working_group_finance_signatures
UNION SELECT request_signature_file_id FROM working_group_projects WHERE request_signature_file_id IS NOT NULL
UNION SELECT request_pdf_file_id FROM working_group_projects p WHERE request_pdf_file_id IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM working_group_forms f WHERE f.signed_file_id = p.request_pdf_file_id);
-- squawk-ignore ban-drop-table
DROP TABLE working_group_finance_signatures;
-- What still counts was copied above: the budget, the text, requests and advances.
-- squawk-ignore ban-drop-column
ALTER TABLE working_group_projects DROP COLUMN paid_from, DROP COLUMN benefit, DROP COLUMN advance_amount, DROP COLUMN advance_status,
    -- squawk-ignore ban-drop-column
    DROP COLUMN wiref_request_sent_at,
    -- squawk-ignore ban-drop-column
    DROP COLUMN request_form, DROP COLUMN request_signature_file_id, DROP COLUMN request_pdf_file_id, DROP COLUMN request_signed_by;
WITH deleted AS (DELETE FROM files WHERE id IN (SELECT file_id FROM dropped_signature_files) RETURNING storage_key)
INSERT INTO file_blob_deletions (storage_key) SELECT storage_key FROM deleted;

ALTER TABLE working_group_finance_rules
    ADD COLUMN awareness_email text NOT NULL DEFAULT '' CHECK (length(awareness_email) <= 254);

-- The app fills HTU's original form now; its own template only draws the cost plan that goes with it. Templates of the
-- old document stay in the history, the built-in one is in effect until somebody publishes a new one.
DELETE FROM pdf_template_versions WHERE export_kind = 'projektantrag' AND state = 'draft';
UPDATE pdf_template_versions SET state = 'archived' WHERE export_kind = 'projektantrag' AND state = 'published';

-- +goose Down
-- The drawn signatures and the forms are gone for good; what a project was before fits again.
ALTER TABLE working_group_finance_rules DROP COLUMN awareness_email;
CREATE TABLE working_group_finance_signatures (
    person_id uuid PRIMARY KEY REFERENCES people(id) ON DELETE CASCADE,
    file_id uuid NOT NULL UNIQUE REFERENCES files(id) ON DELETE CASCADE,
    updated_at timestamptz NOT NULL DEFAULT now()
);
DELETE FROM working_group_purchases WHERE group_id IS NULL;
DELETE FROM working_group_projects WHERE group_id IS NULL;
ALTER TABLE working_group_projects
    ADD COLUMN benefit text NOT NULL DEFAULT '' CHECK (length(benefit) <= 1000),
    ADD COLUMN advance_amount numeric(20,2) CHECK (advance_amount IS NULL OR advance_amount >= 0),
    ADD COLUMN advance_status text CHECK (advance_status IS NULL OR advance_status IN ('asked', 'received')),
    ADD COLUMN paid_from text CHECK (paid_from IS NULL OR paid_from IN ('group', 'external')),
    ADD COLUMN wiref_request_sent_at timestamptz,
    ADD COLUMN request_form jsonb,
    ADD COLUMN request_signature_file_id uuid UNIQUE REFERENCES files(id) ON DELETE SET NULL,
    ADD COLUMN request_pdf_file_id uuid UNIQUE REFERENCES files(id) ON DELETE SET NULL,
    ADD COLUMN request_signed_by uuid REFERENCES people(id) ON DELETE SET NULL;
CREATE INDEX working_group_projects_signed_by_idx ON working_group_projects (request_signed_by) WHERE request_signed_by IS NOT NULL;
UPDATE working_group_projects p SET
    status = CASE WHEN status = 'stopped' THEN 'completed' ELSE status END,
    paid_from = CASE WHEN budget_source = 'external' THEN 'external' WHEN status IN ('draft', 'submitted', 'returned', 'declined') THEN NULL ELSE 'group' END,
    goal = left(goal, 1000), benefit = substr(goal, 1001, 1000),
    wiref_request_sent_at = (SELECT max(f.sent_at) FROM working_group_forms f WHERE f.project_id = p.id AND f.kind = 'project_request'),
    advance_status = (SELECT CASE WHEN bool_or(f.status = 'done') THEN 'received' WHEN bool_or(f.status = 'sent') THEN 'asked' END
                      FROM working_group_forms f WHERE f.project_id = p.id AND f.kind = 'advance');
ALTER TABLE working_group_projects
    ADD CONSTRAINT working_group_projects_check1 CHECK (status NOT IN ('wiref', 'running', 'completed') OR paid_from IS NOT NULL),
    DROP CONSTRAINT working_group_projects_status_check,
    ADD CONSTRAINT working_group_projects_status_check
        CHECK (status IN ('draft', 'submitted', 'returned', 'declined', 'wiref', 'running', 'completed')),
    DROP CONSTRAINT working_group_projects_goal_check,
    ADD CONSTRAINT working_group_projects_goal_check CHECK (length(goal) <= 1000),
    DROP CONSTRAINT working_group_projects_budget_check,
    DROP COLUMN budget_source, DROP COLUMN budget_group_id, DROP COLUMN event_id, DROP COLUMN awareness_file_id, DROP COLUMN advance_returned_at,
    ALTER COLUMN group_id SET NOT NULL;
ALTER TABLE events
    DROP CONSTRAINT events_budget_check,
    DROP COLUMN working_group_id, DROP COLUMN budget_source, DROP COLUMN budget_group_id, DROP COLUMN project_request_needed;
ALTER TABLE working_group_project_items DROP COLUMN quantity;
ALTER TABLE working_group_purchase_orders DROP COLUMN project_id;
UPDATE working_group_purchases SET
    how = CASE WHEN how = 'direct' THEN 'self' ELSE how END,
    status = CASE WHEN status = 'returned' THEN 'wanted' ELSE status END,
    decline_reason = CASE WHEN status = 'declined' THEN left(decline_reason, 200) END,
    receipt_amount = CASE WHEN status IN ('bought', 'refunded') THEN receipt_amount END;
UPDATE working_group_purchases SET decline_reason = NULLIF(btrim(decline_reason), '') WHERE decline_reason IS NOT NULL;
ALTER TABLE working_group_purchases
    DROP COLUMN invoice_id,
    ALTER COLUMN group_id SET NOT NULL,
    DROP CONSTRAINT working_group_purchases_how_check,
    ADD CONSTRAINT working_group_purchases_how_check CHECK (how IN ('self', 'central')),
    DROP CONSTRAINT working_group_purchases_status_check,
    ADD CONSTRAINT working_group_purchases_status_check
        CHECK (status IN ('planned', 'wanted', 'approved', 'declined', 'ordered', 'received', 'bought', 'refunded')),
    DROP CONSTRAINT working_group_purchases_how_status_check,
    ADD CONSTRAINT working_group_purchases_how_status_check
        CHECK ((how = 'self' AND status IN ('planned', 'wanted', 'approved', 'declined', 'bought', 'refunded'))
            OR (how = 'central' AND status IN ('planned', 'wanted', 'approved', 'declined', 'ordered', 'received'))),
    DROP CONSTRAINT working_group_purchases_receipt_status_check,
    ADD CONSTRAINT working_group_purchases_receipt_status_check
        CHECK ((status IN ('bought', 'refunded')) = (receipt_amount IS NOT NULL)),
    DROP CONSTRAINT working_group_purchases_decline_status_check,
    ADD CONSTRAINT working_group_purchases_decline_status_check CHECK (decline_reason IS NULL OR status = 'declined'),
    DROP CONSTRAINT working_group_purchases_decline_reason_check,
    ADD CONSTRAINT working_group_purchases_decline_reason_check
        CHECK (decline_reason IS NULL OR (decline_reason = btrim(decline_reason) AND decline_reason <> '' AND length(decline_reason) <= 200));
DROP TABLE working_group_form_templates;
DROP TABLE working_group_form_invoices;
DROP TABLE working_group_forms;
