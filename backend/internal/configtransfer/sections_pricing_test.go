package configtransfer

import (
	"slices"
	"testing"
)

func TestFileGroupOrder(t *testing.T) {
	groups := []pricingGroupEntry{{Name: "Alpha"}, {Name: "Beta"}, {Name: "Gamma"}}
	if got := fileGroupOrder(&pricingData{Groups: groups}); !slices.Equal(got, []string{"alpha", "beta", "gamma"}) {
		t.Fatalf("a file without priorities keeps its order: %v", got)
	}
	// Files of older releases list the groups by name and give the roles priorities, the largest first.
	old := pricingData{Groups: groups, RolePricingGroups: []rolePricingEntry{
		{Role: "a", PricingGroup: "beta", Priority: ptr(int32(10))},
		{Role: "b", PricingGroup: "Gamma", Priority: ptr(int32(30))},
		{Role: "c", PricingGroup: "Beta", Priority: ptr(int32(20))},
	}}
	if got := fileGroupOrder(&old); !slices.Equal(got, []string{"gamma", "beta", "alpha"}) {
		t.Fatalf("a file with priorities: %v", got)
	}
}
