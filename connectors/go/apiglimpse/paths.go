package apiglimpse

import (
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/go-chi/chi/v5"
)

// Unmatched is sent instead of a path when the app has no route for it.
const Unmatched = "unmatched"

var (
	pathSet   = setOf(pathWords)
	digitsRe  = regexp.MustCompile(`^[0-9]+$`)
	uuidRe    = regexp.MustCompile(`(?i)^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$`)
	humpRe    = regexp.MustCompile(`([a-z])([A-Z])`)
	versionRe = regexp.MustCompile(`^v[0-9]{1,3}$`)
	letterRe  = regexp.MustCompile(`[A-Za-z]`)
)

func cleanSegment(raw, previous string) string {
	raw, _, _ = strings.Cut(raw, ";") // some servers put a session ID there: /cart;jsessionid=1A2B
	segment := raw
	if text, err := url.PathUnescape(raw); err == nil {
		segment = text
	}
	switch {
	case segment == "":
		return ""
	case digitsRe.MatchString(segment):
		return "{id}"
	case uuidRe.MatchString(segment):
		return "{uuid}"
	case strings.Contains(segment, "@"):
		return "{email}"
	}
	parts := strings.FieldsFunc(strings.ToLower(humpRe.ReplaceAllString(segment, "$1-$2")), func(r rune) bool {
		return r == '-' || r == '_' || r == '.'
	})
	for _, part := range parts {
		if !pathSet[part] && !versionRe.MatchString(part) {
			return "{value}"
		}
	}
	// After a collection comes one of its items: in /shops/city-store the second part is a name.
	isName := strings.ContainsAny(segment, "-_.") || humpRe.MatchString(segment)
	if !letterRe.MatchString(segment) || isName && strings.HasSuffix(strings.ToLower(previous), "s") {
		return "{value}"
	}
	return segment
}

// CleanPath leaves only ordinary words in a path, for when the app doesn't tell us its route:
// /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}.
func CleanPath(path string) string {
	if i := strings.IndexAny(path, "?#"); i >= 0 {
		path = path[:i]
	}
	previous, out := "", ""
	for _, segment := range strings.Split(path, "/") {
		if cleaned := cleanSegment(segment, previous); cleaned != "" {
			previous = cleaned
			out += "/" + cleaned
		}
	}
	if out == "" {
		return "/"
	}
	return out
}

var (
	patternParam = regexp.MustCompile(`\{([A-Za-z_]\w*)[^{}]*(?:\{[^{}]*\}[^{}]*)*\}`)
	patternRest  = regexp.MustCompile(`\{\w+\.\.\.\}|\*`)
)

// routeTemplate writes chi's /users/{id:[0-9]+} and /files/* as /users/{id} and /files/{rest}.
func routeTemplate(pattern string) string {
	out := patternRest.ReplaceAllString(pattern, "\x00")
	out = patternParam.ReplaceAllString(out, "{$1}")
	out = strings.ReplaceAll(out, "\x00", "{rest}")
	return "/" + strings.Join(strings.FieldsFunc(out, func(r rune) bool { return r == '/' }), "/")
}

// muxTemplate does the same for net/http, where "GET example.com/files/" means everything below /files/.
func muxTemplate(pattern, path string) string {
	pattern = pattern[strings.Index(pattern, "/"):]
	if strings.HasSuffix(pattern, "/") && pattern != path {
		pattern += "*"
	}
	return routeTemplate(strings.TrimSuffix(pattern, "{$}"))
}

// routeOf returns the app's own route for a request, such as /users/{id}, and whether we can know it.
// It asks the router, so a request refused before it reached its route still lands on the right one.
func routeOf(next http.Handler, r *http.Request, path string) (route string, known bool) {
	routes, _ := next.(chi.Routes)
	if ctx := chi.RouteContext(r.Context()); ctx != nil && ctx.Routes != nil {
		routes = ctx.Routes
	}
	if routes != nil {
		pattern := routes.Find(chi.NewRouteContext(), r.Method, path)
		if pattern == "" {
			return "", true
		}
		return routeTemplate(pattern), true
	}
	if mux, ok := next.(*http.ServeMux); ok {
		_, pattern := mux.Handler(r)
		if pattern == "" {
			return "", true
		}
		return muxTemplate(pattern, path), true
	}
	if r.Pattern != "" {
		return muxTemplate(r.Pattern, path), true
	}
	return "", false
}

// pathToSend is the one place that decides what leaves the app for a path. Never the path itself.
func pathToSend(route string, known bool, path string, status int) string {
	refused := status >= 400
	// A route for everything (a web app's index page) says nothing about a path that failed.
	if route != "" && !(route == "/{rest}" && refused) {
		return route
	}
	if known && refused {
		return Unmatched
	}
	return CleanPath(path)
}
