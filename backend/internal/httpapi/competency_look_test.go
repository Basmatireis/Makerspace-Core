package httpapi

import (
	"slices"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/trainings"
)

func TestCompetencyLookMatchesTheContract(t *testing.T) {
	spec, err := openapi.GetSwagger()
	if err != nil {
		t.Fatal(err)
	}
	for name, known := range map[string][]string{
		"CompetencyIcon": trainings.WebsiteIcons,
		"EventDrawing":   trainings.WebsiteDrawings,
	} {
		var listed []string
		for _, value := range spec.Components.Schemas[name].Value.Enum {
			listed = append(listed, value.(string))
		}
		if !slices.Equal(listed, known) {
			t.Errorf("%s: the contract has %v, the service knows %v", name, listed, known)
		}
	}
}
