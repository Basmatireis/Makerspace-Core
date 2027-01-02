package signage

import (
	"encoding/json"
	"regexp"
	"strings"

	"github.com/google/uuid"
)

const (
	maxPosterNameRunes       = 40
	maxPosterTextRunes       = 80
	maxPosterTitleLines      = 3
	maxPosterScenes          = 12
	minPosterSeconds         = 5
	maxPosterSeconds         = 300
	maxPosterPhotos          = 20
	minPosterLanguageSeconds = 10
	maxPosterLanguageSeconds = 600
)

// posterClockPattern matches the wall-clock times (HH:MM) between which a scheduled poster is dark.
var posterClockPattern = regexp.MustCompile(`^([01][0-9]|2[0-3]):[0-5][0-9]$`)

// posterW is the poster: a whole portrait advertising screen with its own scenes, colours and texts.
type posterW struct {
	Type        WidgetType    `json:"type"`
	Name        string        `json:"name"`
	LogoMediaID *uuid.UUID    `json:"logoMediaId"`
	Colors      *posterColors `json:"colors"`
	// Languages both alternates German and English; each stays for at least LanguageSeconds and changes with a scene.
	Languages       PosterLanguages  `json:"languages"`
	LanguageSeconds int              `json:"languageSeconds"`
	Appearance      PosterAppearance `json:"appearance"`
	// DarkFrom and DarkUntil bound the dark hours of a scheduled poster in the display's local time; they may wrap midnight.
	DarkFrom  string        `json:"darkFrom"`
	DarkUntil string        `json:"darkUntil"`
	Scenes    []posterScene `json:"scenes"`
	Texts     *posterTexts  `json:"texts"`
	// PhotoFolderID shows the images of a folder instead of single photos. As in a slideshow, Photos is empty in a
	// scene then and holds the images of the folder with their captions in a publication.
	PhotoFolderID *uuid.UUID      `json:"photoFolderId,omitempty"`
	Photos        []posterPhoto   `json:"photos"`
	Drawings      []PosterDrawing `json:"drawings"`
	// MachineIDs restricts the livestream and the timelapses; empty means every machine.
	MachineIDs          []uuid.UUID `json:"machineIds"`
	TimelapseCount      int         `json:"timelapseCount"`
	TimelapseMaxAgeDays int         `json:"timelapseMaxAgeDays"`
	// QRURL is an https:// address; empty shows no QR code.
	QRURL string `json:"qrUrl"`
}

type posterColors struct {
	Primary   string `json:"primary"`
	Secondary string `json:"secondary"`
	Accent    string `json:"accent"`
}

type posterScene struct {
	Kind    PosterSceneKind `json:"kind"`
	Seconds int             `json:"seconds"`
}

// posterText is a text in both languages of the poster.
type posterText struct {
	De string `json:"de"`
	En string `json:"en"`
}

type posterTexts struct {
	ClosedHeadline posterText `json:"closedHeadline"`
	OpenHeadline   posterText `json:"openHeadline"`
	Subline        posterText `json:"subline"`
	PhotosIntro    posterText `json:"photosIntro"`
	TimelapseTitle posterText `json:"timelapseTitle"`
	CalendarTitle  posterText `json:"calendarTitle"`
}

type posterPhoto struct {
	MediaID uuid.UUID  `json:"mediaId"`
	Caption posterText `json:"caption"`
}

func (w *posterW) folder() *uuid.UUID { return w.PhotoFolderID }
func (w *posterW) lists() bool        { return len(w.Photos) > 0 }
func (w *posterW) setImages(images []folderImage) {
	w.Photos = make([]posterPhoto, 0, len(images))
	for _, image := range images {
		w.Photos = append(w.Photos, posterPhoto{MediaID: image.id, Caption: image.caption})
	}
}

func (t posterText) valid(maxLines int) bool {
	for _, value := range []string{t.De, t.En} {
		if !plainText(value, maxPosterTextRunes, maxLines > 1) || strings.Count(value, "\n") >= maxLines {
			return false
		}
	}
	return true
}

