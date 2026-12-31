package httpapi

import (
	"math"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/google/uuid"
	"github.com/oapi-codegen/nullable"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

func mlProcessDTO(item machinelogbook.Process) openapi.Process {
	measures := make([]openapi.ProcessMeasure, 0, len(item.Measures))
	for _, m := range item.Measures {
		measures = append(
			measures,
			openapi.ProcessMeasure{Key: m.Key, Label: m.Label, Unit: m.Unit, BlockSize: int(m.BlockSize)},
		)
	}
	return openapi.Process{
		Id:          item.ID,
		Name:        item.Name,
		Active:      item.Active,
		Integration: openapi.ProcessIntegration(item.Integration),
		Measures:    measures,
		Version:     item.Version,
		CreatedAt:   item.CreatedAt,
		UpdatedAt:   item.UpdatedAt,
	}
}

// processMeasuresInput converts the measure list of a request.
func processMeasuresInput(values []openapi.ProcessMeasure) []machinelogbook.ProcessMeasure {
	result := make([]machinelogbook.ProcessMeasure, 0, len(values))
	for _, value := range values {
		result = append(result, machinelogbook.ProcessMeasure{
			Key:       value.Key,
			Label:     value.Label,
			Unit:      value.Unit,
			BlockSize: clampInt32(value.BlockSize),
		})
	}
	return result
}

// clampInt32 keeps an out-of-range number out of the int32 columns; validation then rejects it as not positive or
// accepts the largest value.
func clampInt32(value int) int32 {
	switch {
	case value > math.MaxInt32:
		return math.MaxInt32
	case value < math.MinInt32:
		return math.MinInt32
	}
	return int32(value)
}
func mlMachineConditionDTO(item machinelogbook.MachineCondition) openapi.MachineCondition {
	out := openapi.MachineCondition{Status: openapi.WorkingGroupStatus(item.Status), Note: item.Note}
	if out.Status == "" {
		out.Status = openapi.WorkingGroupStatus("ok") // by value: the generated constant names change with other enums
	}
	if item.Until != nil {
		out.Until = &openapi_types.Date{Time: *item.Until}
	}
	return out
}
func mlMachineDTO(item machinelogbook.Machine) openapi.Machine {
	result := openapi.Machine{
		Id:                         item.ID,
		Process:                    mlProcessDTO(item.Process),
		Name:                       item.Name,
		Status:                     openapi.MachineStatus(item.Status),
		Condition:                  mlMachineConditionDTO(item.Condition),
		ExternalIdentifier:         nullableString(item.ExternalIdentifier),
		AutomaticCollectionEnabled: item.AutomaticCollectionEnabled,
		LastIngestedAt:             nullableValue(item.LastIngestedAt),
		Version:                    item.Version,
		JobCount:                   item.JobCount,
		RuntimeSeconds:             item.RuntimeSeconds,
		FailureRate:                item.FailureRate,
		Attention:                  mlMachineAttentionDTO(item.Attention),
		CreatedAt:                  item.CreatedAt,
		UpdatedAt:                  item.UpdatedAt,
		SerialNumber:               item.SerialNumber,
		InventoryNumber:            item.InventoryNumber,
		BoughtOn:                   dateDTO(item.BoughtOn),
		WarrantyUntil:              dateDTO(item.WarrantyUntil),
	}
	if item.WorkingGroupID != nil {
		result.WorkingGroup = &struct {
			Id   openapi.UUIDv7 `json:"id"`
			Name string         `json:"name"`
		}{Id: *item.WorkingGroupID, Name: item.WorkingGroupName}
	}
	return result
}
func mlPricingSummaryDTO(item *machinelogbook.PricingGroupSummary) nullable.Nullable[openapi.PricingGroupSummary] {
	if item == nil {
		return nullable.NewNullNullable[openapi.PricingGroupSummary]()
	}
	return nullable.NewNullableWithValue(openapi.PricingGroupSummary{Id: item.ID, Name: item.Name})
}
func mlOrganizationDTO(item machinelogbook.Organization) openapi.Organization {
	return openapi.Organization{
		Id:                            item.ID,
		Name:                          item.Name,
		Kind:                          openapi.OrganizationKind(item.Kind),
		Active:                        item.Active,
		AddressLine:                   item.AddressLine,
		PostalCode:                    item.PostalCode,
		Locality:                      item.Locality,
		CountryCode:                   item.CountryCode,
		ContactName:                   item.ContactName,
		ContactEmail:                  item.ContactEmail,
		MemberCount:                   item.MemberCount,
		PricingGroup:                  mlPricingSummaryDTO(item.PricingGroup),
		PricingGroupAssignmentVersion: item.PricingGroupAssignmentVersion,
		Version:                       item.Version,
		CreatedAt:                     item.CreatedAt,
		UpdatedAt:                     item.UpdatedAt,
	}
}
func mlBillingPartyDTO(item machinelogbook.BillingParty) openapi.BillingParty {
	var kind *openapi.OrganizationKind
	if item.OrganizationKind != nil {
		v := openapi.OrganizationKind(*item.OrganizationKind)
		kind = &v
	}
	picker := mlPickerDetailsDTO(item.ID, item.PickerDetails)
	return openapi.BillingParty{
		Id:                            item.ID,
		Kind:                          openapi.BillingPartyKind(item.Kind),
		DisplayName:                   item.DisplayName,
		OrganizationKind:              kind,
		PricingGroup:                  mlPricingSummaryDTO(item.PricingGroup),
		PricingGroupAssignmentVersion: item.PricingGroupAssignmentVersion,
		MemberOrganizations:           mlMemberOrganizationsDTO(item.MemberOrganizations),
		CheckedInAt:                   item.CheckedInAt,
		SharesName:                    picker.sharesName,
		Email:                         item.Email,
		ProfileImageUrl:               picker.profileImageURL,
	}
}

type pickerDetailsDTO struct {
	sharesName      *bool
	profileImageURL *string
}

func mlPickerDetailsDTO(personID uuid.UUID, item machinelogbook.PickerDetails) pickerDetailsDTO {
	var dto pickerDetailsDTO
	if item.SharesName {
		dto.sharesName = &item.SharesName
	}
	if item.ShowProfileImage {
		url := apiBasePath + "/people/" + personID.String() + "/profile-image"
		dto.profileImageURL = &url
	}
	return dto
}
func mlOperatorDTO(item machinelogbook.Operator) openapi.Operator {
	picker := mlPickerDetailsDTO(item.PersonID, item.PickerDetails)
	return openapi.Operator{
		PersonId:        item.PersonID,
		DisplayName:     item.DisplayName,
		CheckedInAt:     item.CheckedInAt,
		SharesName:      picker.sharesName,
		Email:           item.Email,
		ProfileImageUrl: picker.profileImageURL,
	}
}
func mlPricingRuleDTO(item machinelogbook.PricingRule) openapi.PricingRule {
	var unit nullable.Nullable[openapi.MaterialUnit]
	if item.MaterialUnit == nil {
		unit = nullable.NewNullNullable[openapi.MaterialUnit]()
	} else {
		unit = nullable.NewNullableWithValue(openapi.MaterialUnit(*item.MaterialUnit))
	}
	return openapi.PricingRule{
		Id:                      item.ID,
		PricingGroupId:          item.PricingGroupID,
		Kind:                    openapi.PricingRuleKind(item.Kind),
		ProcessId:               nullableUUIDValue(item.ProcessID),
		MaterialTypeId:          nullableUUIDValue(item.MaterialTypeID),
		MaterialTypeName:        nullableString(item.MaterialTypeName),
		MaterialTypeVariantId:   nullableUUIDValue(item.MaterialTypeVariantID),
		MaterialTypeVariantName: nullableString(item.MaterialTypeVariantName),
		MaterialUnit:            unit,
		MaterialId:              nullableUUIDValue(item.MaterialID),
		MaterialName:            nullableString(item.MaterialName),
		MaterialDisplayId:       nullableString(item.MaterialDisplayID),
		Measure:                 runMeasureKeyValue(item.Measure),
		BlockSize:               nullableInt32Value(item.BlockSize),
		Rate:                    item.Rate,
		Active:                  item.Active,
		Version:                 item.Version,
	}
}
func mlMaterialTypeDTO(item machinelogbook.MaterialType) openapi.MaterialType {
	return openapi.MaterialType{
		Id:               item.ID,
		Name:             item.Name,
		Code:             item.Code,
		Kind:             openapi.MaterialKind(item.Kind),
		MachineUse:       item.MachineUse,
		Unit:             openapi.MaterialUnit(item.Unit),
		Dimension:        materialDimension(item.Unit),
		ProcessIds:       uuidSlice(item.ProcessIDs),
		Variants:         mlMaterialTypeVariantsDTO(item.Variants),
		Active:           item.Active,
		MaterialCount:    item.MaterialCount,
		PricingRuleCount: item.PricingRuleCount,
		Version:          item.Version,
		CreatedAt:        item.CreatedAt,
		UpdatedAt:        item.UpdatedAt,
	}
}

func mlMaterialTypeVariantsDTO(items []machinelogbook.MaterialTypeVariant) []openapi.MaterialTypeVariant {
	out := make([]openapi.MaterialTypeVariant, 0, len(items))
	for _, item := range items {
		out = append(out, mlMaterialTypeVariantDTO(item))
	}
	return out
}

func mlMaterialTypeVariantDTO(item machinelogbook.MaterialTypeVariant) openapi.MaterialTypeVariant {
	return openapi.MaterialTypeVariant{
		Id:               item.ID,
		MaterialTypeId:   item.MaterialTypeID,
		Name:             item.Name,
		MaterialCount:    item.MaterialCount,
		PricingRuleCount: item.PricingRuleCount,
	}
}
func runMeasureKeyNullable(value nullable.Nullable[openapi.RunMeasureKey]) *string {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	key := value.GetOrEmpty()
	return &key
}
func runMeasureKeyValue(value *string) nullable.Nullable[openapi.RunMeasureKey] {
	if value == nil {
		return nullable.NewNullNullable[openapi.RunMeasureKey]()
	}
	return nullable.NewNullableWithValue(*value)
}

// mlMeasuresDTO converts run measures; only measures with a value are present.
func mlMeasuresDTO(values machinelogbook.RunMeasures) openapi.RunMeasures {
	result := make(openapi.RunMeasures, len(values))
	for key, value := range values {
		result[key] = value
	}
	return result
}

// runMeasuresInput converts request measures; nil stays nil (not given).
func runMeasuresInput(value *openapi.RunMeasures) machinelogbook.RunMeasures {
	if value == nil {
		return nil
	}
	result := make(machinelogbook.RunMeasures, len(*value))
	for key, measure := range *value {
		result[key] = measure
	}
	return result
}

// materialDimension is the dimension of a stored unit; the unit CHECK constraints admit only known units.
func materialDimension(unit string) openapi.MaterialDimension {
	dimension, _ := machinelogbook.DimensionOf(unit)
	return openapi.MaterialDimension(dimension)
}

func materialUnitPointer(value *openapi.MaterialUnit) *string {
	if value == nil {
		return nil
	}
	unit := string(*value)
	return &unit
}
func mlPricingGroupDTO(item machinelogbook.PricingGroup) openapi.PricingGroup {
	rules := make([]openapi.PricingRule, 0, len(item.Rules))
	for _, rule := range item.Rules {
		rules = append(rules, mlPricingRuleDTO(rule))
	}
	return openapi.PricingGroup{
		Id:          item.ID,
		Name:        item.Name,
		Description: nullableString(item.Description),
		Active:      item.Active,
		IsDefault:   item.IsDefault,
		Position:    int(item.Position),
		Rules:       rules,
		Version:     item.Version,
		CreatedAt:   item.CreatedAt,
		UpdatedAt:   item.UpdatedAt,
	}
}
func mlMaterialPricesDTO(items []machinelogbook.MaterialPrice) []openapi.MaterialPrice {
	out := make([]openapi.MaterialPrice, 0, len(items))
	for _, item := range items {
		out = append(out, openapi.MaterialPrice{
			PricingGroupId:   item.PricingGroupID,
			PricingGroupName: item.PricingGroupName,
			Rate:             item.Rate,
			Source:           openapi.MaterialPriceSource(item.Source),
			PricingRuleId:    item.PricingRuleID,
		})
	}
	return out
}

func lastPurchaseDTO(item *machinelogbook.LastPurchase) nullable.Nullable[openapi.LastPurchase] {
	if item == nil {
		return nullable.NewNullNullable[openapi.LastPurchase]()
	}
	return nullable.NewNullableWithValue(openapi.LastPurchase{UnitCost: item.UnitCost, OccurredAt: item.OccurredAt})
}

func mlMaterialDTO(item machinelogbook.Material) openapi.Material {
	return openapi.Material{
		Id:                 item.ID,
		DisplayId:          item.DisplayID,
		Name:               item.Name,
		MaterialTypeCode:   item.MaterialTypeCode,
		MachineUse:         item.MachineUse,
		Prices:             mlMaterialPricesDTO(item.Prices),
		Attention:          attentionDTO(item.Attention),
		Kind:               openapi.MaterialKind(item.Kind),
		Variant:            nullableString(item.Variant),
		VariantId:          nullableUUIDValue(item.VariantID),
		Manufacturer:       nullableString(item.Manufacturer),
		PackageSize:        nullableDecimalValue(item.PackageSize),
		CountLabel:         nullableString(item.CountLabel),
		StorageLocation:    nullableString(item.StorageLocation),
		Notes:              nullableString(item.Notes),
		MaterialTypeId:     item.MaterialTypeID,
		MaterialTypeName:   item.MaterialTypeName,
		ColorName:          nullableString(item.ColorName),
		ColorHex:           nullableString(item.ColorHex),
		Unit:               openapi.MaterialUnit(item.Unit),
		Dimension:          materialDimension(item.Unit),
		Active:             item.Active,
		LowStockThreshold:  nullableDecimalValue(item.LowStockThreshold),
		FilamentDiameterMm: nullableDecimalValue(item.FilamentDiameterMM),
		Quantity:           item.Quantity,
		AssignedQuantity:   item.AssignedQuantity,
		UnassignedQuantity: item.UnassignedQuantity,
		InventoryValue:     item.InventoryValue,
		AverageUnitCost:    item.AverageUnitCost,
		LastPurchase:       lastPurchaseDTO(item.LastPurchase),
		RecentConsumption:  item.RecentConsumption,
		StockState:         openapi.StockState(item.StockState),
		Version:            item.Version,
		InventoryVersion:   item.InventoryVersion,
		CreatedAt:          item.CreatedAt,
		UpdatedAt:          item.UpdatedAt,
	}
}
func mlInventoryTransactionDTO(item machinelogbook.InventoryTransaction) openapi.InventoryTransaction {
	var reason nullable.Nullable[openapi.InventoryAdjustmentReason]
	if item.AdjustmentReason == nil {
		reason = nullable.NewNullNullable[openapi.InventoryAdjustmentReason]()
	} else {
		reason = nullable.NewNullableWithValue(openapi.InventoryAdjustmentReason(*item.AdjustmentReason))
	}
	return openapi.InventoryTransaction{
		Id:                  item.ID,
		MaterialId:          item.MaterialID,
		Kind:                openapi.InventoryTransactionKind(item.Kind),
		QuantityDelta:       item.QuantityDelta,
		UnitAcquisitionCost: item.UnitAcquisitionCost,
		InventoryValueDelta: item.InventoryValueDelta,
		TotalPurchasePrice:  nullableMoney(item.TotalPurchasePrice),
		OccurredAt:          item.OccurredAt,
		Supplier:            nullableString(item.Supplier),
		Note:                nullableString(item.Note),
		AdjustmentReason:    reason,
		Reference:           nullableString(item.Reference),
		MachineJobId:        nullableUUIDValue(item.MachineJobID),
		MachineJobDisplayId: nullableString(item.MachineJobDisplayID),
		OrderId:             nullableUUIDValue(item.OrderID),
		OrderReference:      nullableString(item.OrderReference),
		SpoolId:             nullableUUIDValue(item.SpoolID),
		SpoolDisplayId:      nullableString(item.SpoolDisplayID),
		FromSpoolId:         nullableUUIDValue(item.FromSpoolID),
		FromSpoolDisplayId:  nullableString(item.FromSpoolDisplayID),
		ToSpoolId:           nullableUUIDValue(item.ToSpoolID),
		ToSpoolDisplayId:    nullableString(item.ToSpoolDisplayID),
		TransferQuantity:    nullableDecimalValue(item.TransferQuantity),
		ActorName:           nullableString(item.ActorName),
		CreatedAt:           item.CreatedAt,
	}
}
func mlInventoryResultDTO(item machinelogbook.InventoryMutationResult) openapi.InventoryMutationResult {
	return openapi.InventoryMutationResult{
		Material:    mlMaterialDTO(item.Material),
		Transaction: mlInventoryTransactionDTO(item.Transaction),
	}
}
func mlJobDTO(item machinelogbook.MachineJob) openapi.MachineJob {
	var customer nullable.Nullable[openapi.BillingParty]
	if item.Customer == nil {
		customer = nullable.NewNullNullable[openapi.BillingParty]()
	} else {
		customer = nullable.NewNullableWithValue(mlBillingPartyDTO(*item.Customer))
	}
	var operator nullable.Nullable[openapi.Operator]
	if item.Operator == nil {
		operator = nullable.NewNullNullable[openapi.Operator]()
	} else {
		operator = nullable.NewNullableWithValue(mlOperatorDTO(*item.Operator))
	}
	var snapshot nullable.Nullable[openapi.MachineJobPricingSnapshot]
	if item.PricingSnapshot == nil {
		snapshot = nullable.NewNullNullable[openapi.MachineJobPricingSnapshot]()
	} else {
		rules := make([]openapi.PricingSnapshotRule, 0, len(item.PricingSnapshot.Rules))
		for _, r := range item.PricingSnapshot.Rules {
			rules = append(
				rules,
				openapi.PricingSnapshotRule{
					SourceRuleId: nullableUUIDValue(r.SourceRuleID),
					Kind:         openapi.PricingRuleKind(r.Kind),
					Label:        r.Label,
					Selector:     r.Selector,
					Unit:         r.Unit,
					Measure:      runMeasureKeyValue(r.Measure),
					BlockSize:    nullableInt32Value(r.BlockSize),
					Rate:         nullableDecimalValue(r.Rate),
					Missing:      r.Missing,
				},
			)
		}
		snapshot = nullable.NewNullableWithValue(openapi.MachineJobPricingSnapshot{
			Id:               item.PricingSnapshot.ID,
			Revision:         item.PricingSnapshot.Revision,
			PricingGroupName: item.PricingSnapshot.PricingGroupName,
			Currency:         openapi.MachineJobPricingSnapshotCurrency(item.PricingSnapshot.Currency),
			Reason:           openapi.MachineJobPricingSnapshotReason(item.PricingSnapshot.Reason),
			Complete:         item.PricingSnapshot.Complete,
			CalculatedAmount: nullableMoney(item.PricingSnapshot.CalculatedAmount),
			Rules:            rules,
			CapturedAt:       item.PricingSnapshot.CapturedAt,
		})
	}
	var adjustment nullable.Nullable[openapi.MachineJobPriceAdjustment]
	if item.PriceAdjustment == nil {
		adjustment = nullable.NewNullNullable[openapi.MachineJobPriceAdjustment]()
	} else {
		adjustment = nullable.NewNullableWithValue(openapi.MachineJobPriceAdjustment{
			Kind:       openapi.PriceAdjustmentKind(item.PriceAdjustment.Kind),
			Value:      item.PriceAdjustment.Value,
			Reason:     item.PriceAdjustment.Reason,
			AdjustedAt: item.PriceAdjustment.AdjustedAt,
		})
	}
	artifact := nullable.NewNullNullable[openapi.PrintArtifactReference]()
	if item.Artifact != nil {
		artifact = nullable.NewNullableWithValue(mlArtifactReferenceDTO(*item.Artifact))
	}
	return openapi.MachineJob{
		Id:                item.ID,
		DisplayId:         item.DisplayID,
		Title:             nullableString(item.Title),
		Status:            openapi.MachineJobStatus(item.Status),
		Artifact:          artifact,
		PriceAdjustment:   adjustment,
		Machine:           mlMachineDTO(item.Machine),
		Runs:              mlRunDTOs(item.Runs),
		Measures:          mlMeasuresDTO(item.Measures),
		StartedAt:         nullableValue(item.StartedAt),
		EndedAt:           nullableValue(item.EndedAt),
		ExpectedEndAt:     nullableValue(item.ExpectedEndAt),
		DurationSeconds:   item.DurationSeconds,
		Customer:          customer,
		Operator:          operator,
		Outcome:           openapi.MachineJobOutcome(item.Outcome),
		OutcomeOverridden: item.OutcomeOverridden,
		Notes:             nullableString(item.Notes),
		PricingStatus:     openapi.PricingStatus(item.PricingStatus),
		NothingToBill:     item.NothingToBill(),
		PricingSnapshot:   snapshot,
		CalculatedPrice:   nullableMoney(item.CalculatedPrice),
		EffectivePrice:    nullableMoney(item.EffectivePrice),
		HiddenFromSignage: item.HiddenFromSignage,
		Attention:         mlJobAttentionDTO(item.Attention),
		Version:           item.Version,
		CreatedAt:         item.CreatedAt,
		UpdatedAt:         item.UpdatedAt,
	}
}

func mlArtifactReferenceDTO(item machinelogbook.ArtifactReference) openapi.PrintArtifactReference {
	return openapi.PrintArtifactReference{
		Id:           item.ID,
		Sha256:       item.SHA256,
		ParserStatus: openapi.PrintArtifactParserStatus(item.ParserStatus),
	}
}
func mlOverviewDTO(item machinelogbook.Overview) openapi.MachineLogbookOverview {
	jobs := make([]openapi.MachineJob, 0, len(item.RecentJobs))
	for _, j := range item.RecentJobs {
		jobs = append(jobs, mlJobDTO(j))
	}
	materials := make([]openapi.Material, 0, len(item.LowStockMaterials))
	for _, m := range item.LowStockMaterials {
		materials = append(materials, mlMaterialDTO(m))
	}
	activity := make([]openapi.DailyJobActivity, 0, len(item.Activity))
	for _, a := range item.Activity {
		activity = append(activity, openapi.DailyJobActivity{Date: openapi_types.Date{Time: a.Date}, Count: a.Jobs})
	}
	result := openapi.MachineLogbookOverview{
		JobsToday:                 item.JobsToday,
		JobsThisWeek:              item.JobsThisWeek,
		UnassignedJobs:            item.UnassignedJobs,
		UnassignedEstimatedAmount: item.UnassignedEstimatedAmount,
		FailedOrPartialThisWeek:   item.FailedOrPartialThisWeek,
		LowStockItems:             item.LowStockItems,
		RecentJobs:                jobs,
		LowStockMaterials:         materials,
		Activity:                  activity,
		RunningNow:                nullable.NewNullNullable[int64](),
		RunningMachineNames:       nullable.NewNullNullable[[]string](),
		NeedsOutcome:              nullable.NewNullNullable[int64](),
		UnassignedRuns:            nullable.NewNullNullable[int64](),
		BillingIssues:             nullable.NewNullNullable[int64](),
		ActiveItems:               nullable.NewNullNullable[[]openapi.WorkItem](),
		ActiveTotal:               nullable.NewNullNullable[int64](),
	}
	mlOverviewWorkItemsDTO(item, &result)
	return result
}
func mlStatisticPoints(items []machinelogbook.StatisticPoint) []openapi.StatisticPoint {
	result := make([]openapi.StatisticPoint, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticPoint{Key: item.Key, Label: item.Label, Value: item.Value})
	}
	return result
}
func mlStatisticsDTO(item machinelogbook.Statistics) openapi.MachineLogbookStatistics {
	months := make([]openapi.StatisticMonth, 0, len(item.Months))
	for _, m := range item.Months {
		months = append(
			months,
			openapi.StatisticMonth{Month: m.Month, Charges: m.Charges, MaterialCost: m.MaterialCost, Losses: m.Losses},
		)
	}
	runtime := make([]openapi.StatisticRuntimePoint, 0, len(item.Runtime))
	for _, r := range item.Runtime {
		runtime = append(
			runtime,
			openapi.StatisticRuntimePoint{
				BucketStart: openapi_types.Date{Time: r.BucketStart},
				MachineId:   r.MachineID,
				Hours:       r.Hours,
			},
		)
	}
	machines := make([]openapi.StatisticMachine, 0, len(item.Machines))
	for _, m := range item.Machines {
		machines = append(
			machines,
			openapi.StatisticMachine{
				MachineId:          m.MachineID,
				Name:               m.Name,
				ProcessName:        m.ProcessName,
				Jobs:               m.Jobs,
				RuntimeHours:       m.RuntimeHours,
				FailureRate:        m.FailureRate,
				Charges:            m.Charges,
				RuntimeShare:       m.RuntimeShare,
				Utilization:        m.Utilization,
				OpenDayUtilization: m.OpenDayUtilization,
			},
		)
	}
	return openapi.MachineLogbookStatistics{
		MaterialUsageByType: mlStatisticPoints(item.MaterialUsageByType),
		MachineRuntimeHours: mlStatisticPoints(item.MachineRuntimeHours),
		MachineJobCounts:    mlStatisticPoints(item.MachineJobCounts),
		AcquisitionCost:     mlStatisticPoints(item.AcquisitionCost),
		CustomerCharges:     mlStatisticPoints(item.CustomerCharges),
		AdjustmentLoss:      mlStatisticPoints(item.AdjustmentLoss),
		MachineFailureRates: mlStatisticPoints(item.MachineFailureRates),
		Totals: mlStatisticTotalsDTO(
			item.Totals,
		),
		PreviousTotals:     mlStatisticTotalsDTO(item.PreviousTotals),
		Months:             months,
		RuntimeGranularity: openapi.MachineLogbookStatisticsRuntimeGranularity(item.RuntimeGranularity),
		Runtime:            runtime,
		MaterialCostByType: mlStatisticPoints(item.MaterialCostByType),
		Machines:           machines,
		UsageByWeekdayHour: mlWeekdayHoursDTO(item.UsageByWeekdayHour),
		JobsByOutcome:      mlOutcomeCountsDTO(item.JobsByOutcome),
		JobsByWeek:         mlWeeksDTO(item.JobsByWeek),
		MaterialByMonth:    mlMaterialMonthsDTO(item.MaterialByMonth),
		MaterialLossByType: mlStatisticPoints(item.MaterialLossByType),
		MaterialChargesByType: mlStatisticPoints(
			item.MaterialChargesByType,
		),
		PricingGroups:      mlPricingGroupsDTO(item.PricingGroups),
		PricingGroupMonths: mlPricingGroupMonthsDTO(item.PricingGroupMonths),
	}
}

