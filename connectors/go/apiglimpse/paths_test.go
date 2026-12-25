package apiglimpse

import (
	"encoding/json"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/go-chi/chi/v5"
)

type pathCase struct{ Path, Sent string }

type pathFixture struct {
	Words     string
	Clean     []pathCase
	Routed    []pathCase
	NeverSent []string
}

func loadPaths(t *testing.T) (f pathFixture) {
	t.Helper()
	raw, err := os.ReadFile("testdata/paths.json")
	if err != nil {
		t.Fatal(err)
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	return f
}

func (f pathFixture) check(t *testing.T, sample Sample, c pathCase) {
	t.Helper()
	if sample.Path != c.Sent {
		t.Errorf("%s: sent %q, want %q", c.Path, sample.Path, c.Sent)
	}
	raw, _ := json.Marshal(sample)
	for _, value := range f.NeverSent {
		if strings.Contains(string(raw), value) {
			t.Errorf("%s: %s was sent", c.Path, value)
		}
	}
}

func TestCleanPath(t *testing.T) {
	f := loadPaths(t)
	if strings.Join(strings.Fields(pathWords), " ") != f.Words {
		t.Error("the word list differs from the other connectors")
	}
	for _, c := range f.Clean {
		f.check(t, CreateSample(SampleInput{Path: c.Path}), c)
	}
}

func TestDataUsedAsAFieldNameNeverLeaves(t *testing.T) {
	raw, err := os.ReadFile("testdata/field-names.json")
	if err != nil {
		t.Fatal(err)
	}
	var f struct {
		Words string
		Cases []struct{ Object, Sent []string }
	}
	if err := json.Unmarshal(raw, &f); err != nil {
		t.Fatal(err)
	}
	if strings.Join(strings.Fields(fieldWords), " ") != f.Words {
		t.Error("the word list differs from the other connectors")
	}
	for _, c := range f.Cases {
		body, want := map[string]any{}, map[string]any{}
		for i := range c.Object {
			body[c.Object[i]] = true
			want[c.Sent[i]] = map[string]any{"type": "boolean"}
		}
		if got := ShapeBody(body, 0)["properties"]; !reflect.DeepEqual(got, want) {
			t.Errorf("%q: %v", c.Object, got)
		}
	}
}

func ok(w http.ResponseWriter, _ *http.Request) { _, _ = io.WriteString(w, `{"ok":true}`) }

func refuse(http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { w.WriteHeader(http.StatusUnauthorized) })
}

func chiApp(use ...func(http.Handler) http.Handler) http.Handler {
	r := chi.NewRouter()
	r.Use(use...)
	r.Get("/users/{id}", ok)
	r.Get("/reset/{email}/{code}", ok)
	r.Get("/health", ok)
	r.Route("/shops/{shop}", func(r chi.Router) { r.Get("/orders/{order:[0-9]+}", ok) })
	r.Get("/files/*", ok)
	return r
}

func muxApp() *http.ServeMux {
	m := http.NewServeMux()
	m.HandleFunc("GET /users/{id}", ok)
	m.HandleFunc("GET /reset/{email}/{code}", ok)
	m.HandleFunc("/health", ok)
	m.HandleFunc("GET /shops/{shop}/orders/{order}", ok)
	m.HandleFunc("/files/", ok)
	return m
}

