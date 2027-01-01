package machinelogbook

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/shopspring/decimal"
)

// bookRunConsumption takes what a run used out of the stock. What a run used is a fact, so a spool that has less on
// record than that was recorded too low: the missing part is added to it first, as a correction linked to the same
// usage, and the spool is empty afterwards. Loose stock and stock of other materials are never overdrawn.
func (s *Service) bookRunConsumption(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	usage parsedUsage,
	occurredAt time.Time,
	requestID *uuid.UUID,
) error {
	material, err := q.GetMaterialForUpdate(ctx, *usage.MaterialID)
	if err != nil {
		return noRows(err)
	}
	average := decimalFromNumeric(material.AverageUnitCost)
	stock, value := decimalFromNumeric(material.Quantity), decimalFromNumeric(material.InventoryValue)
	version := material.InventoryVersion
	if usage.Spool != nil {
		_, _, remaining, spoolErr := s.lockConsumableSpool(ctx, q, usage.Spool.SpoolID)
		if spoolErr != nil {
			return spoolErr
		}
		if missing := usage.Quantity.Sub(remaining); missing.IsPositive() {
			reason, note := "other", "The run used more than the spool had on record"
			missingValue := missing.Mul(average).Round(6)
			if _, err = s.applyInventoryMutation(ctx, tx, q, p, *usage.MaterialID, version, inventoryMutation{
				Kind:          InventoryAdjustment,
				QuantityDelta: missing,
				UnitCost:      average,
				ValueDelta:    missingValue,
				OccurredAt:    occurredAt,
				Reason:        &reason,
				Note:          &note,
				UsageID:       &usage.UsageID,
				Spool:         usage.Spool,
			}, requestID); err != nil {
				return err
			}
			version++
			stock, value = stock.Add(missing), value.Add(missingValue)
		}
	}
	// The average is rounded, so the last of an article takes the value that is left instead of a little more or less.
	used := usage.Quantity.Mul(average)
	if usage.Quantity.Equal(stock) || used.GreaterThan(value) {
		used = value
	}
	_, err = s.applyInventoryMutation(ctx, tx, q, p, *usage.MaterialID, version, inventoryMutation{
		Kind:          InventoryMachineConsumption,
		QuantityDelta: usage.Quantity.Neg(),
		UnitCost:      average,
		ValueDelta:    used.Neg(),
		OccurredAt:    occurredAt,
		UsageID:       &usage.UsageID,
		Spool:         usage.Spool,
	}, requestID)
	return err
}

// undoSpoolTopUp takes back what bookRunConsumption added to a spool for the usage, once the consumption itself was
// returned to spool, or to loose stock when spool is nil.
func (s *Service) undoSpoolTopUp(
	ctx context.Context,
	tx pgx.Tx,
	q *machinelogbookdb.Queries,
	p authorization.Principal,
	usage machinelogbookdb.MachineRunUsage,
	spool *spoolRef,
	requestID *uuid.UUID,
) error {
	row, err := q.SumRunUsageTopUps(ctx, &usage.ID)
	if err != nil {
		return err
	}
	quantity := decimalFromNumeric(row.Quantity)
	if !quantity.IsPositive() {
		return nil
	}
	material, err := q.GetMaterialForUpdate(ctx, *usage.MaterialID)
	if err != nil {
		return noRows(err)
	}
	value := decimal.Min(decimalFromNumeric(row.Value), decimalFromNumeric(material.InventoryValue))
	reason, note := "other", "Correction for a run taken back with its consumption"
	_, err = s.applyInventoryMutation(ctx, tx, q, p, *usage.MaterialID, anyInventoryVersion, inventoryMutation{
		Kind:          InventoryAdjustment,
		QuantityDelta: quantity.Neg(),
		UnitCost:      value.Div(quantity).Round(6),
		ValueDelta:    value.Neg(),
		OccurredAt:    s.now().UTC(),
		Reason:        &reason,
		Note:          &note,
		UsageID:       &usage.ID,
		Spool:         spool,
	}, requestID)
	return err
}
