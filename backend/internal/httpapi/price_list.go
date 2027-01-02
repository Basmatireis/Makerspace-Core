package httpapi

import (
	"bytes"
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/pricelist"
)

// GetPriceListPdf draws the price list for the wall or with every article.
func (s *Server) GetPriceListPdf(
	ctx context.Context,
	r openapi.GetPriceListPdfRequestObject,
) (openapi.GetPriceListPdfResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	input := machinelogbook.PriceListInput{
		Layout:   machinelogbook.PriceListLayout(r.Params.Layout),
		Language: pricelist.Language(r.Params.Language),
	}
	if r.Params.GroupIds != nil {
		input.GroupIDs = *r.Params.GroupIds
	}
	mark := s.branding.DocumentMark(ctx)
	file, err := s.machineLogbook.PriceListPDF(ctx, p, input, machinelogbook.PriceListBrand{
		Organization: mark.OrganizationName, Name: mark.DisplayName, Logo: mark.Logo,
	})
	if err != nil {
		return nil, err
	}
	return openapi.GetPriceListPdf200ApplicationpdfResponse{
		Body:          bytes.NewReader(file.Data),
		ContentLength: int64(len(file.Data)),
		Headers: openapi.GetPriceListPdf200ResponseHeaders{
			CacheControl:        "no-store",
			ContentDisposition:  attachmentDisposition(file.Filename),
			XContentTypeOptions: "nosniff",
		},
	}, nil
}
