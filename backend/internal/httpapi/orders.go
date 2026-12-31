package httpapi

import (
	"bytes"
	"context"
	"encoding/json"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/orders"
	"github.com/google/uuid"
)

// mapFinancialJSON translates separate transport/domain representations. Both sides
// have explicitly defined schemas; conversion errors are propagated, never ignored.
func mapFinancialJSON[To any](from any) (To, error) {
	var result To
	encoded, err := json.Marshal(from)
	if err != nil {
		return result, err
	}
	err = json.Unmarshal(encoded, &result)
	return result, err
}

// orderCustomerImage returns the address of the customer's picture where the reader may see it.
func orderCustomerImage(order orders.Order) *string {
	if !order.ShowCustomerImage || order.Customer == nil {
		return nil
	}
	url := apiBasePath + "/people/" + order.Customer.ID.String() + "/profile-image"
	return &url
}

func (s *Server) ListOrders(
	ctx context.Context,
	r openapi.ListOrdersRequestObject,
) (openapi.ListOrdersResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.List(
		ctx,
		p,
		defaultString(r.Params.Search),
		defaultString(r.Params.Status),
		r.Params.CustomerId,
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.OrderPage](result)
	if err != nil {
		return nil, err
	}
	for i, order := range result.Items {
		dto.Items[i].CustomerProfileImageUrl = orderCustomerImage(order)
	}
	return openapi.ListOrders200JSONResponse(dto), nil
}