func mlWeekdayHoursDTO(items []machinelogbook.StatisticWeekdayHour) []openapi.StatisticWeekdayHour {
	result := make([]openapi.StatisticWeekdayHour, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticWeekdayHour{
			Weekday: item.Weekday, Hour: item.Hour, Runs: item.Runs, Minutes: item.Minutes,
		})
	}
	return result
}

func mlOutcomeCountsDTO(items []machinelogbook.StatisticOutcomeCount) []openapi.StatisticOutcomeCount {
	result := make([]openapi.StatisticOutcomeCount, 0, len(items))
	for _, item := range items {
		result = append(
			result,
			openapi.StatisticOutcomeCount{Outcome: openapi.StatisticOutcomeCountOutcome(item.Outcome), Jobs: item.Jobs},
		)
	}
	return result
}

func mlWeeksDTO(items []machinelogbook.StatisticWeek) []openapi.StatisticWeek {
	result := make([]openapi.StatisticWeek, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticWeek{WeekStart: openapi_types.Date{Time: item.WeekStart}, Jobs: item.Jobs})
	}
	return result
}

func mlMaterialMonthsDTO(items []machinelogbook.StatisticMaterialMonth) []openapi.StatisticMaterialMonth {
	result := make([]openapi.StatisticMaterialMonth, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticMaterialMonth{
			Month:            item.Month,
			MaterialTypeId:   item.MaterialTypeID,
			MaterialTypeName: item.MaterialTypeName,
			Unit:             openapi.MaterialUnit(item.Unit),
			Quantity:         item.Quantity,
			Cost:             item.Cost,
		})
	}
	return result
}

