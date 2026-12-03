package attendance

import (
	"context"
	"time"

	attendancedb "github.com/Basmatireis/Makerspace-Core/backend/internal/attendance/db"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/authorization"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
)

// EnrollmentCheckIn describes a visitor who just completed kiosk enrollment.
type EnrollmentCheckIn struct {
	PersonID, AccountID uuid.UUID
	DeviceID            uuid.UUID
	// VersionID is the Lab Rules version the visitor confirmed while enrolling, if their role asks for one.
	VersionID *uuid.UUID
	RequestID *uuid.UUID
}

// CheckInAtEnrollment counts a completed enrollment as arriving. It runs inside the enrollment transaction, so the
// account, the Lab Rules confirmation and the visit commit together; the check-in itself is not audited.
func (s *Service) CheckInAtEnrollment(ctx context.Context, tx pgx.Tx, input EnrollmentCheckIn) error {
	accountID := input.AccountID
	row, err := attendancedb.New(tx).CreateVisit(ctx, attendancedb.CreateVisitParams{
		ID: ids.New(), PersonID: input.PersonID, CheckInDeviceID: &input.DeviceID,
		CheckInMethod: "enrollment", CheckInAssurance: string(authorization.AssuranceLow),
		AdmissionDecision: string(AdmissionAdmitted), LaborordnungVersionID: input.VersionID, CheckedInByAccountID: &accountID,
	})
	if err != nil {
		return databaseError(err)
	}
	return s.afterCheckIn(ctx, tx, row.ID)
}

// Registration is an enrollment context that a confirmed registration code opened at the kiosk. The raw tokens go to
// the kiosk as cookies and are stored only as digests.
type Registration struct {
	ContextToken string
	CSRFToken    string
	ExpiresAt    time.Time
}

// Registrations is the visitor enrollment module as seen from kiosk attendance. It is wired after construction
// because the visitor module itself depends on this package.
type Registrations interface {
	// PrepareRegistration mails a registration code to an address that is no account's login email, when the kiosk
	// takes visitor registrations. Anything else sends nothing and is not an error.
	PrepareRegistration(ctx context.Context, deviceID uuid.UUID, display, normalized string, requestID *uuid.UUID) error
	// StartRegistration confirms a registration code prepared at this kiosk and opens its enrollment context. Every
	// reason it cannot answers invalid credentials.
	StartRegistration(ctx context.Context, deviceID uuid.UUID, email, code string, requestID *uuid.UUID) (Registration, error)
}

// EmailPreflight checks, independently of any account, that a code mailed to an address can be delivered.
type EmailPreflight interface {
	// CheckReady refuses while mail delivery is off, not configured or its server unreachable.
	CheckReady(ctx context.Context) error
	// CheckDomain refuses a domain that receives no mail.
	CheckDomain(ctx context.Context, domain string) error
}
