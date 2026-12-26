package workinggroups

import (
	"context"
	"net/mail"
	"strings"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	workinggroupsdb "github.com/Basmatireis/Makerspace-Core/backend/internal/workinggroups/db"
)

// loadRequestDefaults reads what every form for HTU has in common from the rules.
func loadRequestDefaults(ctx context.Context, q *workinggroupsdb.Queries) (RequestDefaults, error) {
	row, err := q.GetWorkingGroupRequestDefaults(ctx)
	if err != nil {
		return RequestDefaults{}, err
	}
	return RequestDefaults{
		UnitKind: row.RequestUnitKind, UnitName: row.RequestUnitName, AddGroupName: row.RequestAddGroupName,
		ResponsiblePerson: personRef(row.RequestResponsiblePersonID, row.ResponsibleDisplayName), Place: row.RequestPlace,
	}, nil
}

func validateDefaultsInput(ctx context.Context, q *workinggroupsdb.Queries, in RequestDefaultsInput) (RequestDefaultsInput, error) {
	switch in.UnitKind {
	case UnitStv, UnitUV, UnitReferat:
	default:
		return in, apperror.InvalidField("request.unitKind")
	}
	name, err := validateText(in.UnitName, "request.unitName", 120, false)
	if err != nil {
		return in, err
	}
	place, err := validateText(in.Place, "request.place", 80, false)
	if err != nil {
		return in, err
	}
	in.UnitName, in.Place, in.AwarenessEmail = name, place, strings.TrimSpace(in.AwarenessEmail)
	if in.AwarenessEmail != "" {
		address, err := mail.ParseAddress(in.AwarenessEmail)
		if err != nil || address.Address != in.AwarenessEmail || len(in.AwarenessEmail) > 200 {
			return in, apperror.InvalidField("request.awarenessEmail")
		}
	}
	if in.ResponsiblePersonID != nil {
		holds, err := q.PersonHoldsPermission(ctx, workinggroupsdb.PersonHoldsPermissionParams{
			PersonID: *in.ResponsiblePersonID, Permission: string(authorization.WorkingGroupFinancesManage),
		})
		if err != nil {
			return in, err
		}
		if !holds {
			return in, apperror.InvalidField("request.responsiblePersonId")
		}
	}
	return in, nil
}
