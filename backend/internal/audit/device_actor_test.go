package audit

import (
	"context"
	"testing"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/ids"
)

func TestWriteRequiresExactlyTheDeviceForADeviceActor(t *testing.T) {
	deviceID, accountID := ids.New(), ids.New()
	for name, event := range map[string]Event{
		"device actor without device":  {ActorType: ActorDevice},
		"device actor with an account": {ActorType: ActorDevice, ActorDeviceID: &deviceID, ActorAccountID: &accountID},
		"user actor naming a device":   {ActorAccountID: &accountID, ActorDeviceID: &deviceID},
		"system actor naming a device": {ActorType: ActorSystem, ActorDeviceID: &deviceID},
	} {
		queries := &recordingAuditQueries{}
		event.Action, event.ResourceType = "kiosk_staff.unlocked", "managed_device"
		if err := write(context.Background(), queries, event); err == nil || queries.inserted != nil {
			t.Errorf("%s: accepted", name)
		}
	}
	queries := &recordingAuditQueries{}
	if err := write(context.Background(), queries, Event{
		ActorType: ActorDevice, ActorDeviceID: &deviceID, Action: "kiosk_staff.unlocked", ResourceType: "managed_device",
	}); err != nil {
		t.Fatal(err)
	}
	if queries.inserted.ActorType != "device" || queries.inserted.ActorDeviceID == nil ||
		*queries.inserted.ActorDeviceID != deviceID || queries.inserted.ActorAccountID != nil {
		t.Fatalf("device actor stored as %#v", queries.inserted)
	}
}
