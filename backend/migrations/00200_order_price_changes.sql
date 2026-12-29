-- Price changes move from the job to the order: every item and the total can carry one change (a discount, an extra
-- charge or a fixed amount) with a reason. order_items.amount stays the amount that is charged; the price before the
-- change is quantity * unit_price. pricing_group_id is the group an order pays as, when staff chose one.

-- +goose Up
-- +goose StatementBegin
CREATE FUNCTION price_after_change(base numeric, kind text, value numeric) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
    SELECT round(greatest(CASE kind
        WHEN 'percent_off' THEN base * (100 - value) / 100
        WHEN 'amount_off' THEN base - value
        WHEN 'fixed' THEN value
        WHEN 'percent_extra' THEN base * (100 + value) / 100
        WHEN 'amount_extra' THEN base + value
        ELSE base END, 0), 2)
$$;
-- +goose StatementEnd

ALTER TABLE order_items
    ADD COLUMN change_kind text,
    ADD COLUMN change_value numeric(20, 2),
    ADD COLUMN change_reason text,
    ADD CONSTRAINT order_items_change_check CHECK (
        (change_kind IS NULL AND change_value IS NULL AND change_reason IS NULL)
        OR (change_kind IS NOT NULL AND change_kind IN ('percent_off', 'amount_off', 'fixed', 'percent_extra', 'amount_extra')
            AND change_value IS NOT NULL AND change_value >= 0 AND (change_kind <> 'percent_off' OR change_value <= 100)
            AND change_reason IS NOT NULL AND length(btrim(change_reason)) BETWEEN 1 AND 500));
ALTER TABLE orders
    ADD COLUMN pricing_group_id uuid REFERENCES pricing_groups(id) ON DELETE SET NULL,
    ADD COLUMN change_kind text,
    ADD COLUMN change_value numeric(20, 2),
    ADD COLUMN change_reason text,
    ADD CONSTRAINT orders_change_check CHECK (
        (change_kind IS NULL AND change_value IS NULL AND change_reason IS NULL)
        OR (change_kind IS NOT NULL AND change_kind IN ('percent_off', 'amount_off', 'fixed', 'percent_extra', 'amount_extra')
            AND change_value IS NOT NULL AND change_value >= 0 AND (change_kind <> 'percent_off' OR change_value <= 100)
            AND change_reason IS NOT NULL AND length(btrim(change_reason)) BETWEEN 1 AND 500));
CREATE INDEX orders_pricing_group_idx ON orders (pricing_group_id) WHERE pricing_group_id IS NOT NULL;

-- A finalized order stays frozen; only the reference to a deleted pricing group may go.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION orders_guard_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE detachable text[] := ARRAY['status','version','updated_at','reversed_at','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id'];
BEGIN
 IF NEW.pricing_group_id IS NULL THEN detachable := detachable || 'pricing_group_id'::text; END IF;
 IF OLD.status<>'draft' AND (to_jsonb(NEW)-detachable) IS DISTINCT FROM (to_jsonb(OLD)-detachable) THEN
 RAISE EXCEPTION 'finalized order content is immutable' USING ERRCODE='23514'; END IF;
 IF (OLD.status='finalized' AND NEW.status NOT IN ('finalized','reversed')) OR
    (OLD.status IN ('cancelled','reversed') AND NEW.status<>OLD.status) THEN
 RAISE EXCEPTION 'invalid order transition' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd

-- While the order is a draft, the price of an item may change; what was sold may not.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION order_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE editable text[] := ARRAY['removed_at','removed_by_account_id','source_machine_job_id','source_material_id','created_by_account_id'];
BEGIN
 IF TG_OP='INSERT' THEN
 IF (SELECT status FROM orders WHERE id=NEW.order_id)<>'draft' THEN RAISE EXCEPTION 'order is not draft' USING ERRCODE='23514'; END IF;
 ELSE
 IF OLD.removed_at IS NULL AND (SELECT status FROM orders WHERE id=OLD.order_id)='draft' THEN
 editable := editable || ARRAY['unit_price','amount','change_kind','change_value','change_reason','source_job_version','source_billing_revision','machine_job_snapshot'];
 END IF;
 IF (to_jsonb(NEW)-editable) IS DISTINCT FROM (to_jsonb(OLD)-editable) THEN
 RAISE EXCEPTION 'order item content is immutable' USING ERRCODE='23514'; END IF;
 IF NEW.removed_at IS DISTINCT FROM OLD.removed_at AND (SELECT status FROM orders WHERE id=OLD.order_id)<>'draft' THEN
 RAISE EXCEPTION 'order is not draft' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
-- +goose StatementEnd

