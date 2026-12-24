package events

import "testing"

func TestSignupLimiterAppliesBothLimitsWithoutGrowingDeniedBuckets(t *testing.T) {
	t.Parallel()
	limiter := newSignupLimiter([]byte("test-key"))
	contact := "helper@example.test"
	for attempt := 0; attempt < 5; attempt++ {
		if !limiter.allow(Caller{IP: "192.0.2.1"}, "public-event", &contact) {
			t.Fatalf("attempt %d was unexpectedly denied", attempt+1)
		}
	}
	if limiter.allow(Caller{IP: "192.0.2.1"}, "public-event", &contact) {
		t.Fatal("sixth contact attempt was accepted")
	}
	for _, attempts := range limiter.attempts {
		if len(attempts) > 20 {
			t.Fatalf("denied attempts grew a bucket to %d entries", len(attempts))
		}
	}
}

func TestSignupLimiterCountsTheWebsiteApartFromItsAddress(t *testing.T) {
	t.Parallel()
	limiter := newSignupLimiter([]byte("test-key"))
	website := Caller{IP: "192.0.2.1", WebsiteAddress: "https://website.example.test"}
	for attempt := range maxWebsiteSignups {
		if !limiter.allow(website, "public-event") {
			t.Fatalf("website attempt %d was denied", attempt+1)
		}
	}
	if limiter.allow(website, "public-event") {
		t.Fatal("the website has no limit")
	}
	if !limiter.allow(Caller{IP: "192.0.2.1"}, "public-event") {
		t.Fatal("the website used up the limit of its address")
	}
	// One e-mail address keeps its own limit, also through the website.
	limiter, contact := newSignupLimiter([]byte("test-key")), "helper@example.test"
	for range 5 {
		limiter.allow(website, "public-event", &contact)
	}
	if limiter.allow(website, "public-event", &contact) {
		t.Fatal("sixth contact attempt through the website was accepted")
	}
}
