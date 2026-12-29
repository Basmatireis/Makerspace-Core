package trainings

// WebsiteIcons and WebsiteDrawings are what staff can choose for a competency on the website: CompetencyIcon and
// EventDrawing of the HTTP contract. They are checked here too because configuration files do not pass the contract.
var WebsiteIcons = []string{
	"printer", "laser", "needle", "milling_cutter", "lathe", "bicycle", "soldering_iron", "uv_printer", "mug",
	"vinyl", "scanner", "drill",
}

var WebsiteDrawings = []string{
	"filament_printer", "filament_printer_large", "filament_printer_single", "filament_printer_open",
	"uv_printer", "sublimation_printer", "laser_cutter", "laser_cutter_open", "vinyl_cutter",
	"embroidery_machine", "embroidery_machine_small", "screen_printing_press", "cnc_mill", "cnc_mill_open",
	"lathe", "drill_press", "cordless_drill", "electronics_bench", "multimeter", "bicycle", "bicycle_stand",
	"object_scanner", "object_scanner_panel",
}

// chosen turns the empty choice, which leaves it to the website, into nil.
func chosen(value *string) *string {
	if value == nil || *value == "" {
		return nil
	}
	return value
}
