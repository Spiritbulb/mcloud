package api

import (
	"encoding/json"
	"log"

	"github.com/Spiritbulb/mcloud/tools/server-agent/internal/protocol"
)

// HTTPError is an answer for the platform. Message is shown to a customer: no paths, stacks or secrets.
type HTTPError struct {
	Status  int
	Code    string
	Message string
}

func (e *HTTPError) Error() string { return e.Code + ": " + e.Message }

func Invalid(msg string) *HTTPError  { return &HTTPError{400, "invalid", msg} }
func Conflict(msg string) *HTTPError { return &HTTPError{409, "conflict", msg} }
func NotFound(msg string) *HTTPError { return &HTTPError{404, "not_found", msg} }

var (
	errUnauthorized = &HTTPError{401, "unauthorized", "Unauthorized."}
	errTooLarge     = Invalid("The request body is too large.")
)

func jsonReply(status int, v any) (int, []byte) {
	b, err := json.Marshal(v)
	if err != nil {
		return 500, []byte(`{"error":{"code":"internal","message":"Something went wrong on the server."}}`)
	}
	return status, b
}

// errorReply is the answer for an error: an HTTPError as it is, anything else a generic 500 (logged).
func errorReply(err error) (int, []byte) {
	he, ok := err.(*HTTPError)
	if !ok {
		log.Printf("agent: unhandled error: %v", err)
		he = &HTTPError{500, "internal", "Something went wrong on the server."}
	}
	msg := []rune(he.Message)
	if len(msg) > 300 {
		msg = msg[:300]
	}
	var body protocol.ErrorBody
	body.Error.Code = he.Code
	body.Error.Message = string(msg)
	return jsonReply(he.Status, body)
}
