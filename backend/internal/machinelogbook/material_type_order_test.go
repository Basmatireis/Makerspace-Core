package machinelogbook

import (
	"slices"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	machinelogbookdb "github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
)

func TestSplittingAVariantKeepsArticlesPricesAndOldJobs(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	matte, own, plain := f.pricedArticles(t)
	matteSpool, plainSpool := f.spoolFor(t, matte), f.spoolFor(t, plain)
	input := f.input(-10*time.Hour, time.Hour, "successful")
	input.Usages = []UsageInput{
		{MaterialID: plain.ID, SpoolID: &plainSpool.ID, Quantity: "10"},
		{MaterialID: matte.ID, SpoolID: &matteSpool.ID, Quantity: "10"},
	}
	// 1 h at 10, 10 g at the type rate 0.1, 10 g at the variant rate 0.2.
	job := f.create(t, input)
	if price(job.CalculatedPrice) != "13" {
		t.Fatalf("job price %s", price(job.CalculatedPrice))
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO website_material_types (material_type_id, group_slug) VALUES ($1, 'folie')`,
		f.materialType.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := f.pool.Exec(ctx, `INSERT INTO website_material_variant_names (variant_id, name) VALUES ($1, '{"de":"Matt"}')`,
		matte.VariantID); err != nil {
		t.Fatal(err)
	}

	name := "Split matte " + f.suffix
	split, err := f.s.SplitMaterialTypeVariant(ctx, f.p, f.materialType.ID, *matte.VariantID, name, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	if split.Name != name || split.MaterialCount != 2 || len(split.Variants) != 0 || split.Kind != f.materialType.Kind ||
		split.Unit != f.materialType.Unit || !slices.Equal(split.ProcessIDs, f.materialType.ProcessIDs) {
		t.Fatalf("new type: %+v", split)
	}
	if left := f.typeVariants(t, f.materialType.ID); len(left) != 0 {
		t.Fatalf("variant left behind: %+v", left)
	}
	if n := f.count(t, `SELECT count(*) FROM website_material_types w JOIN website_material_type_names n USING (material_type_id)
		WHERE w.material_type_id = $1 AND w.group_slug = 'folie' AND n.name->>'de' = 'Matt'`, split.ID); n != 1 {
		t.Fatal("the new type did not take over its place and name on the website")
	}

	moved, err := f.s.GetMaterial(ctx, f.p, matte.ID)
	if err != nil {
		t.Fatal(err)
	}
	if moved.MaterialTypeID != split.ID || moved.Variant != nil || moved.Name != name+" · Black" {
		t.Fatalf("moved article: %+v", moved)
	}
	if got := priceIn(t, moved, f.group.ID); got.Rate != "0.2" || got.Source != PriceFromMaterialType {
		t.Fatalf("price of the moved article: %+v", got)
	}
	ownNow, err := f.s.GetMaterial(ctx, f.p, own.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got := priceIn(t, ownNow, f.group.ID); got.Rate != "3" || got.Source != PriceFromStockArticle {
		t.Fatalf("article with a price of its own: %+v", got)
	}

	// The rate rises after the split. A later correction of the old job still charges what it was calculated with.
	groups, err := f.s.ListPricingGroups(ctx, f.p)
	if err != nil {
		t.Fatal(err)
	}
	for _, group := range groups {
		for _, rule := range group.Rules {
			if rule.MaterialTypeID == nil || *rule.MaterialTypeID != split.ID {
				continue
			}
			if _, err = f.pool.Exec(ctx, `UPDATE pricing_rules SET rate = 5 WHERE id = $1`, rule.ID); err != nil {
				t.Fatal(err)
			}
		}
	}
	run := job.Runs[0]
	result, err := f.s.ReplaceRunUsages(ctx, f.p, run.ID, run.Version, []UsageInput{
		{MaterialID: plain.ID, SpoolID: &plainSpool.ID, Quantity: "10"},
		{MaterialID: matte.ID, SpoolID: &matteSpool.ID, Quantity: "20"},
	}, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	if got := result.Job; price(got.CalculatedPrice) != "15" || got.PricingSnapshot.Revision != 1 {
		t.Fatalf("corrected job: %s revision %d", price(got.CalculatedPrice), got.PricingSnapshot.Revision)
	}

	// The statistic counts the material under the type the article has now, at the rate of the job.
	charges, err := machinelogbookdb.New(f.pool).StatisticMaterialChargesByType(
		ctx, machinelogbookdb.StatisticMaterialChargesByTypeParams{
			FromTime: time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC), ToTime: time.Now().AddDate(1, 0, 0),
		})
	if err != nil {
		t.Fatal(err)
	}
	if !slices.ContainsFunc(charges, func(row machinelogbookdb.StatisticMaterialChargesByTypeRow) bool {
		value, _ := row.Value.Float64Value()
		return row.Key == split.ID.String() && value.Float64 == 4
	}) {
		t.Fatalf("charges of the new type: %+v", charges)
	}
}

func TestSplittingAVariantWithoutARateTakesTheTypesRate(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	article := f.article(t, MaterialInput{Variant: strPtr("Silk"), ColorName: strPtr("Gold")})
	split, err := f.s.SplitMaterialTypeVariant(
		ctx, f.p, f.materialType.ID, *article.VariantID, "Split silk "+f.suffix, &f.request,
	)
	if err != nil {
		t.Fatal(err)
	}
	moved, err := f.s.GetMaterial(ctx, f.p, article.ID)
	if err != nil {
		t.Fatal(err)
	}
	if got := priceIn(t, moved, f.group.ID); moved.MaterialTypeID != split.ID || got.Rate != "0.1" {
		t.Fatalf("moved article: %+v price %+v", moved, got)
	}
}

func TestSplittingAnInactiveTypeStaysInactive(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	matte, _, _ := f.pricedArticles(t)
	editor := restrictedPrincipal(t, f.pool, authorization.InventoryArticlesManage)
	_, err := f.s.SplitMaterialTypeVariant(ctx, editor, ids.New(), *matte.VariantID, "Elsewhere "+f.suffix, &f.request)
	if !apperror.IsCode(err, "not_found") {
		t.Fatalf("variant of another type: %v", err)
	}
	if _, err = f.pool.Exec(ctx, `UPDATE material_types SET active = false WHERE id = $1`, f.materialType.ID); err != nil {
		t.Fatal(err)
	}
	split, err := f.s.SplitMaterialTypeVariant(ctx, editor, f.materialType.ID, *matte.VariantID, "Hidden "+f.suffix, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	if split.Active {
		t.Fatal("the split made an inactive type active")
	}
}

func TestMovingAnArticleToAnotherTypeKeepsThePriceOfOldJobs(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	matte, _, _ := f.pricedArticles(t)
	spool := f.spoolFor(t, matte)
	input := f.input(-10*time.Hour, time.Hour, "successful")
	input.Usages = []UsageInput{{MaterialID: matte.ID, SpoolID: &spool.ID, Quantity: "10"}}
	job := f.create(t, input)
	other, err := f.s.CreateMaterialType(
		ctx, f.p, "Other "+f.suffix, f.materialType.Kind, f.materialType.Unit, f.materialType.ProcessIDs, &f.request,
	)
	if err != nil {
		t.Fatal(err)
	}
	current, err := f.s.GetMaterial(ctx, f.p, matte.ID)
	if err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.UpdateMaterial(ctx, f.p, matte.ID, MaterialInput{
		MaterialTypeID: other.ID, ColorName: current.ColorName, Active: true, ExpectedVersion: current.Version,
	}, &f.request); err != nil {
		t.Fatal(err)
	}
	run := job.Runs[0]
	result, err := f.s.ReplaceRunUsages(ctx, f.p, run.ID, run.Version, []UsageInput{
		{MaterialID: matte.ID, SpoolID: &spool.ID, Quantity: "20"},
	}, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	if got := result.Job; got.PricingStatus != PricingComplete || price(got.CalculatedPrice) != "14" {
		t.Fatalf("corrected job: %s (%s)", price(got.CalculatedPrice), got.PricingStatus)
	}
}

func TestMaterialTypeOrder(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	first, err := f.s.CreateMaterialType(ctx, f.p, "A order "+f.suffix, KindPart, "piece", nil, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	listed := func() []uuid.UUID {
		t.Helper()
		types, err := f.s.ListMaterialTypes(ctx, f.p)
		if err != nil {
			t.Fatal(err)
		}
		var active []uuid.UUID
		for _, item := range types {
			active = append(active, item.ID)
		}
		return active
	}
	before := listed()
	if slices.Index(before, first.ID) < slices.Index(before, f.materialType.ID) {
		t.Fatal("a new type does not come last")
	}
	order := append([]uuid.UUID{first.ID}, slices.DeleteFunc(slices.Clone(before), func(id uuid.UUID) bool {
		return id == first.ID
	})...)
	reader := restrictedPrincipal(t, f.pool, authorization.InventoryRead)
	if err = f.s.SetMaterialTypeOrder(ctx, reader, order, &f.request); !apperror.IsCode(err, "permission_denied") {
		t.Fatalf("order with inventory.read: %v", err)
	}
	if _, err = f.s.SplitMaterialTypeVariant(ctx, reader, f.materialType.ID, ids.New(), "x", nil); !apperror.IsCode(
		err, "permission_denied",
	) {
		t.Fatalf("split with inventory.read: %v", err)
	}
	if err = f.s.SetMaterialTypeOrder(ctx, f.p, order[1:], &f.request); !apperror.IsCode(err, "material_type_order_outdated") {
		t.Fatalf("order without one type: %v", err)
	}
	if err = f.s.SetMaterialTypeOrder(ctx, f.p, order, &f.request); err != nil {
		t.Fatal(err)
	}
	if after := listed(); after[0] != first.ID {
		t.Fatalf("order was not kept: %v", after)
	}
}

func TestCategoryRatePricesPartsWithoutAPriceOfTheirOwn(t *testing.T) {
	f := newVariantFixture(t)
	ctx := t.Context()
	category, err := f.s.CreateMaterialType(ctx, f.p, "Tubes "+f.suffix, KindPart, "piece", nil, &f.request)
	if err != nil {
		t.Fatal(err)
	}
	if category.MachineUse {
		t.Fatal("a part category is used on machines")
	}
	tube := f.article(t, MaterialInput{MaterialTypeID: category.ID, Name: "26 inch " + f.suffix})
	special := f.article(t, MaterialInput{MaterialTypeID: category.ID, Name: "20 inch " + f.suffix})
	if _, err = f.s.CreatePricingRule(
		ctx, f.p, f.group.ID, PricingRuleMaterial, nil, &category.ID, nil, "4", &f.request,
	); err != nil {
		t.Fatal(err)
	}
	if _, err = f.s.CreateStockArticlePricingRule(ctx, f.p, f.group.ID, special.ID, "4.5", &f.request); err != nil {
		t.Fatal(err)
	}
	for id, want := range map[uuid.UUID]string{tube.ID: "4", special.ID: "4.5"} {
		material, err := f.s.GetMaterial(ctx, f.p, id)
		if err != nil {
			t.Fatal(err)
		}
		if got := priceIn(t, material, f.group.ID); got.Rate != want {
			t.Fatalf("%s: %+v, want %s", material.Name, got, want)
		}
		quote, err := f.s.QuotePrice(ctx, f.p, PriceQuoteInput{MaterialID: &id, Quantity: ptr("1")})
		if err != nil {
			t.Fatal(err)
		}
		if got := text(quote.group(t, f.group.ID).MaterialRate); got != want {
			t.Fatalf("quote of %s: %s, want %s", material.Name, got, want)
		}
	}
}
