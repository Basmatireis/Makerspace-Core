package authorization

import (
	"net/http"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
)

// keptWithoutRoomAccess lists what somebody recorded without room access keeps of the permissions their roles grant:
// everything that only reads, the signup for open days and events, and what belongs to their own account. Every other
// permission, also one added later, is lost until they are recorded to have access again.
var keptWithoutRoomAccess = permissionSet(
	WebSignIn,
	OpenDaysSignup, EventsSignup,

	PeopleUpdateSelf, PeopleProfileImageUpdateSelf, PeopleProfileImageRemoveSelf,
	AccountsPasswordEnrollSelf, AccountsPasswordRemoveSelf, AccountsEmailCodeManageSelf,
	OIDCLinkSelf, OIDCUnlinkSelf,

	OrdersRead, PaymentsRead, ExternalInvoiceRequestsRead, CashMovementsRead,
	PeopleReadSelf, PeopleReadAll, PeopleReadMatriculation, AccountsRead, RolesRead, AuditRead,
	OpenDaysRead, OpenDaysReadAssignments, EventsRead, EventsReadAssignments,
	ManagedDevicesRead, AttendanceRead, AttendanceStatisticsRead, VisitFilesRead, SurveysRead,
	LaborordnungRead, LaborordnungConfirmationsRead, SupervisorDashboardRead,
	MachinesRead, TrainingRecordsReadSelf, TrainingRecordsReadAll, WorkingGroupsRead, MachineJobsRead,
	InventoryRead, PrinterConnectorsRead, PrintArtifactsRead, OrganizationsRead, PricingRead, StatisticsRead,
	SignageRead, WebsiteRead, ConfigurationExport, NotificationRulesRead, NotificationSettingsReadAll, PrivacyRead,
)

func permissionSet(permissions ...Permission) map[Permission]struct{} {
	result := make(map[Permission]struct{}, len(permissions))
	for _, permission := range permissions {
		result[permission] = struct{}{}
	}
	return result
}

// KeptWithoutRoomAccess reports whether a permission stays effective for somebody recorded without room access.
func KeptWithoutRoomAccess(permission Permission) bool {
	_, kept := keptWithoutRoomAccess[permission]
	return kept
}

// RoomAccessRequired refuses a change by somebody recorded without room access.
func RoomAccessRequired() error {
	return apperror.New(
		http.StatusForbidden,
		"room_access_required",
		"You have no room access at the moment, so you can read and sign up for open days and events, but not change anything else",
	)
}
