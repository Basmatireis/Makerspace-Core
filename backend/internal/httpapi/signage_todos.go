package httpapi

import (
	"context"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/openapi"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/signage"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

// screenTodos hands the to-dos of the whole makerspace to signage.
type screenTodos struct {
	workingGroups *workinggroups.Service
}

func (t screenTodos) ScreenTodos(ctx context.Context, now, doneSince time.Time) ([]signage.LiveTodo, error) {
	items, err := t.workingGroups.ScreenTodos(ctx, now, doneSince)
	if err != nil {
		return nil, err
	}
	todos := make([]signage.LiveTodo, 0, len(items))
	for _, item := range items {
		todos = append(todos, signage.LiveTodo(item))
	}
	return todos, nil
}

// signageTodosDTO is absent while the publication has no workshop screen.
func signageTodosDTO(items []signage.LiveTodo) *[]openapi.SignagePlayerTodo {
	if items == nil {
		return nil
	}
	todos := make([]openapi.SignagePlayerTodo, 0, len(items))
	for _, item := range items {
		todo := openapi.SignagePlayerTodo{Id: item.ID, Title: item.Title, Taken: item.Taken, DoneAt: item.DoneAt}
		if item.DueOn != nil {
			todo.DueOn = &openapi_types.Date{Time: *item.DueOn}
		}
		todos = append(todos, todo)
	}
	return &todos
}
