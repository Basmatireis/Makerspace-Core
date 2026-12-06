package mail

import (
	"bufio"
	"context"
	"crypto/tls"
	"errors"
	"fmt"
	"io"
	"net"
	"net/smtp"
	"strconv"
	"strings"
	"time"
)

type SMTPConfig struct {
	Host, Username, Password, FromAddress, FromName string
	TLSMode                                         TLSMode
	Port                                            int
}

type SMTPProvider struct{ config SMTPConfig }

func NewSMTPProvider(config SMTPConfig) (*SMTPProvider, error) {
	if config.Host == "" || config.Port < 1 || config.FromAddress == "" {
		return nil, fmt.Errorf("invalid SMTP configuration")
	}
	if !config.TLSMode.valid() {
		return nil, fmt.Errorf("invalid SMTP TLS mode")
	}
	return &SMTPProvider{config: config}, nil
}

func (p *SMTPProvider) Send(ctx context.Context, message Message) error {
	rendered, err := renderMIME(p.config.FromName, p.config.FromAddress, message)
	if err != nil {
		return err
	}
	client, closeConnection, err := p.open(ctx)
	if err != nil {
		return err
	}
	defer closeConnection()
	if err := client.Mail(p.config.FromAddress); err != nil {
		return fmt.Errorf("set SMTP sender: %w", err)
	}
	for _, recipient := range append([]string{message.To}, message.Cc...) {
		if err := client.Rcpt(recipient); err != nil {
			return fmt.Errorf("set SMTP recipient: %w", err)
		}
	}
	w, err := client.Data()
	if err != nil {
		return fmt.Errorf("open SMTP body: %w", err)
	}
	if _, err = io.Copy(w, bufio.NewReader(strings.NewReader(rendered))); err != nil {
		_ = w.Close()
		return fmt.Errorf("write SMTP body: %w", err)
	}
	if err := w.Close(); err != nil {
		return fmt.Errorf("finish SMTP body: %w", err)
	}
	return client.Quit()
}

// Probe connects to the server and goes through the greeting, EHLO, STARTTLS and authentication exactly as Send does,
// then quits without naming a sender or recipient, so nothing is delivered.
func (p *SMTPProvider) Probe(ctx context.Context) error {
	client, closeConnection, err := p.open(ctx)
	if err != nil {
		return err
	}
	defer closeConnection()
	if err := client.Quit(); err != nil {
		return &stageError{stage: "quit SMTP", err: err}
	}
	return nil
}

// stageError is a failure of one step of the SMTP conversation; the step alone may be logged.
type stageError struct {
	stage string
	err   error
}

func (e *stageError) Error() string { return e.stage + ": " + e.err.Error() }

func (e *stageError) Unwrap() error { return e.err }

// open connects, reads the greeting, starts TLS and authenticates as configured. The returned function closes the
// client and its connection.
func (p *SMTPProvider) open(ctx context.Context) (*smtp.Client, func(), error) {
	address := net.JoinHostPort(p.config.Host, strconv.Itoa(p.config.Port))
	dialer := &net.Dialer{Timeout: 10 * time.Second}
	var connection net.Conn
	var err error
	if p.config.TLSMode == TLSImplicit {
		connection, err = (&tls.Dialer{
			NetDialer: dialer,
			Config:    &tls.Config{MinVersion: tls.VersionTLS12, ServerName: p.config.Host},
		}).DialContext(
			ctx,
			"tcp",
			address,
		)
	} else {
		connection, err = dialer.DialContext(ctx, "tcp", address)
	}
	if err != nil {
		return nil, nil, &stageError{stage: "connect SMTP", err: err}
	}
	if deadline, ok := ctx.Deadline(); ok {
		_ = connection.SetDeadline(deadline)
	} else {
		_ = connection.SetDeadline(time.Now().Add(30 * time.Second))
	}
	client, err := smtp.NewClient(connection, p.config.Host)
	if err != nil {
		_ = connection.Close()
		return nil, nil, &stageError{stage: "start SMTP", err: err}
	}
	closeConnection := func() {
		_ = client.Close()
		_ = connection.Close()
	}
	if err := client.Hello("localhost"); err != nil {
		closeConnection()
		return nil, nil, &stageError{stage: "greet SMTP", err: err}
	}
	if p.config.TLSMode == TLSStartTLS {
		if ok, _ := client.Extension("STARTTLS"); !ok {
			closeConnection()
			return nil, nil, &stageError{stage: "start SMTP TLS", err: errors.New("server does not offer STARTTLS")}
		}
		if err := client.StartTLS(&tls.Config{MinVersion: tls.VersionTLS12, ServerName: p.config.Host}); err != nil {
			closeConnection()
			return nil, nil, &stageError{stage: "start SMTP TLS", err: err}
		}
	}
	if p.config.Username != "" {
		if err := client.Auth(smtp.PlainAuth("", p.config.Username, p.config.Password, p.config.Host)); err != nil {
			closeConnection()
			return nil, nil, &stageError{stage: "authenticate SMTP", err: err}
		}
	}
	return client, closeConnection, nil
}

func hasHeaderBreak(value string) bool { return strings.ContainsAny(value, "\r\n") }
