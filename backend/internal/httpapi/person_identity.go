package httpapi

import (
	"github.com/google/uuid"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/people/identity"
)

// personIdentity holds the optional fields that tell a person apart, as the API writes them beside a name.
type personIdentity struct {
	sharesName      *bool
	profileImageURL *string
}

func personIdentityDTO(personID uuid.UUID, item identity.Details) personIdentity {
	var dto personIdentity
	if item.SharesName {
		dto.sharesName = &item.SharesName
	}
	if item.ShowProfileImage {
		url := profileImageURL(personID)
		dto.profileImageURL = &url
	}
	return dto
}

func profileImageURL(personID uuid.UUID) string {
	return apiBasePath + "/people/" + personID.String() + "/profile-image"
}
