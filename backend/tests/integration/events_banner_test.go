package integration_test

import (
	"errors"
	"io"
	"net/url"
	"testing"
	"time"

	"github.com/Basmatireis/Makerspace-Core/backend/internal/events"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/files"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/apperror"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/platform/config"
	"github.com/Basmatireis/Makerspace-Core/backend/internal/storage"
	"github.com/google/uuid"
)

// The overview and the page of an event have a drawing or image each; the page follows the overview until it gets one.
func TestEventBannersPerPlace(t *testing.T) {
	e := newStaffingEnv(t)
	store, err := storage.NewLocal(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	baseURL, _ := url.Parse("https://makerspace.example.test")
	e.events, err = events.NewService(e.pool, config.Config{
		MakerspaceTimeZone: "Europe/Vienna", PublicBaseURL: baseURL, ChallengeHMACKey: []byte("event-limiter-key"),
	}, files.NewService(e.pool, store))
	if err != nil {
		t.Fatal(err)
	}
	ctx := testContext(t)
	fixture := e.newEventFixture("Workshop", e.now.Add(48*time.Hour).Truncate(time.Minute), 1)
	e.publishFixture(&fixture)
	event := fixture.event
	image := func(name string) uuid.UUID {
		t.Helper()
		data := append([]byte{'\x89', 'P', 'N', 'G', '\r', '\n', '\x1a', '\n'}, name...)
		file, err := e.events.AttachFile(ctx, e.master, event.ID, name, "image/png", events.FileVisibilityInternal, false, nil, data, nil)
		if err != nil {
			t.Fatal(err)
		}
		return file.ID
	}
	set := func(place events.BannerPlace, drawing string, file *uuid.UUID) error {
		t.Helper()
		input := events.BannerInput{EventFileID: file, ExpectedVersion: event.Version}
		if drawing != "" {
			input.Drawing = &drawing
		}
		updated, err := e.events.SetBanner(ctx, e.master, event.ID, place, input, nil)
		if err == nil {
			event = updated
		}
		return err
	}
	mustSet := func(place events.BannerPlace, drawing string, file *uuid.UUID) {
		t.Helper()
		if err := set(place, drawing, file); err != nil {
			t.Fatal(err)
		}
	}
	// What the website shows in a place: the name of the image, the drawing, or nothing chosen.
	shown := func(place events.BannerPlace) string {
		t.Helper()
		var hasBanner bool
		var drawing *string
		if place == events.BannerPlacePage {
			public, err := e.events.GetPublic(ctx, event.PublicID)
			if err != nil {
				t.Fatal(err)
			}
			if len(public.Files) != 0 {
				t.Fatalf("a banner is offered as a download: %+v", public.Files)
			}
			hasBanner, drawing = public.HasBanner, public.Drawing
		} else {
			items, _, err := e.events.ListPublic(ctx, false, 1, 0)
			if err != nil || len(items) != 1 {
				t.Fatalf("list = %+v, err=%v", items, err)
			}
			hasBanner, drawing = items[0].HasBanner, items[0].Drawing
		}
		_, reader, err := e.events.OpenPublicBanner(ctx, event.PublicID, place)
		if hasBanner != (err == nil) {
			t.Fatalf("%s: hasBanner=%v, but opening it: %v", place, hasBanner, err)
		}
		if hasBanner {
			data, readErr := io.ReadAll(reader)
			_ = reader.Close()
			if readErr != nil {
				t.Fatal(readErr)
			}
			return string(data[8:])
		}
		if !errors.Is(err, apperror.NotFound) {
			t.Fatal(err)
		}
		if drawing != nil {
			return *drawing
		}
		return ""
	}
	want := func(overview, page string) {
		t.Helper()
		if gotOverview, gotPage := shown(events.BannerPlaceOverview), shown(events.BannerPlacePage); gotOverview != overview || gotPage != page {
			t.Fatalf("overview %q, page %q; want %q, %q", gotOverview, gotPage, overview, page)
		}
	}

	first, second := image("first"), image("second")
	want("", "")
	mustSet(events.BannerPlaceOverview, "lathe", nil)
	want("lathe", "lathe")
	mustSet(events.BannerPlacePage, "bicycle", nil)
	want("lathe", "bicycle")
	mustSet(events.BannerPlaceOverview, "", &first)
	want("first", "bicycle")
	mustSet(events.BannerPlacePage, "", nil)
	want("first", "first")
	mustSet(events.BannerPlacePage, "", &second)
	want("first", "second")
	mustSet(events.BannerPlacePage, "", &first)
	want("first", "first")
	mustSet(events.BannerPlaceOverview, "", &second)
	want("second", "first")
	mustSet(events.BannerPlaceOverview, "", nil)
	want("", "first")
	mustSet(events.BannerPlacePage, "", nil)
	want("", "")

	// With a text colour the image fills the head of the page; the choice ends with the image.
	textColor := func() string {
		t.Helper()
		public, err := e.events.GetPublic(ctx, event.PublicID)
		if err != nil {
			t.Fatal(err)
		}
		if public.BannerTextColor == nil {
			return ""
		}
		return *public.BannerTextColor
	}
	setColor := func(place events.BannerPlace, file *uuid.UUID, color string) error {
		t.Helper()
		updated, err := e.events.SetBanner(ctx, e.master, event.ID, place,
			events.BannerInput{EventFileID: file, TextColor: &color, ExpectedVersion: event.Version}, nil)
		if err == nil {
			event = updated
		}
		return err
	}
	if err = setColor(events.BannerPlacePage, &first, "#FFFFFF"); err != nil || textColor() != "#ffffff" {
		t.Fatalf("text colour %q, err=%v", textColor(), err)
	}
	mustSet(events.BannerPlaceOverview, "", &first)
	mustSet(events.BannerPlaceOverview, "", nil)
	if textColor() != "#ffffff" {
		t.Fatal("the overview changed the text colour of the page")
	}
	mustSet(events.BannerPlacePage, "", &second)
	if textColor() != "" {
		t.Fatal("another image took over the text colour")
	}
	mustSet(events.BannerPlacePage, "", nil)
	setBox := func(text *string) error {
		t.Helper()
		box := "#70D9D6"
		updated, err := e.events.SetBanner(ctx, e.master, event.ID, events.BannerPlacePage,
			events.BannerInput{EventFileID: &first, TextColor: text, BackgroundColor: &box, ExpectedVersion: event.Version}, nil)
		if err == nil {
			event = updated
		}
		return err
	}
	dark := "#171131"
	if err = setBox(&dark); err != nil {
		t.Fatal(err)
	}
	if public, err := e.events.GetPublic(ctx, event.PublicID); err != nil ||
		public.BannerBackgroundColor == nil || *public.BannerBackgroundColor != "#70d9d6" {
		t.Fatalf("background colour = %+v, err=%v", public.BannerBackgroundColor, err)
	}
	mustSet(events.BannerPlacePage, "", nil)
	for _, refused := range []error{
		setColor(events.BannerPlaceOverview, &first, "#ffffff"),
		setColor(events.BannerPlacePage, nil, "#ffffff"),
		setColor(events.BannerPlacePage, &first, "white"),
		setBox(nil),
	} {
		if refused == nil {
			t.Fatal("a text colour was accepted where it makes no sense")
		}
	}

	// Images that are not used any more are internal again, not downloads.
	files, err := e.events.ListFiles(ctx, e.master, event.ID)
	if err != nil {
		t.Fatal(err)
	}
	for _, file := range files {
		if file.Visibility != events.FileVisibilityInternal || file.IsBanner || file.IsOverviewBanner ||
			file.BannerTextColor != nil || file.BannerBackgroundColor != nil {
			t.Fatalf("released image = %+v", file)
		}
	}

	if err = set(events.BannerPlacePage, "lathe", &first); err == nil {
		t.Fatal("a drawing and an image together were accepted")
	}
	foreign := uuid.New()
	if err = set(events.BannerPlacePage, "", &foreign); err == nil {
		t.Fatal("a file of no event was accepted")
	}
	pdf, err := e.events.AttachFile(ctx, e.master, event.ID, "plan.pdf", "application/pdf",
		events.FileVisibilityInternal, false, nil, []byte("%PDF-1.7\n"), nil)
	if err != nil {
		t.Fatal(err)
	}
	if err = set(events.BannerPlaceOverview, "", &pdf.ID); err == nil {
		t.Fatal("a PDF was accepted as an image")
	}
	reader, _ := principalWithPermissions(t, e.pool, "event-reader", "events.read", "events.staffing.manage")
	if _, err = e.events.SetBanner(ctx, reader, event.ID, events.BannerPlacePage,
		events.BannerInput{ExpectedVersion: event.Version}, nil); !errors.Is(err, apperror.PermissionDenied) {
		t.Fatalf("without events.manage: %v", err)
	}
	if _, err = e.events.SetBanner(ctx, e.master, event.ID, events.BannerPlacePage,
		events.BannerInput{ExpectedVersion: event.Version - 1}, nil); !errors.Is(err, apperror.StaleWrite) {
		t.Fatalf("stale version: %v", err)
	}
}