func mlPricingGroupsDTO(items []machinelogbook.StatisticPricingGroup) []openapi.StatisticPricingGroup {
	result := make([]openapi.StatisticPricingGroup, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticPricingGroup{
			PricingGroupName: item.PricingGroupName, Jobs: item.Jobs, Charges: item.Charges, Discounts: item.Discounts,
		})
	}
	return result
}

func mlPricingGroupMonthsDTO(items []machinelogbook.StatisticPricingGroupMonth) []openapi.StatisticPricingGroupMonth {
	result := make([]openapi.StatisticPricingGroupMonth, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.StatisticPricingGroupMonth{
			Month: item.Month, PricingGroupName: item.PricingGroupName, Charges: item.Charges,
		})
	}
	return result
}
func nullableValue[T any](value *T) nullable.Nullable[T] {
	if value == nil {
		return nullable.NewNullNullable[T]()
	}
	return nullable.NewNullableWithValue(*value)
}
func nullableUUIDValue(value *uuid.UUID) nullable.Nullable[openapi.UUIDv7] {
	if value == nil {
		return nullable.NewNullNullable[openapi.UUIDv7]()
	}
	return nullable.NewNullableWithValue(*value)
}
func nullableDecimalValue(value *string) nullable.Nullable[openapi.Decimal] {
	if value == nil {
		return nullable.NewNullNullable[openapi.Decimal]()
	}
	return nullable.NewNullableWithValue(*value)
}
func nullableMoney(value *string) nullable.Nullable[openapi.Money] {
	if value == nil {
		return nullable.NewNullNullable[openapi.Money]()
	}
	return nullable.NewNullableWithValue(*value)
}
func uuidNullable(value nullable.Nullable[openapi.UUIDv7]) *uuid.UUID {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	v := value.GetOrEmpty()
	return &v
}
func decimalNullable(value nullable.Nullable[openapi.Decimal]) *string {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	v := value.GetOrEmpty()
	return &v
}
func partyInput(value openapi.BillingPartyReference) machinelogbook.PartyReference {
	return machinelogbook.PartyReference{Kind: machinelogbook.PartyKind(value.Kind), ID: value.Id}
}
func usageInputs(values []openapi.MachineJobUsageInput) []machinelogbook.UsageInput {
	items := make([]machinelogbook.UsageInput, 0, len(values))
	for _, v := range values {
		materialID := uuid.Nil
		if value := uuidNullable(v.MaterialId); value != nil {
			materialID = *value
		}
		items = append(
			items,
			machinelogbook.UsageInput{
				MaterialID:           materialID,
				SpoolID:              uuidNullable(v.SpoolId),
				Ownership:            machinelogbook.UsageOwnership(v.Ownership),
				ExternalMaterialName: nullableStringPointer(v.ExternalMaterialName),
				Label:                nullableStringPointer(v.Label),
				MaterialTypeID:       uuidNullable(v.MaterialTypeId),
				Quantity:             v.Quantity,
				QuantityBasis:        machinelogbook.QuantityBasis(v.QuantityBasis),
			},
		)
	}
	return items
}
func defaultInt(value *int, fallback int) int {
	if value == nil {
		return fallback
	}
	return *value
}
func defaultString(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}
func stringEnum[T ~string](value *T) *string {
	if value == nil {
		return nil
	}
	v := string(*value)
	return &v
}
func utcDayBounds(from, to time.Time) (time.Time, time.Time) {
	return from.UTC(), to.UTC().Add(24 * time.Hour)
}