// validate checks the poster, puts its lists into canonical form and adds what it refers to.
func (w *posterW) validate(block string, refs *WidgetRefs) error {
	if strings.TrimSpace(w.Name) == "" || !plainText(w.Name, maxPosterNameRunes, false) {
		return blockError(block, "a poster needs a name of at most %d characters", maxPosterNameRunes)
	}
	if w.Colors == nil || w.Texts == nil {
		return blockError(block, "a poster needs colors and texts")
	}
	if err := w.Colors.validate(block); err != nil {
		return err
	}
	if !inSet(w.Languages, PosterLanguagesDe, PosterLanguagesEn, PosterLanguagesBoth) {
		return blockError(block, "poster languages is invalid")
	}
	if w.LanguageSeconds < minPosterLanguageSeconds || w.LanguageSeconds > maxPosterLanguageSeconds {
		return blockError(
			block, "languageSeconds must be between %d and %d", minPosterLanguageSeconds, maxPosterLanguageSeconds,
		)
	}
	if err := validateAppearance(block, w.Appearance, w.DarkFrom, w.DarkUntil); err != nil {
		return err
	}
	if err := w.validateScenes(block); err != nil {
		return err
	}
	if !w.Texts.ClosedHeadline.valid(maxPosterTitleLines) || !w.Texts.OpenHeadline.valid(maxPosterTitleLines) ||
		!w.Texts.TimelapseTitle.valid(maxPosterTitleLines) {
		return blockError(block, "poster headlines have at most %d lines and %d characters", maxPosterTitleLines, maxPosterTextRunes)
	}
	for _, text := range []posterText{w.Texts.Subline, w.Texts.PhotosIntro, w.Texts.CalendarTitle} {
		if !text.valid(1) {
			return blockError(block, "poster texts are limited to %d characters of single-line text", maxPosterTextRunes)
		}
	}
	if w.PhotoFolderID != nil {
		refs.Folders = append(refs.Folders, *w.PhotoFolderID)
	} else if len(w.Photos) > maxPosterPhotos {
		return blockError(block, "a poster holds at most %d photos", maxPosterPhotos)
	}
	for _, photo := range w.Photos {
		if !photo.Caption.valid(1) {
			return blockError(block, "photo captions are limited to %d characters of single-line text", maxPosterTextRunes)
		}
		refs.ImageAssets = append(refs.ImageAssets, photo.MediaID)
	}
	if w.LogoMediaID != nil {
		refs.ImageAssets = append(refs.ImageAssets, *w.LogoMediaID)
	}
	if len(w.MachineIDs) > maxStatusMachines || len(distinct(w.MachineIDs)) != len(w.MachineIDs) {
		return blockError(block, "a poster lists at most %d distinct machines", maxStatusMachines)
	}
	refs.Machines = append(refs.Machines, w.MachineIDs...)
	if w.TimelapseCount < 1 || w.TimelapseCount > maxTimelapseCount ||
		w.TimelapseMaxAgeDays < 0 || w.TimelapseMaxAgeDays > maxTimelapseAgeDays {
		return blockError(
			block,
			"timelapseCount must be between 1 and %d and timelapseMaxAgeDays between 0 and %d",
			maxTimelapseCount,
			maxTimelapseAgeDays,
		)
	}
	if w.QRURL != "" {
		if err := validateHTTPSURL(w.QRURL); err != nil {
			return blockError(block, "%s", err)
		}
	}
	w.fillLists()
	return nil
}

func (c *posterColors) validate(block string) error {
	for _, color := range []string{c.Primary, c.Secondary, c.Accent} {
		if !colorPattern.MatchString(color) {
			return blockError(block, "colours must be lowercase #rrggbb")
		}
	}
	return nil
}

// validateAppearance checks when a poster or workshop screen is dark.
func validateAppearance(block string, appearance PosterAppearance, darkFrom, darkUntil string) error {
	if !inSet(appearance, PosterAppearanceLight, PosterAppearanceDark, PosterAppearanceSchedule) {
		return blockError(block, "appearance is invalid")
	}
	if !posterClockPattern.MatchString(darkFrom) || !posterClockPattern.MatchString(darkUntil) {
		return blockError(block, "darkFrom and darkUntil must be times like 17:00")
	}
	if appearance == PosterAppearanceSchedule && darkFrom == darkUntil {
		return blockError(block, "darkFrom and darkUntil must differ")
	}
	return nil
}

func (w *posterW) validateScenes(block string) error {
	if len(w.Scenes) == 0 || len(w.Scenes) > maxPosterScenes {
		return blockError(block, "a poster has 1 to %d scenes", maxPosterScenes)
	}
	for _, scene := range w.Scenes {
		if !inSet(scene.Kind, PosterSceneMachines, PosterSceneLive, PosterScenePhotos, PosterSceneCalendar, PosterSceneTimelapse) {
			return blockError(block, "unknown poster scene")
		}
		if scene.Seconds < minPosterSeconds || scene.Seconds > maxPosterSeconds {
			return blockError(block, "poster scene seconds must be between %d and %d", minPosterSeconds, maxPosterSeconds)
		}
	}
	seen := map[PosterDrawing]struct{}{}
	for _, drawing := range w.Drawings {
		if !inSet(drawing, PosterDrawingPrinter, PosterDrawingEmbroidery, PosterDrawingLaser, PosterDrawingScanner,
			PosterDrawingMill, PosterDrawingRepairStand) {
			return blockError(block, "unknown poster drawing")
		}
		if _, duplicate := seen[drawing]; duplicate {
			return blockError(block, "poster drawings must be distinct")
		}
		seen[drawing] = struct{}{}
	}
	return nil
}

// fillLists makes absent lists empty, so clients always get arrays.
func (w *posterW) fillLists() {
	if w.Photos == nil {
		w.Photos = []posterPhoto{}
	}
	if w.Drawings == nil {
		w.Drawings = []PosterDrawing{}
	}
	if w.MachineIDs == nil {
		w.MachineIDs = []uuid.UUID{}
	}
}

func (w *posterW) shows(kind PosterSceneKind) bool {
	for _, scene := range w.Scenes {
		if scene.Kind == kind {
			return true
		}
	}
	return false
}

// manifestPosters decodes the posters of a publication; the live data scans them for the cameras, clips and
// calendar their scenes need.
func manifestPosters(manifest Manifest) []posterW {
	posters := []posterW{}
	for _, raw := range manifestWidgets(manifest) {
		var head widgetType
		if json.Unmarshal(raw, &head) != nil || head.Type != WidgetPoster {
			continue
		}
		var poster posterW
		if json.Unmarshal(raw, &poster) == nil {
			posters = append(posters, poster)
		}
	}
	return posters
}
