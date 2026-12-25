package apiglimpse

import (
	"encoding/json"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
)

func TestEnvelopeVersion(t *testing.T) {
	if EnvelopeVersion != 1 {
		t.Fatalf("EnvelopeVersion = %d, want 1", EnvelopeVersion)
	}
}

func TestNoValueIsEverInASample(t *testing.T) {
	f := loadJSON(t, "no-values.json")
	headers := func(name string) map[string]string {
		out := map[string]string{}
		for k, v := range f[name].(map[string]any) {
			out[k] = v.(string)
		}
		return out
	}
	sample := CreateSample(SampleInput{
		Method:          "POST",
		Path:            "/x",
		StatusCode:      200,
		RequestHeaders:  headers("requestHeaders"),
		ResponseHeaders: headers("responseHeaders"),
		RequestBody:     f["body"],
		ResponseBody:    f["body"],
		HasRequestBody:  true,
		HasResponseBody: true,
		Timestamp:       "now",
	})
	assertJSONEqual(t, f["sentRequestHeaders"], sample.Request.Headers)
	assertJSONEqual(t, f["sentResponseHeaders"], sample.Response.Headers)
	assertJSONEqual(t, f["bodyShape"], sample.Request.BodyShape)
	// The same values came back: each is marked, and otherwise the shape is the same.
	marked, _ := json.Marshal(sample.Response.BodyShape)
	if !strings.Contains(string(marked), `"sent":true`) {
		t.Error("values the caller sent should be marked")
	}
	var unmarked any
	if err := json.Unmarshal([]byte(strings.ReplaceAll(string(marked), `"sent":true,`, "")), &unmarked); err != nil {
		t.Fatal(err)
	}
	assertJSONEqual(t, f["bodyShape"], unmarked)
	sent, err := json.Marshal(sample)
	if err != nil {
		t.Fatal(err)
	}
	for _, v := range f["neverSent"].([]any) {
		if strings.Contains(string(sent), v.(string)) {
			t.Errorf("%q leaked", v)
		}
	}
	if !strings.Contains(string(sent), `"referer"`) {
		t.Error("header names should be sent")
	}
}

func TestDetectFormat(t *testing.T) {
	for in, want := range map[string]string{
		"ada@example.com":                        "email",
		"ada@example.com\n":                      "",
		"eyJhbGciOiJIUzI1NiJ9.payload.signature": "jwt",
		"123-45-6789":                            "ssn",
		"4111-1111-1111-1111":                    "card",
		"4111 1111 1111 1112":                    "digits",
		"5901234123457":                          "",
		"192.168.100.200":                        "",
		"support@example.com":                    "",
		"000-12-3456":                            "",
		"***-**-1234":                            "masked",
		"":                                       "empty",
		"+1 (555) 010-4477":                      "phone",
		"2026-12-24":                             "",
		"short":                                  "",
	} {
		if got := DetectFormat(in); got != want {
			t.Errorf("DetectFormat(%q)=%q want %q", in, got, want)
		}
	}
	for _, n := range []any{1735689600, int64(1735689600123), uint8(7), float32(2)} {
		assertJSONEqual(t, map[string]any{"type": "integer"}, ShapeBody(n, 0))
	}
	assertJSONEqual(t, map[string]any{"type": "integer", "format": "card"}, ShapeBody(uint64(4111111111111111), 0))
	assertJSONEqual(t, map[string]any{"type": "number"}, ShapeBody(1.5, 0))
}

func TestShapeBodyMatchesFixture(t *testing.T) {
	fixture := loadJSON(t, "sample-shaped.json")

	reqBody := map[string]any{
		"email":    "user@example.com",
		"password": "s3cret",
		"profile": map[string]any{
			"name": "Ada",
			"age":  36,
		},
	}
	reqShape := ShapeBody(reqBody, 0)

	wantReq := fixture["request"].(map[string]any)["bodyShape"]

	assertJSONEqual(t, wantReq, reqShape)
}

func TestCreateSampleMatchesFixture(t *testing.T) {
	want := loadJSON(t, "sample-shaped.json")

	sample := CreateSample(SampleInput{
		Method:     "POST",
		Path:       "/api/users",
		StatusCode: 201,
		LatencyMs:  42,
		RequestHeaders: map[string]string{
			"content-type":  "application/json",
			"authorization": "Bearer secret",
			"x-request-id":  "req-abc-123",
		},
		ResponseHeaders: map[string]string{
			"content-type": "application/json",
			"set-cookie":   "sid=abc",
		},
		RequestHeaderNames:  []string{"content-type", "authorization", "x-request-id"},
		ResponseHeaderNames: []string{"content-type", "set-cookie"},
		RequestBody: map[string]any{
			"email":    "user@example.com",
			"password": "s3cret",
			"profile": map[string]any{
				"name": "Ada",
				"age":  36,
			},
		},
		ResponseBody: map[string]any{
			"id":    "usr_01",
			"email": "user@example.com",
			"token": "tok_live",
		},
		HasRequestBody:  true,
		HasResponseBody: true,
		AuthObserved:    "bearer",
		Timestamp:       "2026-01-15T12:00:00.000Z",
	})

	gotBytes, err := json.Marshal(sample)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(gotBytes, &got); err != nil {
		t.Fatal(err)
	}
	assertJSONEqual(t, want, got)
}

