package htuforms

import "strconv"

// Unit is the box at the top of every form.
type Unit string

const (
	UnitStv     Unit = "stv"
	UnitUV      Unit = "uv"
	UnitReferat Unit = "referat"
)

// The names of the fields are HTU's; the Projektantrag numbers them.
const (
	paStv, paStvName, paUV, paReferat, paReferatName = "Kontrollkästchen1", "Text1", "Kontrollkästchen3", "Kontrollkästchen2", "Text2"
	paProject, paAlcohol, paNoAlcohol                = "Text3", "Kontrollkästchen7", "Kontrollkästchen6"
	paDates, paPeople, paAdvance, paNoAdvance        = "Text4", "Text5", "Kontrollkästchen5", "Kontrollkästchen4"
	paDescription, paExpenses, paIncome              = "Text6", "Text7", "Text8"
	paFirstName, paLastName, paDatePlace             = "Text9", "Text10", "Text11"
)

// ProjectRequestData fills a Projektantrag. Every value is printed as it is.
type ProjectRequestData struct {
	Unit                Unit
	UnitName            string
	Project             string
	Alcohol, Advance    bool
	Dates, People       string
	Description         string
	Expenses, Income    string
	FirstName, LastName string
	DatePlace           string
}

// Values are the fields of the form.
func (d ProjectRequestData) Values() Values {
	v := Values{Texts: map[string]string{
		paProject: fit(d.Project, 425), paDates: d.Dates, paPeople: d.People, paDescription: fitDescription(d.Description), paExpenses: d.Expenses,
		paIncome: d.Income, paFirstName: d.FirstName, paLastName: d.LastName, paDatePlace: d.DatePlace,
	}}
	v.unit(d.Unit, d.UnitName, paStv, paStvName, paUV, paReferat, paReferatName)
	v.Checks = append(v.Checks, pick(d.Alcohol, paAlcohol, paNoAlcohol), pick(d.Advance, paAdvance, paNoAdvance))
	return v
}

// Pay is how an Eingangsrechnung is paid.
type Pay string

const (
	// PayRefund returns the money to the person who paid.
	PayRefund Pay = "refund"
	// PaySupplier transfers the money to the company of the invoice.
	PaySupplier Pay = "supplier"
	// PayAdvance was paid with an advance.
	PayAdvance Pay = "advance"
)

const (
	erStv, erStvName, erUV, erReferat, erReferatName = "StV-Kontrollkästchen", "StV Feld", "UV-Kontrollkästchen", "Ref-Kontrollkästchen", "Referat Feld"
	erNumber, erPurpose                              = "Projektnummer", "Verwendungszweck"
	erSupplier, erRefund, erPaidByAdvance            = "Überwe. Rechnungssteller", "Refund", "mit Vorschuss bezahlt"
	erPayee, erIBAN, erTotal                         = "Empfänger", "IBAN", "Summe"
	erFirstName, erLastName, erDate, erPlace         = "KSV Vorname", "KSV Nachname", "Datum", "Ort"
)

// InvoiceLine is one invoice of an Eingangsrechnung.
type InvoiceLine struct {
	Date, Text, Amount string
}

// IncomingInvoiceData fills an Eingangsrechnung; Lines holds at most MaxInvoiceLines.
type IncomingInvoiceData struct {
	Unit                Unit
	UnitName            string
	Number, Purpose     string
	Pay                 Pay
	Payee, IBAN         string
	Lines               []InvoiceLine
	Total               string
	FirstName, LastName string
	Date, Place         string
}

// Values are the fields of the form.
func (d IncomingInvoiceData) Values() Values {
	v := Values{Texts: map[string]string{
		erNumber: d.Number, erPurpose: fit(d.Purpose, 294), erPayee: fit(d.Payee, 425), erIBAN: d.IBAN, erTotal: d.Total,
		erFirstName: d.FirstName, erLastName: d.LastName, erDate: d.Date, erPlace: d.Place,
	}}
	v.unit(d.Unit, d.UnitName, erStv, erStvName, erUV, erReferat, erReferatName)
	switch d.Pay {
	case PaySupplier:
		v.Checks = append(v.Checks, erSupplier)
	case PayAdvance:
		v.Checks = append(v.Checks, erPaidByAdvance)
	default:
		v.Checks = append(v.Checks, erRefund)
	}
	for i, line := range d.Lines {
		n := strconv.Itoa(i + 1)
		v.Texts["Nr"+n], v.Texts["Datum"+n], v.Texts["Text"+n], v.Texts["Betrag"+n] = n, line.Date, fit(line.Text, 205), line.Amount
	}
	return v
}