-- The total of a finalized order is the sum of its items after the change of the total.
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION check_order_financial_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; o orders%ROWTYPE; allocated numeric; adjusted numeric; items_total numeric;
BEGIN
 IF TG_TABLE_NAME='orders' THEN target:=NEW.id; ELSE target:=NEW.order_id; END IF;
 IF target IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO o FROM orders WHERE id=target;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT COALESCE(sum(amount),0) INTO allocated FROM payment_allocations WHERE order_id=target;
 SELECT COALESCE(sum(amount),0) INTO adjusted FROM order_adjustments WHERE order_id=target;
 IF allocated<0 OR allocated>o.total_amount-adjusted THEN
 RAISE EXCEPTION 'invalid order allocation balance' USING ERRCODE='23514'; END IF;
 IF o.status IN ('draft','cancelled') AND allocated<>0 THEN
 RAISE EXCEPTION 'unfinalized order cannot have payments' USING ERRCODE='23514'; END IF;
 IF o.status='finalized' THEN
 SELECT COALESCE(sum(amount),0) INTO items_total FROM order_items WHERE order_id=target AND removed_at IS NULL;
 IF price_after_change(items_total,o.change_kind,o.change_value)<>o.total_amount OR NOT EXISTS(SELECT 1 FROM order_items WHERE order_id=target AND removed_at IS NULL) THEN
 RAISE EXCEPTION 'order total must match immutable items' USING ERRCODE='23514'; END IF;
 IF o.customer_kind='anonymous' AND allocated<>o.total_amount THEN
 RAISE EXCEPTION 'anonymous order must be immediately fully settled' USING ERRCODE='23514'; END IF;
 END IF;
 IF o.status='reversed' AND (adjusted<>o.total_amount OR allocated<>0) THEN
 RAISE EXCEPTION 'full reversal must negate charge and release payments' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
-- +goose StatementEnd

-- +goose Down
-- Finalized totals with a change of the total cannot be expressed in the old schema.
-- +goose StatementBegin
DO $$ BEGIN
    IF EXISTS (SELECT 1 FROM orders WHERE change_kind IS NOT NULL AND status IN ('finalized', 'reversed')) THEN
        RAISE EXCEPTION 'cannot downgrade while finalized orders have a price change on the total';
    END IF;
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION check_order_financial_integrity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid; o orders%ROWTYPE; allocated numeric; adjusted numeric; items_total numeric;
BEGIN
 IF TG_TABLE_NAME='orders' THEN target:=NEW.id; ELSE target:=NEW.order_id; END IF;
 IF target IS NULL THEN RETURN NULL; END IF;
 SELECT * INTO o FROM orders WHERE id=target;
 IF NOT FOUND THEN RETURN NULL; END IF;
 SELECT COALESCE(sum(amount),0) INTO allocated FROM payment_allocations WHERE order_id=target;
 SELECT COALESCE(sum(amount),0) INTO adjusted FROM order_adjustments WHERE order_id=target;
 IF allocated<0 OR allocated>o.total_amount-adjusted THEN
 RAISE EXCEPTION 'invalid order allocation balance' USING ERRCODE='23514'; END IF;
 IF o.status IN ('draft','cancelled') AND allocated<>0 THEN
 RAISE EXCEPTION 'unfinalized order cannot have payments' USING ERRCODE='23514'; END IF;
 IF o.status='finalized' THEN
 SELECT COALESCE(sum(amount),0) INTO items_total FROM order_items WHERE order_id=target AND removed_at IS NULL;
 IF items_total<>o.total_amount OR NOT EXISTS(SELECT 1 FROM order_items WHERE order_id=target AND removed_at IS NULL) THEN
 RAISE EXCEPTION 'order total must match immutable items' USING ERRCODE='23514'; END IF;
 IF o.customer_kind='anonymous' AND allocated<>o.total_amount THEN
 RAISE EXCEPTION 'anonymous order must be immediately fully settled' USING ERRCODE='23514'; END IF;
 END IF;
 IF o.status='reversed' AND (adjusted<>o.total_amount OR allocated<>0) THEN
 RAISE EXCEPTION 'full reversal must negate charge and release payments' USING ERRCODE='23514'; END IF;
 RETURN NULL;
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION order_items_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
 IF (SELECT status FROM orders WHERE id=NEW.order_id)<>'draft' THEN RAISE EXCEPTION 'order is not draft' USING ERRCODE='23514'; END IF;
 ELSE
 IF (to_jsonb(NEW)-ARRAY['removed_at','removed_by_account_id','source_machine_job_id','source_material_id','created_by_account_id']) IS DISTINCT FROM
 (to_jsonb(OLD)-ARRAY['removed_at','removed_by_account_id','source_machine_job_id','source_material_id','created_by_account_id']) THEN
 RAISE EXCEPTION 'order item content is immutable' USING ERRCODE='23514'; END IF;
 IF NEW.removed_at IS DISTINCT FROM OLD.removed_at AND (SELECT status FROM orders WHERE id=OLD.order_id)<>'draft' THEN
 RAISE EXCEPTION 'order is not draft' USING ERRCODE='23514'; END IF;
 END IF; RETURN NEW;
END $$;
-- +goose StatementEnd
-- +goose StatementBegin
CREATE OR REPLACE FUNCTION orders_guard_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.status<>'draft' AND (to_jsonb(NEW)-ARRAY['status','version','updated_at','reversed_at','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id'])
 IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','updated_at','reversed_at','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id']) THEN
 RAISE EXCEPTION 'finalized order content is immutable' USING ERRCODE='23514'; END IF;
 IF (OLD.status='finalized' AND NEW.status NOT IN ('finalized','reversed')) OR
    (OLD.status IN ('cancelled','reversed') AND NEW.status<>OLD.status) THEN
 RAISE EXCEPTION 'invalid order transition' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
DROP INDEX orders_pricing_group_idx;
-- Items keep the amount that was charged.
ALTER TABLE orders
    DROP CONSTRAINT orders_change_check, DROP COLUMN change_reason, DROP COLUMN change_value, DROP COLUMN change_kind,
    DROP COLUMN pricing_group_id;
ALTER TABLE order_items
    DROP CONSTRAINT order_items_change_check, DROP COLUMN change_reason, DROP COLUMN change_value, DROP COLUMN change_kind;
DROP FUNCTION price_after_change(numeric, text, numeric);
