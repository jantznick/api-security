package apiglimpse

import (
	"bytes"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"sync"
	"testing"
	"time"
)

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

// The shared rule for the address and the key: packages/shared/fixtures/connection.json.
func TestConnection(t *testing.T) {
	rule := loadJSON(t, "connection.json")
	var logged bytes.Buffer
	log.SetOutput(&logged)
	defer log.SetOutput(os.Stderr)
	sayNoKey = sync.Once{}

	for _, raw := range rule["cases"].([]any) {
		c := raw.(map[string]any)
		env, options := c["env"].(map[string]any), c["options"].(map[string]any)
		text := func(m map[string]any, k string) string { s, _ := m[k].(string); return s }
		t.Setenv("API_SENSOR_AGENT_URL", text(env, "agentUrl"))
		t.Setenv("API_SENSOR_KEY", text(env, "apiKey"))

		// Nothing in this test may reach the network.
		sent := make(chan string, 9)
		client := &http.Client{Transport: roundTrip(func(r *http.Request) (*http.Response, error) {
			sent <- r.URL.String() + " " + r.Header.Get("X-API-Key")
			return &http.Response{StatusCode: 202, Body: io.NopCloser(strings.NewReader("{}"))}, nil
		})}
		passed := false
		h := Middleware(Config{
			AgentURL: text(options, "agentUrl"), APIKey: text(options, "apiKey"),
			MaxBatchSize: 1, FlushInterval: time.Hour, HTTPClient: client,
		})(http.HandlerFunc(func(http.ResponseWriter, *http.Request) { passed = true }))
		h.ServeHTTP(httptest.NewRecorder(), httptest.NewRequest("GET", "/x", nil))
		if !passed {
			t.Fatalf("%v: the request did not go on", c["name"])
		}

		want, got, wait := "", "", 50*time.Millisecond
		if c["sendsTo"] != nil {
			want, wait = c["sendsTo"].(string)+" ask_test", 5*time.Second
		}
		select {
		case got = <-sent:
		case <-time.After(wait):
		}
		if got != want {
			t.Fatalf("%v: sent %q, want %q", c["name"], got, want)
		}
	}
	if n := strings.Count(logged.String(), rule["noKeyMessage"].(string)); n != 1 {
		t.Fatalf("said %d times that the key is missing: %s", n, logged.String())
	}
}