func TestCreateEnvelopeMinimalFixture(t *testing.T) {
	want := loadJSON(t, "envelope-v1-minimal.json")
	env := Envelope{
		Version: EnvelopeVersion,
		APIKey:  "ask_minimal",
		Samples: []Sample{},
		SentAt:  "2026-01-15T12:00:00.000Z",
	}
	gotBytes, err := json.Marshal(env)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(gotBytes, &got); err != nil {
		t.Fatal(err)
	}
	assertJSONEqual(t, want, got)
}

func TestCreateEnvelopeSampleFixture(t *testing.T) {
	want := loadJSON(t, "envelope-v1-sample.json")
	sample := CreateSample(SampleInput{
		Method:     "POST",
		Path:       "/api/users",
		StatusCode: 201,
		LatencyMs:  42,
		RequestHeaders: map[string]string{
			"content-type":  "application/json",
			"authorization": "Bearer secret",
			"x-request-id":  "req-abc-123",
		},
		ResponseHeaders: map[string]string{
			"content-type": "application/json",
			"set-cookie":   "sid=abc",
		},
		RequestHeaderNames:  []string{"content-type", "authorization", "x-request-id"},
		ResponseHeaderNames: []string{"content-type", "set-cookie"},
		RequestBody: map[string]any{
			"email":    "user@example.com",
			"password": "s3cret",
			"profile": map[string]any{
				"name": "Ada",
				"age":  36,
			},
		},
		ResponseBody: map[string]any{
			"id":    "usr_01",
			"email": "user@example.com",
			"token": "tok_live",
		},
		HasRequestBody:  true,
		HasResponseBody: true,
		AuthObserved:    "bearer",
		Timestamp:       "2026-01-15T12:00:00.000Z",
	})
	env := Envelope{
		Version: EnvelopeVersion,
		APIKey:  "ask_test_key_fixture",
		Samples: []Sample{sample},
		SentAt:  "2026-01-15T12:00:01.000Z",
	}
	gotBytes, err := json.Marshal(env)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]any
	if err := json.Unmarshal(gotBytes, &got); err != nil {
		t.Fatal(err)
	}
	assertJSONEqual(t, want, got)
}

func TestValidateEnvelope(t *testing.T) {
	ok, _ := ValidateEnvelope(&Envelope{Version: 1, Samples: []Sample{}})
	if !ok {
		t.Fatal("expected ok")
	}
	ok, _ = ValidateEnvelope(&Envelope{Version: 2, Samples: []Sample{}})
	if ok {
		t.Fatal("expected reject v2")
	}
}

func TestObserveSignIn(t *testing.T) {
	for _, raw := range loadJSON(t, "sign-in.json")["cases"].([]any) {
		c := raw.(map[string]any)
		if c["user"] != nil {
			continue // net/http has no user of its own
		}
		headers := map[string]string{}
		for k, v := range c["headers"].(map[string]any) {
			headers[k] = v.(string)
		}
		query, _ := c["query"].(string)
		if got := ObserveSignIn(headers, query); got != c["word"] {
			t.Errorf("%v: got %q", c, got)
		}
	}
}

func loadJSON(t *testing.T, name string) map[string]any {
	t.Helper()
	b, err := os.ReadFile(filepath.Join("testdata", name))
	if err != nil {
		t.Fatal(err)
	}
	var out map[string]any
	if err := json.Unmarshal(b, &out); err != nil {
		t.Fatal(err)
	}
	return out
}

func assertJSONEqual(t *testing.T, want, got any) {
	t.Helper()
	wn := normalizeJSON(want)
	gn := normalizeJSON(got)
	if !reflect.DeepEqual(wn, gn) {
		wb, _ := json.MarshalIndent(wn, "", "  ")
		gb, _ := json.MarshalIndent(gn, "", "  ")
		t.Fatalf("mismatch\nwant:\n%s\ngot:\n%s", wb, gb)
	}
}

// normalizeJSON re-encodes via encoding/json so number kinds align (float64).
func normalizeJSON(v any) any {
	b, err := json.Marshal(v)
	if err != nil {
		return v
	}
	var out any
	if err := json.Unmarshal(b, &out); err != nil {
		return v
	}
	return out
}
