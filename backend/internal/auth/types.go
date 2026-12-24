package auth

// ChallengeKind is the purpose of a one-time authentication challenge.
type ChallengeKind string

const (
	ChallengePasswordReset     ChallengeKind = "password_reset"
	ChallengeInvitation        ChallengeKind = "invitation"
	ChallengeEmailVerification ChallengeKind = "email_verification"
	ChallengeEmailLogin        ChallengeKind = "email_login"
	ChallengeEmailCheckIn      ChallengeKind = "email_check_in"
	ChallengeWebsiteLink       ChallengeKind = "website_link"
)

// LoginMethod is how the login email identity proved itself when a session or pending login was created.
type LoginMethod string

const (
	MethodPassword  LoginMethod = "password"
	MethodEmailCode LoginMethod = "email_code"
)

// SessionRestriction confines a session to one purpose; the empty value is a normal session.
type SessionRestriction string

const (
	// RestrictionNotificationSettings lets an account without web.sign_in (a visitor) read and change only its own
	// notification settings. The HTTP layer derives the operations it may call from the contract.
	RestrictionNotificationSettings SessionRestriction = "notification_settings"
	// RestrictionWebsite marks a visitor's session on the public website, which only the website's server can use and
	// which never works in the app.
	RestrictionWebsite SessionRestriction = "website"
)

// Valid reports whether the restriction is empty or a known one.
func (r SessionRestriction) Valid() bool {
	return r == "" || r == RestrictionNotificationSettings || r == RestrictionWebsite
}

func (r SessionRestriction) column() *string {
	if r == "" {
		return nil
	}
	value := string(r)
	return &value
}

// restrictionMetadata marks a restricted sign-in in its audit event; a normal one carries none.
func restrictionMetadata(restriction SessionRestriction) map[string]any {
	if restriction == "" {
		return nil
	}
	return map[string]any{"restriction": string(restriction)}
}

func restrictionFromColumn(value *string) SessionRestriction {
	if value == nil {
		return ""
	}
	return SessionRestriction(*value)
}

// DeliveryStatus is the outcome of delivering a challenge code to its recipient.
type DeliveryStatus string

const (
	DeliverySent   DeliveryStatus = "sent"
	DeliveryManual DeliveryStatus = "manual"
	DeliveryFailed DeliveryStatus = "failed"
)