func (s *Server) CreateOrder(
	ctx context.Context,
	r openapi.CreateOrderRequestObject,
) (openapi.CreateOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderDraftInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Create(ctx, p, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.CreateOrder201JSONResponse(dto), nil
}

func (s *Server) GetOrder(
	ctx context.Context,
	r openapi.GetOrderRequestObject,
) (openapi.GetOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Get(ctx, p, r.OrderId)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	dto.CustomerProfileImageUrl = orderCustomerImage(result)
	return openapi.GetOrder200JSONResponse(dto), nil
}

func (s *Server) UpdateOrder(
	ctx context.Context,
	r openapi.UpdateOrderRequestObject,
) (openapi.UpdateOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.UpdateOrderDraftInput](r.Body)
	if err != nil {
		return nil, err
	}
	input.PreserveCustomer = !r.Body.Customer.IsSpecified()
	result, err := s.orders.Update(ctx, p, r.OrderId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateOrder200JSONResponse(dto), nil
}

func (s *Server) AddOrderItem(
	ctx context.Context,
	r openapi.AddOrderItemRequestObject,
) (openapi.AddOrderItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderItemInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ChangeItem(ctx, p, r.OrderId, uuid.Nil, input, "add", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.AddOrderItem201JSONResponse(dto), nil
}

func (s *Server) UpdateOrderItem(
	ctx context.Context,
	r openapi.UpdateOrderItemRequestObject,
) (openapi.UpdateOrderItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderItemInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ChangeItem(ctx, p, r.OrderId, r.ItemId, input, "update", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateOrderItem200JSONResponse(dto), nil
}

func (s *Server) RemoveOrderItem(
	ctx context.Context,
	r openapi.RemoveOrderItemRequestObject,
) (openapi.RemoveOrderItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	itemInput := orders.OrderItemInput{ExpectedVersion: input.ExpectedVersion}
	result, err := s.orders.ChangeItem(ctx, p, r.OrderId, r.ItemId, itemInput, "remove", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.RemoveOrderItem200JSONResponse(dto), nil
}

func (s *Server) RefreshOrderItem(
	ctx context.Context,
	r openapi.RefreshOrderItemRequestObject,
) (openapi.RefreshOrderItemResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	itemInput := orders.OrderItemInput{ExpectedVersion: input.ExpectedVersion}
	result, err := s.orders.ChangeItem(ctx, p, r.OrderId, r.ItemId, itemInput, "refresh", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.RefreshOrderItem201JSONResponse(dto), nil
}

func (s *Server) SetOrderItemPriceChange(
	ctx context.Context,
	r openapi.SetOrderItemPriceChangeRequestObject,
) (openapi.SetOrderItemPriceChangeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.PriceChangeInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.SetItemPriceChange(ctx, p, r.OrderId, r.ItemId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.SetOrderItemPriceChange200JSONResponse(dto), nil
}

func (s *Server) SetOrderPriceChange(
	ctx context.Context,
	r openapi.SetOrderPriceChangeRequestObject,
) (openapi.SetOrderPriceChangeResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.PriceChangeInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.SetPriceChange(ctx, p, r.OrderId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.SetOrderPriceChange200JSONResponse(dto), nil
}

func (s *Server) SetOrderPricingGroup(
	ctx context.Context,
	r openapi.SetOrderPricingGroupRequestObject,
) (openapi.SetOrderPricingGroupResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.PricingGroupInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.SetPricingGroup(ctx, p, r.OrderId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.SetOrderPricingGroup200JSONResponse(dto), nil
}

func (s *Server) FinalizeOrder(
	ctx context.Context,
	r openapi.FinalizeOrderRequestObject,
) (openapi.FinalizeOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "finalize", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.FinalizeOrder201JSONResponse(dto), nil
}

func (s *Server) CheckoutOrder(
	ctx context.Context,
	r openapi.CheckoutOrderRequestObject,
) (openapi.CheckoutOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "checkout", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.CheckoutOrder201JSONResponse(dto), nil
}

func (s *Server) CancelOrder(
	ctx context.Context,
	r openapi.CancelOrderRequestObject,
) (openapi.CancelOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "cancel", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.CancelOrder201JSONResponse(dto), nil
}

func (s *Server) ReverseOrder(
	ctx context.Context,
	r openapi.ReverseOrderRequestObject,
) (openapi.ReverseOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "reverse", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.ReverseOrder201JSONResponse(dto), nil
}

func (s *Server) CreateReplacementOrder(
	ctx context.Context,
	r openapi.CreateReplacementOrderRequestObject,
) (openapi.CreateReplacementOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "replacements", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.CreateReplacementOrder201JSONResponse(dto), nil
}

func (s *Server) DiscardReplacementOrder(
	ctx context.Context,
	r openapi.DiscardReplacementOrderRequestObject,
) (openapi.DiscardReplacementOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "discard", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.DiscardReplacementOrder200JSONResponse(dto), nil
}

func (s *Server) ReplaceOrder(
	ctx context.Context,
	r openapi.ReplaceOrderRequestObject,
) (openapi.ReplaceOrderResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OrderCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Command(ctx, p, r.OrderId, input, "replace", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.ReplaceOrder201JSONResponse(dto), nil
}

func (s *Server) ListOrderPayments(
	ctx context.Context,
	r openapi.ListOrderPaymentsRequestObject,
) (openapi.ListOrderPaymentsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ListPayments(
		ctx,
		p,
		defaultString(stringEnum(r.Params.Method)),
		r.Params.From,
		r.Params.To,
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.OrderPaymentPage](result)
	if err != nil {
		return nil, err
	}
	return openapi.ListOrderPayments200JSONResponse(dto), nil
}

func (s *Server) GetOrderPayment(
	ctx context.Context,
	r openapi.GetOrderPaymentRequestObject,
) (openapi.GetOrderPaymentResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.GetPayment(ctx, p, r.PaymentId)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.OrderPayment](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetOrderPayment200JSONResponse(dto), nil
}

func (s *Server) RecordOrderPayment(
	ctx context.Context,
	r openapi.RecordOrderPaymentRequestObject,
) (openapi.RecordOrderPaymentResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.RecordOrderPayment](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RecordPayment(ctx, p, r.OrderId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.RecordOrderPayment201JSONResponse(dto), nil
}

func (s *Server) ReverseOrderPayment(
	ctx context.Context,
	r openapi.ReverseOrderPaymentRequestObject,
) (openapi.ReverseOrderPaymentResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.ReversePaymentCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ReversePayment(ctx, p, r.PaymentId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.Order](result)
	if err != nil {
		return nil, err
	}
	return openapi.ReverseOrderPayment201JSONResponse(dto), nil
}

func (s *Server) GetPaymentReconciliation(
	ctx context.Context,
	r openapi.GetPaymentReconciliationRequestObject,
) (openapi.GetPaymentReconciliationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.Reconciliation(
		ctx,
		p,
		defaultString(stringEnum(r.Params.Method)),
		r.Params.From,
		r.Params.To,
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.PaymentReconciliation](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetPaymentReconciliation200JSONResponse(dto), nil
}

func (s *Server) CreateExternalInvoiceRequest(
	ctx context.Context,
	r openapi.CreateExternalInvoiceRequestRequestObject,
) (openapi.CreateExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.CreateInvoiceRequest](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.CreateRequest(ctx, p, r.OrderId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.CreateExternalInvoiceRequest201JSONResponse(dto), nil
}

func (s *Server) ListExternalInvoiceRequests(
	ctx context.Context,
	r openapi.ListExternalInvoiceRequestsRequestObject,
) (openapi.ListExternalInvoiceRequestsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ListRequests(
		ctx,
		p,
		defaultString(r.Params.Search),
		defaultString(r.Params.Status),
		r.Params.OrderId,
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequestPage](result)
	if err != nil {
		return nil, err
	}
	return openapi.ListExternalInvoiceRequests200JSONResponse(dto), nil
}

func (s *Server) GetExternalInvoiceRequest(
	ctx context.Context,
	r openapi.GetExternalInvoiceRequestRequestObject,
) (openapi.GetExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.GetRequest(ctx, p, r.RequestId)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetExternalInvoiceRequest200JSONResponse(dto), nil
}

func (s *Server) UpdateExternalInvoiceRequest(
	ctx context.Context,
	r openapi.UpdateExternalInvoiceRequestRequestObject,
) (openapi.UpdateExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.UpdateInvoiceRequest](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.UpdateRequest(ctx, p, r.RequestId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateExternalInvoiceRequest200JSONResponse(dto), nil
}

func (s *Server) SubmitExternalInvoiceRequest(
	ctx context.Context,
	r openapi.SubmitExternalInvoiceRequestRequestObject,
) (openapi.SubmitExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "submit", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.SubmitExternalInvoiceRequest201JSONResponse(dto), nil
}

func (s *Server) RequestExternalInvoiceCancellation(
	ctx context.Context,
	r openapi.RequestExternalInvoiceCancellationRequestObject,
) (openapi.RequestExternalInvoiceCancellationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "request-cancellation", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.RequestExternalInvoiceCancellation201JSONResponse(dto), nil
}

func (s *Server) ConfirmExternalInvoiceCancellation(
	ctx context.Context,
	r openapi.ConfirmExternalInvoiceCancellationRequestObject,
) (openapi.ConfirmExternalInvoiceCancellationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "confirm-cancellation", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.ConfirmExternalInvoiceCancellation201JSONResponse(dto), nil
}

func (s *Server) CancelExternalInvoiceRequest(
	ctx context.Context,
	r openapi.CancelExternalInvoiceRequestRequestObject,
) (openapi.CancelExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "cancel", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.CancelExternalInvoiceRequest201JSONResponse(dto), nil
}

func (s *Server) CorrectExternalInvoiceReference(
	ctx context.Context,
	r openapi.CorrectExternalInvoiceReferenceRequestObject,
) (openapi.CorrectExternalInvoiceReferenceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "reference-corrections", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.CorrectExternalInvoiceReference201JSONResponse(dto), nil
}

func (s *Server) GetOrganizationInvoicingRequirements(
	ctx context.Context,
	r openapi.GetOrganizationInvoicingRequirementsRequestObject,
) (openapi.GetOrganizationInvoicingRequirementsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.GetRequirements(ctx, p, r.OrganizationId)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.InvoicingRequirements](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetOrganizationInvoicingRequirements200JSONResponse(dto), nil
}

func (s *Server) UpdateOrganizationInvoicingRequirements(
	ctx context.Context,
	r openapi.UpdateOrganizationInvoicingRequirementsRequestObject,
) (openapi.UpdateOrganizationInvoicingRequirementsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.UpdateInvoicingRequirements](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.UpdateRequirements(ctx, p, r.OrganizationId, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.InvoicingRequirements](result)
	if err != nil {
		return nil, err
	}
	return openapi.UpdateOrganizationInvoicingRequirements200JSONResponse(dto), nil
}

func (s *Server) GetJobOrderAssociation(
	ctx context.Context,
	r openapi.GetJobOrderAssociationRequestObject,
) (openapi.GetJobOrderAssociationResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.JobAssociation(ctx, p, r.MachineJobId)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.JobOrderAssociation](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetJobOrderAssociation200JSONResponse(dto), nil
}

func (s *Server) ReturnExternalInvoiceRequest(
	ctx context.Context,
	r openapi.ReturnExternalInvoiceRequestRequestObject,
) (openapi.ReturnExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "return", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.ReturnExternalInvoiceRequest201JSONResponse(dto), nil
}

func (s *Server) ForwardExternalInvoiceRequest(
	ctx context.Context,
	r openapi.ForwardExternalInvoiceRequestRequestObject,
) (openapi.ForwardExternalInvoiceRequestResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.InvoiceRequestCommand](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.RequestCommand(ctx, p, r.RequestId, input, "forward", requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.ExternalInvoiceRequest](result)
	if err != nil {
		return nil, err
	}
	return openapi.ForwardExternalInvoiceRequest201JSONResponse(dto), nil
}

func (s *Server) GetCashRegister(
	ctx context.Context,
	r openapi.GetCashRegisterRequestObject,
) (openapi.GetCashRegisterResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.CashRegister(ctx, p, r.Params.To)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.CashRegister](result)
	if err != nil {
		return nil, err
	}
	return openapi.GetCashRegister200JSONResponse(dto), nil
}

func (s *Server) ListCashMovements(
	ctx context.Context,
	r openapi.ListCashMovementsRequestObject,
) (openapi.ListCashMovementsResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.ListCashMovements(
		ctx,
		p,
		defaultString(stringEnum(r.Params.Kind)),
		r.Params.From,
		r.Params.To,
		defaultInt(r.Params.Page, 1),
		defaultInt(r.Params.PageSize, 25),
	)
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.CashMovementPage](result)
	if err != nil {
		return nil, err
	}
	return openapi.ListCashMovements200JSONResponse(dto), nil
}

func (s *Server) CreateCashMovement(
	ctx context.Context,
	r openapi.CreateCashMovementRequestObject,
) (openapi.CreateCashMovementResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.CashMovementInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.CreateCashMovement(ctx, p, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.CashMovement](result)
	if err != nil {
		return nil, err
	}
	return openapi.CreateCashMovement201JSONResponse(dto), nil
}

func (s *Server) PayOwnBalance(
	ctx context.Context,
	r openapi.PayOwnBalanceRequestObject,
) (openapi.PayOwnBalanceResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	if r.Body == nil {
		return nil, invalidRequest("request body is required")
	}
	input, err := mapFinancialJSON[orders.OwnPaymentInput](r.Body)
	if err != nil {
		return nil, err
	}
	result, err := s.orders.PayOwn(ctx, p, input, requestIDPointer(ctx))
	if err != nil {
		return nil, err
	}
	dto, err := mapFinancialJSON[openapi.OwnPaymentResult](result)
	if err != nil {
		return nil, err
	}
	return openapi.PayOwnBalance201JSONResponse(dto), nil
}

func (s *Server) GetOrderReceiptPdf(
	ctx context.Context,
	r openapi.GetOrderReceiptPdfRequestObject,
) (openapi.GetOrderReceiptPdfResponseObject, error) {
	p, err := requirePrincipal(ctx)
	if err != nil {
		return nil, err
	}
	file, err := s.orders.ReceiptPDF(ctx, p, r.OrderId, r.Params.PaymentId)
	if err != nil {
		return nil, err
	}
	return openapi.GetOrderReceiptPdf200ApplicationpdfResponse{
		Body:          bytes.NewReader(file.Data),
		ContentLength: int64(len(file.Data)),
		Headers: openapi.GetOrderReceiptPdf200ResponseHeaders{
			CacheControl:        "no-store",
			ContentDisposition:  attachmentDisposition(file.Filename),
			XContentTypeOptions: "nosniff",
		},
	}, nil
}