func mlWorkItemDTO(item machinelogbook.WorkItem) openapi.WorkItem {
	var customer nullable.Nullable[openapi.BillingParty]
	if item.Customer == nil {
		customer = nullable.NewNullNullable[openapi.BillingParty]()
	} else {
		customer = nullable.NewNullableWithValue(mlBillingPartyDTO(*item.Customer))
	}
	var operator nullable.Nullable[openapi.Operator]
	if item.Operator == nil {
		operator = nullable.NewNullNullable[openapi.Operator]()
	} else {
		operator = nullable.NewNullableWithValue(mlOperatorDTO(*item.Operator))
	}
	var billing nullable.Nullable[openapi.WorkItemBilling]
	if item.Billing == nil {
		billing = nullable.NewNullNullable[openapi.WorkItemBilling]()
	} else {
		billing = nullable.NewNullableWithValue(openapi.WorkItemBilling{
			State:          openapi.JobBillingState(item.Billing.State),
			OrderId:        nullableUUIDValue(item.Billing.OrderID),
			OrderReference: nullableString(item.Billing.OrderReference),
		})
	}
	var progress nullable.Nullable[int]
	if item.ProgressPercent == nil {
		progress = nullable.NewNullNullable[int]()
	} else {
		progress = nullable.NewNullableWithValue(*item.ProgressPercent)
	}
	version := item.Version
	var consumption *openapi.WorkItemConsumption
	if item.Consumption.Materials != nil {
		materials := make([]struct {
			MaterialTypeName string               `json:"materialTypeName"`
			Quantity         openapi.Decimal      `json:"quantity"`
			Unit             openapi.MaterialUnit `json:"unit"`
		}, 0, len(item.Consumption.Materials))
		for _, m := range item.Consumption.Materials {
			materials = append(materials, struct {
				MaterialTypeName string               `json:"materialTypeName"`
				Quantity         openapi.Decimal      `json:"quantity"`
				Unit             openapi.MaterialUnit `json:"unit"`
			}{m.MaterialTypeName, m.Quantity, openapi.MaterialUnit(m.Unit)})
		}
		consumption = &openapi.WorkItemConsumption{
			Materials: materials,
			Measures:  mlMeasuresDTO(item.Consumption.Measures),
		}
	}
	return openapi.WorkItem{
		Consumption: consumption,
		Kind:        openapi.WorkItemKind(item.Kind),
		Id:          item.ID,
		DisplayId:   item.DisplayID,
		Title:       nullableString(item.Title),
		FileName:    nullableString(item.FileName),
		RunCount:    item.RunCount,
		MachineId:   item.MachineID,
		MachineName: item.MachineName,
		Customer:    customer,
		Operator:    operator,
		Status:      openapi.WorkItemStatus(item.Status),
		Source:      openapi.WorkItemSource(item.Source),
		StartedAt:   item.StartedAt,
		EndsAt: nullableValue(
			item.EndsAt,
		),
		EstimatedEndAt:  nullableValue(item.EstimatedEndAt),
		ProgressPercent: progress,
		EffectivePrice:  nullableMoney(item.EffectivePrice),
		Billing:         billing,
		Attention:       mlWorkItemAttentionDTO(item.Attention),
		Version:         &version,
	}
}

