package audit

import (
	"context"
	"encoding/json"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"

	auditdb "github.com/Basmatireis/Makerspace-Core/backend/internal/audit/db"
	"github.com/google/uuid"
)

type Event struct {
	ActorType      ActorType
	ActorAccountID *uuid.UUID
	// ActorDeviceID names the managed device of an ActorDevice event and is set for no other actor type.
	ActorDeviceID *uuid.UUID
	Action        string
	ResourceType  string
	ResourceID    *uuid.UUID
	RequestID     *uuid.UUID
	ChangedFields []string
	Metadata      map[string]any
	Source        Source
}

func Write(ctx context.Context, db auditdb.DBTX, event Event) error {
	return write(ctx, auditdb.New(db), event)
}

func write(ctx context.Context, queries auditdb.Querier, event Event) error {
	actorType := event.ActorType
	if actorType == "" {
		if event.ActorAccountID != nil {
			actorType = ActorUser
		} else {
			actorType = ActorSystem
		}
	}
	switch actorType {
	case ActorUser:
		if event.ActorAccountID == nil {
			return fmt.Errorf("user audit actor requires an account ID")
		}
	case ActorSystem:
		if event.ActorAccountID != nil {
			return fmt.Errorf("system audit actor cannot have an account ID")
		}
	case ActorUnknown:
		if event.ActorAccountID != nil {
			return fmt.Errorf("unknown audit actor cannot have an account ID")
		}
	case ActorDevice:
		if event.ActorDeviceID == nil || event.ActorAccountID != nil {
			return fmt.Errorf("device audit actor requires a device ID and no account ID")
		}
	default:
		return fmt.Errorf("invalid audit actor type")
	}
	if actorType != ActorDevice && event.ActorDeviceID != nil {
		return fmt.Errorf("only a device audit actor has a device ID")
	}
	if strings.TrimSpace(event.Action) == "" || utf8.RuneCountInString(event.Action) > 128 {
		return fmt.Errorf("invalid audit action")
	}
	if strings.TrimSpace(event.ResourceType) == "" || utf8.RuneCountInString(event.ResourceType) > 64 {
		return fmt.Errorf("invalid audit resource type")
	}
	if event.Source == "" {
		event.Source = SourceHTTP
	}
	if event.Source != SourceHTTP && event.Source != SourceAdminCLI && event.Source != SourceSystem {
		return fmt.Errorf("invalid audit source")
	}
	seenFields := make(map[string]struct{}, len(event.ChangedFields))
	for _, field := range event.ChangedFields {
		if strings.TrimSpace(field) == "" || utf8.RuneCountInString(field) > 100 {
			return fmt.Errorf("invalid changed field name")
		}
		if _, duplicate := seenFields[field]; duplicate {
			return fmt.Errorf("duplicate changed field name")
		}
		seenFields[field] = struct{}{}
	}
	changedFields := event.ChangedFields
	if changedFields == nil {
		changedFields = []string{}
	}
	metadata := event.Metadata
	if metadata == nil {
		metadata = map[string]any{}
	}
	for key, value := range metadata {
		if check, ok := financialMetadata[key]; ok {
			text, isText := value.(string)
			if !isText || !check(text) {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "restriction" {
			// A restricted sign-in names its restriction, a fixed key, never anything the person entered.
			if text, ok := value.(string); !ok || (text != "notification_settings" && text != "website") {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "retroactive" {
			// A correction of something that is already over is flagged, nothing else.
			if text, ok := value.(string); !ok || text != "true" {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "fromMembership" || key == "toMembership" {
			// Membership changes name the system role keys, never role names.
			text, ok := value.(string)
			if !ok || (text != "" && text != "supervisor" && text != "trainee" && text != "visitor") {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "organizationKind" {
			// A kind of organization that moved to another pricing group, one of a fixed set, never an organization.
			if text, ok := value.(string); !ok || (text != "company" && text != "institute" && text != "association" && text != "other") {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "exportKind" {
			// A PDF template change names the export it concerns, one of a fixed set, never template content.
			if text, ok := value.(string); !ok || (text != "wiref" && text != "cashbook" && text != "receipt" && text != "projektantrag") {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key == "templateVersion" {
			text, ok := value.(string)
			if _, err := strconv.ParseUint(text, 10, 31); !ok || err != nil {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if countMetadataKey(key) {
			// Counts (for example how many records a merge moved) are aggregate numbers, never personal data.
			text, ok := value.(string)
			if !ok {
				return fmt.Errorf("invalid audit metadata value for %q", key)
			}
			if _, err := strconv.ParseUint(text, 10, 32); err != nil {
				return fmt.Errorf("invalid audit %s metadata", key)
			}
			continue
		}
		if key != "orderId" && key != "paymentId" && key != "replacementOrderId" && key != "externalInvoiceRequestId" &&
			key != "roleId" &&
			key != "personId" &&
			key != "periodId" &&
			key != "openDayId" &&
			key != "timeslotId" &&
			key != "seriesId" &&
			key != "detachedFromSeriesId" &&
			key != "eventId" &&
			key != "shiftId" &&
			key != "attendanceId" &&
			key != "connectorId" &&
			key != "assignmentId" &&
			key != "runId" &&
			key != "jobId" &&
			key != "artifactId" &&
			key != "commandId" &&
			key != "trainingId" &&
			key != "variantId" &&
			key != "newTypeId" &&
			key != "assetId" {
			return fmt.Errorf("audit metadata key %q is not allowlisted", key)
		}
		text, ok := value.(string)
		if !ok || utf8.RuneCountInString(text) > 500 {
			return fmt.Errorf("invalid audit metadata value for %q", key)
		}
		if _, err := uuid.Parse(text); err != nil {
			return fmt.Errorf("invalid audit %s metadata", key)
		}
	}
	encoded, err := json.Marshal(metadata)
	if err != nil {
		return err
	}
	_, err = queries.InsertAuditEvent(ctx, auditdb.InsertAuditEventParams{
		ID:             ids.New(),
		ActorType:      string(actorType),
		ActorAccountID: event.ActorAccountID,
		ActorDeviceID:  event.ActorDeviceID,
		Action:         event.Action,
		ResourceType:   event.ResourceType,
		ResourceID:     event.ResourceID,
		RequestID:      event.RequestID,
		ChangedFields:  changedFields,
		Metadata:       string(encoded),
		Source:         string(event.Source),
	})
	return err
}

var (
	financialReferencePattern = regexp.MustCompile(`^[A-Z]{1,2}-[0-9]{4}-[0-9]{4,12}$`)
	financialAmountPattern    = regexp.MustCompile(`^-?[0-9]{1,18}\.[0-9]{2}$`)
	financialCodePattern      = regexp.MustCompile(`^[a-z][a-z_]{0,39}$`)
)

func financialTime(text string) bool {
	_, err := time.Parse(time.RFC3339Nano, text)
	return err == nil && len(text) <= 40
}

// financialMetadata keeps what an edited or deleted cash register record said before: its reference, kind, amount,
// time and reason. These are business facts of the register, never personal data; notes are never copied.
var financialMetadata = map[string]func(string) bool{
	"reference":             financialReferencePattern.MatchString,
	"previousKind":          financialCodePattern.MatchString,
	"previousAmount":        financialAmountPattern.MatchString,
	"previousCountedAmount": financialAmountPattern.MatchString,
	"previousOccurredAt":    financialTime,
	"previousCountedAt":     financialTime,
	"previousReason":        financialCodePattern.MatchString,
}

// countMetadataKey reports whether key names an aggregate count ("count" followed by an upper-case name, such as
// countMergedPeople). Its value is a decimal string.
func countMetadataKey(key string) bool {
	if len(key) < 6 || len(key) > 64 || !strings.HasPrefix(key, "count") || key[5] < 'A' || key[5] > 'Z' {
		return false
	}
	for _, character := range key[5:] {
		if (character < 'A' || character > 'Z') && (character < 'a' || character > 'z') {
			return false
		}
	}
	return true
}