func TestSendsTheRoute(t *testing.T) {
	f := loadPaths(t)
	sent := make(chan Sample, 10)
	collector := httptest.NewServer(http.HandlerFunc(func(_ http.ResponseWriter, r *http.Request) {
		var env Envelope
		_ = json.NewDecoder(r.Body).Decode(&env)
		for _, sample := range env.Samples {
			sent <- sample
		}
	}))
	defer collector.Close()
	sensor := func() func(http.Handler) http.Handler {
		return Middleware(Config{AgentURL: collector.URL, APIKey: "ask_test", FlushInterval: time.Millisecond})
	}
	files := pathCase{"/files/jane/2.pdf", "/files/{rest}"}

	for name, app := range map[string]http.Handler{
		"chi":               chiApp(sensor()),
		"chi, refused":      chiApp(sensor(), refuse),
		"chi, from outside": sensor()(chiApp()),
		"net/http":          sensor()(muxApp()),
		"net/http, behind other middleware": sensor()(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			muxApp().ServeHTTP(w, r)
		})),
	} {
		for _, c := range append(f.Routed, files) {
			if name == "net/http, behind other middleware" && c.Sent == Unmatched {
				c.Sent = CleanPath(c.Path) // nobody told us that there is no route
			}
			u, _ := url.Parse(c.Path)
			app.ServeHTTP(httptest.NewRecorder(), &http.Request{Method: "GET", URL: u, Header: http.Header{}, Body: http.NoBody})
			select {
			case sample := <-sent:
				t.Run(name, func(t *testing.T) { f.check(t, sample, c) })
			case <-time.After(2 * time.Second):
				t.Fatalf("%s %s: nothing sent", name, c.Path)
			}
		}
	}

	for _, c := range []struct{ pattern, path, want string }{
		{"/", "/jane", "/{rest}"},
		{"/", "/", "/"},
		{"GET example.com/a/{x...}", "/a/b", "/a/{rest}"},
		{"/a/{$}", "/a/", "/a"},
	} {
		if got := muxTemplate(c.pattern, c.path); got != c.want {
			t.Errorf("%s: %q, want %q", c.pattern, got, c.want)
		}
	}
}

func TestANameWeDoNotKnowIsSentOnceItKeepsComingBack(t *testing.T) {
	for _, item := range loadJSON(t, "field-names.json")["requests"].([]any) {
		step := item.(map[string]any)
		var shape map[string]any
		for i := 0; i < int(step["times"].(float64)); i++ {
			shape = CreateSample(SampleInput{
				Route: step["endpoint"].(string), RouteKnown: true, StatusCode: 200,
				ResponseBody: step["body"], HasResponseBody: true,
			}).Response.BodyShape.(map[string]any)
		}
		if items, ok := shape["items"].([]any); ok {
			shape = items[0].(map[string]any)
		}
		properties := shape["properties"].(map[string]any)
		sent := step["sent"].([]any)
		if len(sent) != len(properties) {
			t.Errorf("%v: %v", step["why"], properties)
		}
		for _, name := range sent {
			if properties[name.(string)] == nil {
				t.Errorf("%v: no %v in %v", step["why"], name, properties)
			}
		}
		if step["format"] != nil && properties["{key}"].(map[string]any)["format"] != step["format"] {
			t.Errorf("%v: %v", step["why"], properties)
		}
	}
}

func TestOfWhatACallerCanWriteOnlyLabelsOnAListAreSent(t *testing.T) {
	f := loadJSON(t, "labels.json")
	check := func(list string, sent func(value string) any) {
		for _, item := range f[list].([]any) {
			c := item.(map[string]any)
			if got := sent(c["value"].(string)); got != c["sent"] {
				t.Errorf("%s %v: %v", list, c, got)
			}
		}
	}
	request := func(name, value string) IOSide {
		return CreateSample(SampleInput{RequestHeaders: map[string]string{name: value}}).Request
	}
	for list, ours := range map[string]string{"methods": methodList, "contentTypeList": contentTypeList, "headerWords": headerWords} {
		if strings.Join(strings.Fields(ours), " ") != f[list] {
			t.Errorf("%s differs from the shared list", list)
		}
	}
	check("methodCases", func(value string) any { return CreateSample(SampleInput{Method: value}).Method })
	check("serviceNames", func(value string) any {
		headers := map[string]string{"X-Service-Name": value, "X-Client-Name": "checkout"}
		if got := ResolveCaller(headers, "", "")["serviceName"]; got != nil {
			t.Errorf("nothing listed: %v", got)
		}
		return ResolveCaller(headers, "", f["callers"].(string))["serviceName"]
	})
	check("contentTypes", func(value string) any {
		side := request("Content-Type", value)
		if side.ContentType == nil {
			if len(side.Headers) > 0 {
				return side.Headers
			}
			return nil
		}
		return *side.ContentType
	})
	check("headerNames", func(value string) any {
		if names := request(value, "1").HeaderNames; len(names) > 0 {
			return names[0]
		}
		return nil
	})
}
