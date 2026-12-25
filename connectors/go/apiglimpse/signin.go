package apiglimpse

import (
	"slices"
	"strings"
)

// How the caller of one request signed in, as one word. Only the word is ever sent.
// Mirrors packages/shared/src/signIn.js, where the words are explained; both are tested against
// fixtures/sign-in.json.

var (
	apiKeyHeaders = []string{"x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token"}
	apiKeySchemes = []string{"apikey", "api-key", "token"}
	apiKeyQuery   = []string{"api_key", "api-key", "apikey", "access_token"}
	unsureQuery   = []string{"key", "token", "auth", "jwt", "sig", "signature"}
	maybeHeader   = []string{"sign", "token", "key", "auth", "jwt"}

	// Sent by browsers and libraries whether or not anyone is signed in.
	notASignIn      = []string{"csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url"}
	everydayCookies = []string{
		"_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
		"mp_", "amp_", "ph_", "intercom", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
	}
	sessionCookie = []string{"sess", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies"}
	visitorCookie = []string{"anon", "guest", "visitor"}
)

func hasAny(text string, parts []string) bool {
	return slices.ContainsFunc(parts, func(part string) bool { return strings.Contains(text, part) })
}

func cookieWord(header string) string {
	word := "none"
	for _, pair := range strings.FieldsFunc(header, func(r rune) bool { return r == ';' || r == ',' }) {
		name, value, _ := strings.Cut(pair, "=")
		name = strings.ToLower(strings.TrimSpace(name))
		if name == "" || strings.TrimSpace(value) == "" || hasAny(name, notASignIn) ||
			slices.ContainsFunc(everydayCookies, func(start string) bool { return strings.HasPrefix(name, start) }) {
			continue
		}
		session := hasAny(name, sessionCookie) || name == "sid" || strings.HasSuffix(name, ".sid") ||
			strings.HasSuffix(name, "_sid") || strings.HasSuffix(name, "-sid")
		if session && !hasAny(name, visitorCookie) {
			return "cookie"
		}
		word = "unsure"
	}
	return word
}

func queryWord(query string) string {
	word := "none"
	for _, pair := range strings.Split(query, "&") {
		name, value, _ := strings.Cut(pair, "=")
		name = strings.ToLower(name)
		if value == "" || hasAny(name, notASignIn) {
			continue
		}
		if slices.Contains(apiKeyQuery, name) {
			return "api_key"
		}
		if slices.Contains(unsureQuery, name) || strings.HasSuffix(name, "signature") || strings.HasSuffix(name, "token") {
			word = "unsure"
		}
	}
	return word
}

// ObserveSignIn returns the word for these headers and the query part of the address.
func ObserveSignIn(headers map[string]string, query string) string {
	sent := map[string]string{}
	for k, v := range headers {
		if v = strings.TrimSpace(v); v != "" {
			sent[strings.ToLower(k)] = v
		}
	}
	scheme, credentials, _ := strings.Cut(strings.ToLower(sent["authorization"]), " ")
	if strings.TrimSpace(credentials) != "" {
		if scheme == "bearer" || scheme == "basic" {
			return scheme
		}
		if slices.Contains(apiKeySchemes, scheme) {
			return "api_key"
		}
	}
	for _, name := range apiKeyHeaders {
		if sent[name] != "" {
			return "api_key"
		}
	}
	byQuery := queryWord(query)
	if byQuery == "api_key" {
		return byQuery
	}
	byCookie := cookieWord(sent["cookie"])
	if byCookie == "cookie" {
		return byCookie
	}
	for name := range sent {
		if hasAny(name, maybeHeader) && !hasAny(name, notASignIn) {
			return "unsure"
		}
	}
	if byQuery == "unsure" || byCookie == "unsure" {
		return "unsure"
	}
	return "none"
}
