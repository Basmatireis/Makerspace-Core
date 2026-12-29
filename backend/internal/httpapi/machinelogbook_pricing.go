package httpapi

import (
	"context"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/machinelogbook"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/optional"
	"github.com/oapi-codegen/nullable"
)

func (s *Server) ListPricingGroups(
	ctx context.Context,
	_ openapi.ListPricingGroupsRequestObject,
) (openapi.ListPricingGroupsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	items, err := s.machineLogbook.ListPricingGroups(ctx, p)
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.PricingGroup, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlPricingGroupDTO(item))
	}
	return openapi.ListPricingGroups200JSONResponse{Items: dto}, nil
}

func (s *Server) CreatePricingGroup(
	ctx context.Context,
	r openapi.CreatePricingGroupRequestObject,
) (openapi.CreatePricingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.CreatePricingGroup(
		ctx,
		p,
		r.Body.Name,
		nullableStringPointer(r.Body.Description),
		r.Body.IsDefault,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreatePricingGroup201JSONResponse(mlPricingGroupDTO(item)), nil
}

func (s *Server) UpdatePricingGroup(
	ctx context.Context,
	r openapi.UpdatePricingGroupRequestObject,
) (openapi.UpdatePricingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	item, err := s.machineLogbook.UpdatePricingGroup(
		ctx,
		p,
		r.PricingGroupId,
		r.Body.ExpectedVersion,
		r.Body.Name,
		nullableStringPointer(r.Body.Description),
		r.Body.Active,
		r.Body.IsDefault,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdatePricingGroup200JSONResponse(mlPricingGroupDTO(item)), nil
}

func (s *Server) CreatePricingRule(
	ctx context.Context,
	r openapi.CreatePricingRuleRequestObject,
) (openapi.CreatePricingRuleResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if r.Body.Kind == openapi.PricingRuleKindStockArticle {
		if uuidNullable(r.Body.MaterialTypeVariantId) != nil {
			return nil, apperror.Invalid("materialTypeVariantId applies to material rules only")
		}
		materialID := uuidNullable(r.Body.MaterialId)
		if materialID == nil || r.Body.ProcessId.IsSpecified() && !r.Body.ProcessId.IsNull() ||
			r.Body.MaterialTypeId.IsSpecified() && !r.Body.MaterialTypeId.IsNull() ||
			r.Body.Measure.IsSpecified() && !r.Body.Measure.IsNull() {
			return nil, invalidRequest("stock_article rules require only materialId")
		}
		item, err := s.machineLogbook.CreateStockArticlePricingRule(
			ctx, p, r.PricingGroupId, *materialID, r.Body.Rate, requestIDPointer(ctx),
		)
		if err != nil {
			return nil, err
		}
		return openapi.CreatePricingRule201JSONResponse(mlPricingRuleDTO(item)), nil
	}
	if r.Body.MaterialId.IsSpecified() && !r.Body.MaterialId.IsNull() {
		return nil, invalidRequest("materialId applies to stock_article rules only")
	}
	item, err := s.machineLogbook.CreatePricingRuleWithVariant(
		ctx,
		p,
		r.PricingGroupId,
		machinelogbook.PricingRuleKind(r.Body.Kind),
		uuidNullable(r.Body.ProcessId),
		uuidNullable(r.Body.MaterialTypeId),
		uuidNullable(r.Body.MaterialTypeVariantId),
		runMeasureKeyNullable(r.Body.Measure),
		r.Body.Rate,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.CreatePricingRule201JSONResponse(mlPricingRuleDTO(item)), nil
}

func (s *Server) UpdatePricingRule(
	ctx context.Context,
	r openapi.UpdatePricingRuleRequestObject,
) (openapi.UpdatePricingRuleResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if r.Body.Kind == openapi.PricingRuleKindStockArticle {
		if uuidNullable(r.Body.MaterialTypeVariantId) != nil {
			return nil, apperror.Invalid("materialTypeVariantId applies to material rules only")
		}
		materialID := uuidNullable(r.Body.MaterialId)
		if materialID == nil || r.Body.ProcessId.IsSpecified() && !r.Body.ProcessId.IsNull() ||
			r.Body.MaterialTypeId.IsSpecified() && !r.Body.MaterialTypeId.IsNull() ||
			r.Body.Measure.IsSpecified() && !r.Body.Measure.IsNull() {
			return nil, invalidRequest("stock_article rules require only materialId")
		}
		item, err := s.machineLogbook.UpdateStockArticlePricingRule(
			ctx, p, r.PricingRuleId, r.Body.ExpectedVersion, *materialID, r.Body.Rate, r.Body.Active, requestIDPointer(ctx),
		)
		if err != nil {
			return nil, err
		}
		return openapi.UpdatePricingRule200JSONResponse(mlPricingRuleDTO(item)), nil
	}
	if r.Body.MaterialId.IsSpecified() && !r.Body.MaterialId.IsNull() {
		return nil, invalidRequest("materialId applies to stock_article rules only")
	}
	item, err := s.machineLogbook.UpdatePricingRuleWithVariant(
		ctx,
		p,
		r.PricingRuleId,
		r.Body.ExpectedVersion,
		machinelogbook.PricingRuleKind(r.Body.Kind),
		uuidNullable(r.Body.ProcessId),
		uuidNullable(r.Body.MaterialTypeId),
		uuidNullable(r.Body.MaterialTypeVariantId),
		runMeasureKeyNullable(r.Body.Measure),
		r.Body.Rate,
		r.Body.Active,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.UpdatePricingRule200JSONResponse(mlPricingRuleDTO(item)), nil
}

func (s *Server) SetBillingPartyPricingGroup(
	ctx context.Context,
	r openapi.SetBillingPartyPricingGroupRequestObject,
) (openapi.SetBillingPartyPricingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	_, err = s.machineLogbook.SetPartyPricingGroup(
		ctx,
		p,
		machinelogbook.PartyReference{Kind: machinelogbook.PartyKind(r.Body.Party.Kind), ID: r.Body.Party.Id},
		uuidNullable(r.Body.PricingGroupId),
		r.Body.ExpectedVersion,
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetBillingPartyPricingGroup204Response{}, nil
}

func pricingMembersDTO(members machinelogbook.PricingMembers) openapi.PricingMembers {
	dto := openapi.PricingMembers{
		Roles:             make([]openapi.PricingMemberRole, 0, len(members.Roles)),
		OrganizationKinds: make([]openapi.PricingMemberOrganizationKind, 0, len(members.Kinds)),
		Organizations:     make([]openapi.PricingMemberOrganization, 0, len(members.Organizations)),
	}
	for _, item := range members.Roles {
		dto.Roles = append(dto.Roles, openapi.PricingMemberRole{
			RoleId: item.RoleID, Name: item.RoleName, PricingGroupId: nullableUUIDValue(item.PricingGroupID),
		})
	}
	for _, item := range members.Kinds {
		dto.OrganizationKinds = append(dto.OrganizationKinds, openapi.PricingMemberOrganizationKind{
			Kind: openapi.OrganizationKind(item.Kind), PricingGroupId: nullableUUIDValue(item.PricingGroupID),
		})
	}
	for _, item := range members.Organizations {
		dto.Organizations = append(dto.Organizations, openapi.PricingMemberOrganization{
			OrganizationId: item.OrganizationID, Name: item.Name, Kind: openapi.OrganizationKind(item.Kind),
			PricingGroupId: item.PricingGroupID, Version: item.Version,
		})
	}
	return dto
}

func (s *Server) ListPricingMembers(
	ctx context.Context,
	_ openapi.ListPricingMembersRequestObject,
) (openapi.ListPricingMembersResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	members, err := s.machineLogbook.ListPricingMembers(ctx, p)
	if err != nil {
		return nil, err
	}
	return openapi.ListPricingMembers200JSONResponse(pricingMembersDTO(members)), nil
}

func (s *Server) SetPricingMember(
	ctx context.Context,
	r openapi.SetPricingMemberRequestObject,
) (openapi.SetPricingMemberResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	members, err := s.machineLogbook.SetPricingMember(
		ctx,
		p,
		machinelogbook.PricingMemberInput{
			RoleID:         r.Body.RoleId,
			Kind:           optional.Convert[machinelogbook.OrganizationKind](r.Body.OrganizationKind),
			PricingGroupID: uuidNullable(r.Body.PricingGroupId),
		},
		requestIDPointer(ctx),
	)
	if err != nil {
		return nil, err
	}
	return openapi.SetPricingMember200JSONResponse(pricingMembersDTO(members)), nil
}

func (s *Server) OrderPricingGroups(
	ctx context.Context,
	r openapi.OrderPricingGroupsRequestObject,
) (openapi.OrderPricingGroupsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	items, err := s.machineLogbook.OrderPricingGroups(ctx, p, r.Body.PricingGroupIds, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto := make([]openapi.PricingGroup, 0, len(items))
	for _, item := range items {
		dto = append(dto, mlPricingGroupDTO(item))
	}
	return openapi.OrderPricingGroups200JSONResponse{Items: dto}, nil
}

func (s *Server) DeletePricingGroup(
	ctx context.Context,
	r openapi.DeletePricingGroupRequestObject,
) (openapi.DeletePricingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err = s.machineLogbook.DeletePricingGroup(
		ctx, p, r.PricingGroupId, r.Body.ExpectedVersion, requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeletePricingGroup204Response{}, nil
}

func (s *Server) GetPriceQuote(
	ctx context.Context,
	r openapi.GetPriceQuoteRequestObject,
) (openapi.GetPriceQuoteResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	quote, err := s.machineLogbook.QuotePrice(
		ctx,
		p,
		machinelogbook.PriceQuoteInput{
			MachineID:  r.Params.MachineId,
			Hours:      r.Params.Hours,
			MaterialID: r.Params.MaterialId,
			Quantity:   r.Params.Quantity,
		},
	)
	if err != nil {
		return nil, err
	}
	return openapi.GetPriceQuote200JSONResponse(priceQuoteDTO(quote)), nil
}

func priceQuoteDTO(quote machinelogbook.PriceQuote) openapi.PriceQuote {
	dto := openapi.PriceQuote{
		Machine:  nullable.NewNullNullable[openapi.PriceQuoteMachine](),
		Material: nullable.NewNullNullable[openapi.PriceQuoteMaterial](),
		Hours:    nullableDecimalValue(quote.Hours),
		Quantity: nullableDecimalValue(quote.Quantity),
		Groups:   make([]openapi.PriceQuoteGroup, 0, len(quote.Groups)),
	}
	if m := quote.Machine; m != nil {
		dto.Machine = nullable.NewNullableWithValue(
			openapi.PriceQuoteMachine{Id: m.ID, Name: m.Name, ProcessName: m.ProcessName},
		)
	}
	if m := quote.Material; m != nil {
		typeName := nullable.NewNullNullable[string]()
		if m.MaterialTypeName != nil {
			typeName = nullable.NewNullableWithValue(*m.MaterialTypeName)
		}
		dto.Material = nullable.NewNullableWithValue(
			openapi.PriceQuoteMaterial{
				Id:               m.ID,
				DisplayId:        m.DisplayID,
				Name:             m.Name,
				Unit:             openapi.MaterialUnit(m.Unit),
				MaterialTypeName: typeName,
				Variant:          nullableString(m.Variant),
			},
		)
	}
	for _, g := range quote.Groups {
		source := nullable.NewNullNullable[openapi.MaterialPriceSource]()
		if g.MaterialPriceSource != nil {
			source = nullable.NewNullableWithValue(openapi.MaterialPriceSource(*g.MaterialPriceSource))
		}
		dto.Groups = append(
			dto.Groups,
			openapi.PriceQuoteGroup{
				PricingGroupId:      g.PricingGroupID,
				Name:                g.Name,
				IsDefault:           g.IsDefault,
				MachineRate:         nullableDecimalValue(g.MachineRate),
				MachineAmount:       nullableMoney(g.MachineAmount),
				MaterialRate:        nullableDecimalValue(g.MaterialRate),
				MaterialAmount:      nullableMoney(g.MaterialAmount),
				MaterialPriceSource: source,
				Total:               nullableMoney(g.Total),
				Complete:            g.Complete,
			},
		)
	}
	return dto
}

func (s *Server) DeletePricingRule(
	ctx context.Context,
	r openapi.DeletePricingRuleRequestObject,
) (openapi.DeletePricingRuleResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	if err = s.machineLogbook.DeletePricingRule(
		ctx, p, r.PricingRuleId, r.Body.ExpectedVersion, requestIDPointer(ctx),
	); err != nil {
		return nil, err
	}
	return openapi.DeletePricingRule204Response{}, nil
}