// mlWorkItemAttentionDTO is nil (left out) for overview rows, where attention is not computed.
func mlWorkItemAttentionDTO(items []machinelogbook.Attention) *[]openapi.MachineJobAttention {
	if items == nil {
		return nil
	}
	result := mlJobAttentionDTO(items)
	return &result
}

func mlJobAttentionDTO(items []machinelogbook.Attention) []openapi.MachineJobAttention {
	result := make([]openapi.MachineJobAttention, 0, len(items))
	for _, item := range items {
		result = append(
			result,
			openapi.MachineJobAttention{Code: openapi.MachineJobAttentionCode(item.Code), Message: item.Message},
		)
	}
	return result
}

func mlMachineAttentionDTO(items []machinelogbook.Attention) []openapi.MachineAttention {
	result := make([]openapi.MachineAttention, 0, len(items))
	for _, item := range items {
		result = append(result, openapi.MachineAttention{Code: openapi.MachineAttentionCode(item.Code), Message: item.Message})
	}
	return result
}
func mlWorkItemDTOs(items []machinelogbook.WorkItem) []openapi.WorkItem {
	result := make([]openapi.WorkItem, 0, len(items))
	for _, item := range items {
		result = append(result, mlWorkItemDTO(item))
	}
	return result
}
func mlMachineActivityDTO(item machinelogbook.MachineActivity) openapi.MachineActivity {
	current := nullable.NewNullNullable[openapi.MachineCurrentItem]()
	if item.Current != nil {
		current = nullable.NewNullableWithValue(
			openapi.MachineCurrentItem{
				Kind:      openapi.MachineCurrentItemKind(item.Current.Kind),
				Id:        item.Current.ID,
				DisplayId: item.Current.DisplayID,
				Title: nullableString(
					item.Current.Title,
				),
				FileName:  nullableString(item.Current.FileName),
				StartedAt: item.Current.StartedAt,
				EndsAt:    nullableValue(item.Current.EndsAt),
			},
		)
	}
	connector := nullable.NewNullNullable[openapi.MachineConnectorState]()
	if item.Connector != nil {
		state := nullable.NewNullNullable[openapi.MachineConnectorStateRuntimeState]()
		if item.Connector.RuntimeState != nil {
			state = nullable.NewNullableWithValue(
				openapi.MachineConnectorStateRuntimeState(*item.Connector.RuntimeState),
			)
		}
		connector = nullable.NewNullableWithValue(
			openapi.MachineConnectorState{
				RuntimeState:     state,
				RuntimeErrorCode: nullableString(item.Connector.RuntimeErrorCode),
				LastHeartbeatAt:  nullableValue(item.Connector.LastHeartbeatAt),
			},
		)
	}
	return openapi.MachineActivity{
		MachineId:        item.MachineID,
		Availability:     openapi.MachineAvailability(item.Availability),
		Current:          current,
		Connector:        connector,
		LastJobStartedAt: nullableValue(item.LastJobStartedAt),
	}
}
func mlStatisticTotalsDTO(item machinelogbook.StatisticTotals) openapi.StatisticTotals {
	return openapi.StatisticTotals{
		Jobs:               item.Jobs,
		RuntimeHours:       item.RuntimeHours,
		Charges:            item.Charges,
		MaterialCost:       item.MaterialCost,
		FailureRate:        item.FailureRate,
		NotBilled:          item.NotBilled,
		Discounts:          item.Discounts,
		Utilization:        item.Utilization,
		OpenDayUtilization: item.OpenDayUtilization,
	}
}
func mlOverviewWorkItemsDTO(item machinelogbook.Overview, result *openapi.MachineLogbookOverview) {
	if item.RunningNow == nil {
		return // the caller may not read machine jobs
	}
	result.RunningNow = nullable.NewNullableWithValue(*item.RunningNow)
	result.NeedsOutcome = nullable.NewNullableWithValue(*item.NeedsOutcome)
	result.UnassignedRuns = nullable.NewNullableWithValue(*item.UnassignedRuns)
	result.BillingIssues = nullable.NewNullableWithValue(*item.BillingIssues)
	result.ActiveTotal = nullable.NewNullableWithValue(*item.ActiveTotal)
	result.RunningMachineNames = nullable.NewNullableWithValue(append([]string{}, item.RunningMachineNames...))
	result.ActiveItems = nullable.NewNullableWithValue(mlWorkItemDTOs(item.ActiveItems))
}

func mlMemberOrganizationsDTO(items []machinelogbook.OrganizationReference) *[]openapi.OrganizationReference {
	if items == nil {
		return nil
	}
	out := make([]openapi.OrganizationReference, 0, len(items))
	for _, item := range items {
		out = append(out, openapi.OrganizationReference{Id: item.ID, Name: item.Name})
	}
	return &out
}

// processIDsPointer keeps "omitted" (nil) apart from an empty list.
func processIDsPointer(values *[]openapi.UUIDv7) []uuid.UUID {
	if values == nil {
		return nil
	}
	return uuidSlice(*values)
}
