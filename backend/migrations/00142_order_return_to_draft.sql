-- +goose Up
-- A finalized order that nobody paid, billed, adjusted or replaced yet can go back to draft. The service checks the
-- same conditions; this function is their single definition and the orders trigger refuses the transition otherwise.
-- +goose StatementBegin
CREATE FUNCTION order_return_to_draft_blocker(target uuid) RETURNS text LANGUAGE sql STABLE AS $$
SELECT CASE
    WHEN o.status <> 'finalized' THEN 'order_not_finalized'
    WHEN EXISTS (SELECT 1 FROM payment_allocations a WHERE a.order_id = o.id) THEN 'payment_reconciliation_required'
    WHEN EXISTS (SELECT 1 FROM order_adjustments a WHERE a.order_id = o.id) THEN 'order_adjusted'
    WHEN EXISTS (SELECT 1 FROM external_invoice_requests r WHERE r.order_id = o.id AND r.state <> 'cancelled')
        THEN 'external_reconciliation_required'
    WHEN o.replaces_order_id IS NOT NULL OR o.replaces_order_reference IS NOT NULL
        OR EXISTS (SELECT 1 FROM orders r WHERE r.replaces_order_id = o.id AND r.status <> 'cancelled')
        THEN 'replacement_chain'
END
FROM orders o WHERE o.id = target
$$;

CREATE OR REPLACE FUNCTION orders_guard_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE blocker text;
BEGIN
 IF OLD.status='finalized' AND NEW.status='draft' THEN
 blocker := order_return_to_draft_blocker(OLD.id);
 IF blocker IS NOT NULL THEN RAISE EXCEPTION 'order cannot return to draft: %', blocker USING ERRCODE='23514'; END IF;
 IF NEW.finalized_at IS NOT NULL OR EXISTS (SELECT 1 FROM order_customer_snapshots WHERE order_id=OLD.id) THEN
 RAISE EXCEPTION 'a draft order has no finalization data' USING ERRCODE='23514'; END IF;
 IF (to_jsonb(NEW)-ARRAY['status','version','updated_at','finalized_at','total_amount','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id'])
 IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','updated_at','finalized_at','total_amount','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id']) THEN
 RAISE EXCEPTION 'finalized order content is immutable' USING ERRCODE='23514'; END IF;
 RETURN NEW;
 END IF;
 IF OLD.status<>'draft' AND (to_jsonb(NEW)-ARRAY['status','version','updated_at','reversed_at','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id'])
 IS DISTINCT FROM (to_jsonb(OLD)-ARRAY['status','version','updated_at','reversed_at','customer_person_id','customer_organization_id','created_by_account_id','replaces_order_id']) THEN
 RAISE EXCEPTION 'finalized order content is immutable' USING ERRCODE='23514'; END IF;
 IF (OLD.status='finalized' AND NEW.status NOT IN ('finalized','reversed')) OR
    (OLD.status IN ('cancelled','reversed') AND NEW.status<>OLD.status) THEN
 RAISE EXCEPTION 'invalid order transition' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;

-- An order item that went back to draft is sold again on the next finalization, so it may carry several
-- sale/restock pairs. Live (not soft-deleted) rows must strictly alternate: a sale only while nothing is sold, a
-- restock only after a sale. Restoring a row from the inventory recycle bin is checked like an insert.
CREATE FUNCTION inventory_order_sale_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE sales bigint; restocks bigint;
BEGIN
 IF NEW.order_item_id IS NULL OR NEW.kind NOT IN ('order_sale','order_sale_reversal') OR NEW.deleted_at IS NOT NULL
    OR (TG_OP='UPDATE' AND OLD.deleted_at IS NULL) THEN RETURN NEW; END IF;
 PERFORM 1 FROM order_items WHERE id=NEW.order_item_id FOR NO KEY UPDATE;
 SELECT count(*) FILTER (WHERE kind='order_sale'), count(*) FILTER (WHERE kind='order_sale_reversal')
 INTO sales, restocks FROM inventory_transactions
 WHERE order_item_id=NEW.order_item_id AND deleted_at IS NULL AND id<>NEW.id;
 IF (NEW.kind='order_sale' AND sales<>restocks) OR (NEW.kind='order_sale_reversal' AND sales<>restocks+1) THEN
 RAISE EXCEPTION 'order item sales and restocks must alternate' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
-- +goose StatementEnd
CREATE TRIGGER inventory_order_sale_alternation BEFORE INSERT OR UPDATE OF deleted_at ON inventory_transactions
    FOR EACH ROW EXECUTE FUNCTION inventory_order_sale_guard();
DROP INDEX inventory_transactions_order_sale_idx;
DROP INDEX inventory_transactions_order_sale_reversal_idx;
CREATE INDEX inventory_transactions_order_item_idx ON inventory_transactions (order_item_id)
    WHERE order_item_id IS NOT NULL;

-- +goose Down
-- Repeated sales of one order item cannot be represented with the unique indexes and are never dropped silently.
-- +goose StatementBegin
DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM inventory_transactions WHERE order_item_id IS NOT NULL
               GROUP BY order_item_id, kind HAVING count(*) > 1) THEN
        RAISE EXCEPTION 'order items were sold more than once; remove the repeated ledger rows first';
    END IF;
END $$;
-- +goose StatementEnd
DROP INDEX inventory_transactions_order_item_idx;
CREATE UNIQUE INDEX inventory_transactions_order_sale_idx ON inventory_transactions (order_item_id) WHERE kind = 'order_sale' AND order_item_id IS NOT NULL;
CREATE UNIQUE INDEX inventory_transactions_order_sale_reversal_idx ON inventory_transactions (order_item_id) WHERE kind = 'order_sale_reversal' AND order_item_id IS NOT NULL;
DROP TRIGGER inventory_order_sale_alternation ON inventory_transactions;
DROP FUNCTION inventory_order_sale_guard();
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
DROP FUNCTION order_return_to_draft_blocker(uuid);
