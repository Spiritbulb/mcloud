package api

import (
	"encoding/json"
	"log"
	"net/http"
	"strconv"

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

func writeJSON(w http.ResponseWriter, status int, v any) {
	b, err := json.Marshal(v)
	if err != nil {
		status, b = 500, []byte(`{"error":{"code":"internal","message":"Something went wrong on the server."}}`)
	}
	w.Header().Set("content-type", "application/json")
	w.Header().Set("content-length", strconv.Itoa(len(b)))
	w.WriteHeader(status)
	w.Write(b)
}

func writeError(w http.ResponseWriter, err error) {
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
	writeJSON(w, he.Status, body)
}
