package httpapi

import (
	"context"
	"net/http"
	"strings"
)

type namedAgent struct{ part, name string }

// Browsers and systems name others in their User-Agent, so the order matters.
var (
	namedBrowsers = []namedAgent{
		{"Edg", "Edge"}, {"OPR/", "Opera"}, {"SamsungBrowser/", "Samsung Internet"}, {"Firefox/", "Firefox"},
		{"FxiOS/", "Firefox"}, {"CriOS/", "Chrome"}, {"Chrome/", "Chrome"}, {"Safari/", "Safari"},
	}
	namedSystems = []namedAgent{
		{"iPhone", "iPhone"}, {"iPad", "iPad"}, {"Android", "Android"}, {"Windows", "Windows"}, {"Macintosh", "Mac"},
		{"CrOS", "ChromeOS"}, {"Linux", "Linux"},
	}
)

// deviceName says which browser and system a User-Agent stands for, such as "Firefox, Windows", in words from here
// only, because it is mailed. Nil when it knows neither.
func deviceName(userAgent string) *string {
	var known []string
	for _, names := range [][]namedAgent{namedBrowsers, namedSystems} {
		for _, agent := range names {
			if strings.Contains(userAgent, agent.part) {
				known = append(known, agent.name)
				break
			}
		}
	}
	if len(known) == 0 {
		return nil
	}
	name := strings.Join(known, ", ")
	return &name
}

func requestDeviceName(ctx context.Context) *string {
	if request, ok := ctx.Value(httpRequestContextKey).(*http.Request); ok {
		return deviceName(request.UserAgent())
	}
	return nil
}
