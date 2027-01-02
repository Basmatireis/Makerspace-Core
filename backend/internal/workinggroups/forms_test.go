package workinggroups

import (
	"testing"
	"time"

	"github.com/shopspring/decimal"
)

func TestParseIBAN(t *testing.T) {
	for _, good := range []string{"AT61 1904 3002 3457 3201", "at611904300234573201", "DE89370400440532013000"} {
		if _, err := parseIBAN(good); err != nil {
			t.Errorf("%q refused: %v", good, err)
		}
	}
	for _, bad := range []string{"", "AT62 1904 3002 3457 3201", "AT61", "6119043002345732011904", "AT611904300234573201X", "ATX11904300234573201", "AT61-1904-3002-3457-3201", "ÄT611904300234573201"} {
		if iban, err := parseIBAN(bad); err == nil {
			t.Errorf("%q accepted as %q", bad, iban)
		}
	}
}

func TestSharesAddUpToTheAmount(t *testing.T) {
	d := decimal.RequireFromString
	for _, c := range []struct {
		amount    string
		estimates []string
		want      []string
	}{
		{"10.00", []string{"3", "3", "3"}, []string{"3.33", "3.33", "3.34"}},
		{"0.01", []string{"5", "5"}, []string{"0.00", "0.01"}},
		{"9.00", []string{"0", "0"}, []string{"4.50", "4.50"}},
		{"42.10", []string{"0", "40"}, []string{"0.00", "42.10"}},
	} {
		estimates := []decimal.Decimal{}
		for _, e := range c.estimates {
			estimates = append(estimates, d(e))
		}
		sum := decimal.Zero
		for i, share := range shares(d(c.amount), estimates) {
			sum = sum.Add(share)
			if moneyText(share) != c.want[i] {
				t.Errorf("%s over %v: share %d is %s, want %s", c.amount, c.estimates, i, share, c.want[i])
			}
		}
		if !sum.Equal(d(c.amount)) {
			t.Errorf("%s over %v adds up to %s", c.amount, c.estimates, sum)
		}
	}
}

func TestTransferDayIsThreeWorkingDaysBefore(t *testing.T) {
	on := func(value string) time.Time {
		day, err := time.Parse(time.DateOnly, value)
		if err != nil {
			t.Fatal(err)
		}
		return day
	}
	for _, c := range [][3]string{
		{"2027-01-15", "2027-01-01", "2027-01-12"}, // Friday to Tuesday
		{"2027-01-18", "2027-01-01", "2027-01-13"}, // over the weekend
		{"2027-01-05", "2027-01-04", "2027-01-04"}, // never in the past
	} {
		if got := transferDay(on(c[0]), on(c[1])); !got.Equal(on(c[2])) {
			t.Errorf("needed on %s: transfer on %s, want %s", c[0], got.Format(time.DateOnly), c[2])
		}
	}
}
