package htuforms

import (
	"bytes"
	"context"
	"crypto/x509"
	"encoding/asn1"
	"encoding/hex"
	"regexp"
	"strconv"
	"time"

	"github.com/digitorus/pkcs7"
	"github.com/pdfcpu/pdfcpu/pkg/api"
)

// maxSignatures bounds the work on a crafted file; a form has at most four signatures.
const maxSignatures = 16

// Signature is what a signed PDF says about one signature. It is evidence for the person who uploads the file, not a
// legal validation: the certificate chain is not checked against a trust list.
type Signature struct {
	Signer string
	Issuer string
	// Intact is true when the signed bytes match the signature and nothing was added after the last signature.
	Intact bool
	// Qualified is true when the certificate names itself a qualified one, like those of ID Austria.
	Qualified bool
	SignedAt  *time.Time
}

var (
	// A signature covers two parts of the file: before and after its own value.
	byteRange = regexp.MustCompile(`/ByteRange\s*\[\s*0+\s+(\d{1,12})\s+(\d{1,12})\s+(\d{1,12})\s*\]`)

	oidSigningTime  = asn1.ObjectIdentifier{1, 2, 840, 113549, 1, 9, 5}
	oidQCStatements = asn1.ObjectIdentifier{1, 3, 6, 1, 5, 5, 7, 1, 3}
	oidQCCompliance = asn1.ObjectIdentifier{0, 4, 0, 1862, 1, 1}
)

// Signatures reads the digital signatures of a PDF in the order of the file; none is no error.
func Signatures(ctx context.Context, pdf []byte) ([]Signature, error) {
	if err := guarded(ctx, func(ctx context.Context) error {
		if _, err := api.PageCount(ctx, bytes.NewReader(pdf), config()); err != nil {
			return ErrNotAPDF
		}
		return nil
	}); err != nil {
		return nil, err
	}
	out := []Signature{}
	last := 0
	for _, m := range byteRange.FindAllSubmatch(pdf, maxSignatures) {
		first, _ := strconv.Atoi(string(m[1]))
		second, _ := strconv.Atoi(string(m[2]))
		length, _ := strconv.Atoi(string(m[3]))
		end := second + length
		if first >= second || end > len(pdf) {
			out = append(out, Signature{})
			continue
		}
		last = max(last, end)
		out = append(out, readSignature(pdf[:first], pdf[first:second], pdf[second:end]))
	}
	// Whatever was appended after the last signature is not signed by anybody.
	if len(bytes.TrimSpace(pdf[last:])) > 0 {
		for i := range out {
			out[i].Intact = false
		}
	}
	return out, nil
}

// readSignature checks one signature value ("<hex…>") against the bytes before and after it.
func readSignature(before, value, after []byte) (s Signature) {
	defer func() {
		if recover() != nil {
			s = Signature{}
		}
	}()
	value = bytes.TrimSpace(value)
	if len(value) < 2 || value[0] != '<' || value[len(value)-1] != '>' {
		return Signature{}
	}
	der := make([]byte, hex.DecodedLen(len(value)-2))
	if _, err := hex.Decode(der, value[1:len(value)-1]); err != nil {
		return Signature{}
	}
	// The value is padded with zeros behind the DER structure.
	var raw asn1.RawValue
	if _, err := asn1.Unmarshal(der, &raw); err != nil {
		return Signature{}
	}
	p7, err := pkcs7.Parse(raw.FullBytes)
	if err != nil {
		return Signature{}
	}
	p7.Content = append(append(make([]byte, 0, len(before)+len(after)), before...), after...)
	s.Intact = p7.Verify() == nil
	if cert := p7.GetOnlySigner(); cert != nil {
		s.Signer, s.Issuer, s.Qualified = cert.Subject.CommonName, cert.Issuer.CommonName, qualified(cert)
	}
	var at time.Time
	if p7.UnmarshalSignedAttribute(oidSigningTime, &at) == nil && !at.IsZero() {
		at = at.UTC()
		s.SignedAt = &at
	}
	return s
}

func qualified(cert *x509.Certificate) bool {
	for _, ext := range cert.Extensions {
		if !ext.Id.Equal(oidQCStatements) {
			continue
		}
		var statements []struct {
			ID   asn1.ObjectIdentifier
			Info asn1.RawValue `asn1:"optional"`
		}
		if _, err := asn1.Unmarshal(ext.Value, &statements); err != nil {
			return false
		}
		for _, st := range statements {
			if st.ID.Equal(oidQCCompliance) {
				return true
			}
		}
	}
	return false
}
