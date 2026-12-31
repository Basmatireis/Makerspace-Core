// Package identity tells people apart where somebody picks one: equal names are common enough that a name alone is not
// a safe choice.
package identity

import (
	"context"
	"strings"
	"time"

	"github.com/google/uuid"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	peopledb "github.com/Basmatireis/Makerspace-Core/backend/internal/people/db"
)

// Details is what the caller may see of a person beside the name.
type Details struct {
	// CheckedInAt is set by Search only: who is here belongs to picking somebody, not to a record.
	CheckedInAt *time.Time
	// SharesName is set when somebody else has exactly the same first and last name.
	SharesName bool
	Email      *string
	// ShowProfileImage is set when there is a picture and the caller may read the person.
	ShowProfileImage bool
}

// Describe returns the details of the people of a record. The e-mail address is given to readers of the person, and to
// everybody when the name is shared; the picture only to readers of the person.
func Describe(
	ctx context.Context,
	db peopledb.DBTX,
	p authorization.Principal,
	ids []uuid.UUID,
) (map[uuid.UUID]Details, error) {
	return describe(ctx, db, p, "", false, ids)
}

// Search returns the details of the people a search found: those of Describe, the address of whoever was found by it,
// and with attendance.read who is here.
func Search(
	ctx context.Context,
	db peopledb.DBTX,
	p authorization.Principal,
	search string,
	ids []uuid.UUID,
) (map[uuid.UUID]Details, error) {
	return describe(ctx, db, p, search, p.Has(authorization.AttendanceRead), ids)
}

func describe(
	ctx context.Context,
	db peopledb.DBTX,
	p authorization.Principal,
	search string,
	withPresence bool,
	ids []uuid.UUID,
) (map[uuid.UUID]Details, error) {
	details := make(map[uuid.UUID]Details, len(ids))
	if len(ids) == 0 {
		return details, nil
	}
	texts := make([]string, 0, len(ids))
	for _, id := range ids {
		texts = append(texts, id.String())
	}
	rows, err := peopledb.New(db).DescribePeople(ctx, texts)
	if err != nil {
		return nil, err
	}
	search = strings.ToLower(strings.TrimSpace(search))
	for _, row := range rows {
		item := Details{SharesName: row.SharesName}
		if withPresence && row.CheckedInAt.Valid {
			item.CheckedInAt = &row.CheckedInAt.Time
		}
		foundByEmail := search != "" && row.Email != nil && !strings.Contains(strings.ToLower(row.DisplayName), search)
		readable := p.CanReadPerson(row.ID)
		if readable || row.SharesName || foundByEmail {
			item.Email = row.Email
		}
		item.ShowProfileImage = readable && row.HasProfileImage
		details[row.ID] = item
	}
	return details, nil
}
