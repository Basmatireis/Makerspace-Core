package httpapi

import "testing"

func TestDeviceNameUsesOnlyKnownWords(t *testing.T) {
	const chrome = "AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36"
	for agent, want := range map[string]string{
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) " + chrome:                              "Chrome, Windows",
		"Mozilla/5.0 (Windows NT 10.0; Win64; x64) " + chrome + " Edg/140.0":               "Edge, Windows",
		"Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0":           "Firefox, Linux",
		"Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Version/19.0 Safari/604.1": "Safari, iPhone",
		"Mozilla/5.0 (Linux; Android 16; Pixel 9) " + chrome:                               "Chrome, Android",
	} {
		if got := deviceName(agent); got == nil || *got != want {
			t.Errorf("deviceName(%q) = %v, want %s", agent, got, want)
		}
	}
	if got := deviceName("<b>visit evil.example</b>"); got != nil {
		t.Errorf("an unknown agent is named %q", *got)
	}
}