const (
	vaStv, vaStvName, vaUV, vaReferat, vaReferatName = "Kontrollkästchen1", "StV", "Kontrollkästchen2", "Kontrollkästchen3", "Referat"
	vaNumber, vaProject, vaPayee, vaIBAN             = "Projektnummer", "Projektname", "Zahlungsempfänger*in", "IBAN"
	vaTransferOn, vaAmount                           = "Überweisungsdatum", "Betrag"
)

// AdvanceData fills a Vorschussantrag.
type AdvanceData struct {
	Unit                          Unit
	UnitName                      string
	Number, Project               string
	PayeeFirstName, PayeeLastName string
	IBAN, TransferOn, Amount      string
	FirstName, LastName           string
	Date, Place                   string
}

// Values are the fields of the form.
func (d AdvanceData) Values() Values {
	v := Values{Texts: map[string]string{
		vaNumber: d.Number, vaProject: fit(d.Project, 294), vaPayee: fit(d.PayeeFirstName+" "+d.PayeeLastName, 286), vaIBAN: d.IBAN,
		vaTransferOn: d.TransferOn, vaAmount: d.Amount,
		"Vorname Empfänger*in": d.PayeeFirstName, "Nachname Empfänger*in": d.PayeeLastName,
		"Datum Empfänger*in": d.Date, "Ort Empfänger*in": d.Place,
		"Vorname KSV": d.FirstName, "Nachname KSV": d.LastName, "Datum KSV": d.Date, "Ort KSV": d.Place,
	}}
	v.unit(d.Unit, d.UnitName, vaStv, vaStvName, vaUV, vaReferat, vaReferatName)
	return v
}

func pick(yes bool, a, b string) string {
	if yes {
		return a
	}
	return b
}

func (v *Values) unit(unit Unit, name, stv, stvName, uv, referat, referatName string) {
	switch unit {
	case UnitStv:
		v.Checks = append(v.Checks, stv)
		v.Texts[stvName] = fit(name, 355)
	case UnitUV:
		v.Checks = append(v.Checks, uv)
	default:
		v.Checks = append(v.Checks, referat)
		v.Texts[referatName] = fit(name, 294)
	}
}

// fieldsOf lists every field the app may fill in on a form.
func fieldsOf(kind Kind) []string {
	switch kind {
	case ProjectRequest:
		return []string{
			paStv, paStvName, paUV, paReferat, paReferatName, paProject, paAlcohol, paNoAlcohol, paDates, paPeople, paAdvance,
			paNoAdvance, paDescription, paExpenses, paIncome, paFirstName, paLastName, paDatePlace,
		}
	case IncomingInvoice:
		names := []string{
			erStv, erStvName, erUV, erReferat, erReferatName, erNumber, erPurpose, erSupplier, erRefund, erPaidByAdvance,
			erPayee, erIBAN, erTotal, erFirstName, erLastName, erDate, erPlace,
		}
		for i := 1; i <= MaxInvoiceLines; i++ {
			n := strconv.Itoa(i)
			names = append(names, "Nr"+n, "Datum"+n, "Text"+n, "Betrag"+n)
		}
		return names
	case Advance:
		names := []string{vaStv, vaStvName, vaUV, vaReferat, vaReferatName}
		for name := range (AdvanceData{}).Values().Texts {
			if name != vaReferatName {
				names = append(names, name)
			}
		}
		return names
	}
	return nil
}

// signedWith are the fields that say when and where a form was signed.
var signedWith = map[string]bool{
	paDatePlace: true, erDate: true, erPlace: true,
	"Datum Empfänger*in": true, "Ort Empfänger*in": true, "Datum KSV": true, "Ort KSV": true,
}
