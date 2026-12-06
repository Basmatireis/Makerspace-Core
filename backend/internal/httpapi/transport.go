package httpapi

import (
	"errors"
	"net/http"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/people"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/getkin/kin-openapi/openapi3"
	"github.com/getkin/kin-openapi/openapi3filter"
	"github.com/oapi-codegen/nullable"
)

func nullableStringPointer[T ~string](value nullable.Nullable[T]) *string {
	if !value.IsSpecified() || value.IsNull() {
		return nil
	}
	result := string(value.GetOrEmpty())
	return &result
}

func nullableString(value *string) nullable.Nullable[string] {
	if value == nil {
		return nullable.NewNullNullable[string]()
	}
	return nullable.NewNullableWithValue(*value)
}

func optionalString[T ~string](value nullable.Nullable[T]) people.OptionalString {
	return people.OptionalString{Set: value.IsSpecified(), Value: nullableStringPointer(value)}
}

func nullablePointer[T any, S any](value *T, convert func(T) S) nullable.Nullable[S] {
	if value == nil {
		return nullable.NewNullNullable[S]()
	}
	return nullable.NewNullableWithValue(convert(*value))
}

// contractField names the request field that broke the API contract, as a dotted path such as "items.0.link" or the
// parameter name, so clients can show the message next to it. It never carries the refused value.
func contractField(err error) string {
	var schemaErr *openapi3.SchemaError
	if errors.As(err, &schemaErr) {
		return strings.Join(schemaErr.JSONPointer(), ".")
	}
	var requestErr *openapi3filter.RequestError
	if errors.As(err, &requestErr) && requestErr.Parameter != nil {
		return requestErr.Parameter.Name
	}
	return ""
}

func invalidRequest(reason string) *apperror.Error {
	err := apperror.New(http.StatusBadRequest, "invalid_request", "Request is invalid")
	err.Details["reason"] = reason
	return err
}
