package apiglimpse

import (
	"regexp"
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
	// Whole words in a header name, so x-design-version is not a signature.
	maybeWords = []string{
		"sign", "signed", "signature", "key", "apikey", "jwt", "user", "userid", "username", "cert", "certificate",
		"principal", "license", "licence", "credential", "credentials", "identity", "sid",
	}
	// Also as a part of a word: x-authtoken, x-sessionid.
	maybeParts = []string{"token", "auth", "session", "secret", "passw", "init-data", "dpop"}
	// Added by hosts to every request.
	hostHeaders = []string{"x-vercel-", "sec-"}
	// Words in names of headers that are often long, but say nothing about who is calling.
	notAboutWho = []string{
		"accept", "agent", "ua", "trace", "traceparent", "tracestate", "traceid", "baggage", "span", "b3", "request",
		"correlation", "id", "etag", "match", "range", "referer", "origin", "url", "uri", "path", "host",
		"forwarded", "via", "version", "build", "content", "digest", "tree", "action", "rsc", "cookie", "sentry",
		"newrelic", "datadog", "fingerprint", "device", "client",
	}
	uuidValue   = regexp.MustCompile(`(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}`)
	longRun     = regexp.MustCompile(`[A-Za-z0-9+/_-]{32,}`)
	startsAsJWT = regexp.MustCompile(`^eyJ[\w-]+\.[\w-]+\.`)
	// What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty.
	noValue = []string{"null", "undefined", "none", "nil", "false", "nan", "[object", "og=="}

	// Sent by browsers and libraries whether or not anyone is signed in.
	notASignIn      = []string{"csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url", "user-agent"}
	everydayCookies = []string{
		"_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
		"mp_", "amp_", "ph_", "intercom", "hubspot", "messagesutk", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
	}
	sessionCookie = []string{"session", "sessid", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies"}
	visitorCookie = []string{"anon", "guest", "visitor"}
	sessionName   = regexp.MustCompile(`(^|[._-])(sess|sid$)`)
	plainID       = regexp.MustCompile(`[._-]id$`)
	personID      = regexp.MustCompile(`user|account|acct|member|customer|client|login|emp|person|uid`)
	hostOnly      = regexp.MustCompile(`^__(host|secure)-`)

	// An author is not a sign-in, and "unauth" says there is none. "authorized" stays.
	withoutAuthor = strings.NewReplacer("authoriz", "authz", "author", "", "unauth", "")
)

func isValue(text string) bool {
	words := strings.Fields(strings.ToLower(text))
	return len(words) > 0 && !slices.Contains(noValue, words[0])
}

func startsWith(text string, starts []string) bool {
	return slices.ContainsFunc(starts, func(start string) bool { return strings.HasPrefix(text, start) })
}

func isMaybeHeader(name string) bool {
	if hasAny(name, notASignIn) || startsWith(name, hostHeaders) {
		return false
	}
	plain := withoutAuthor.Replace(name)
	words := strings.FieldsFunc(plain, func(r rune) bool { return strings.ContainsRune("-_.", r) })
	return hasAny(plain, maybeParts) || slices.ContainsFunc(words, func(w string) bool { return slices.Contains(maybeWords, w) })
}

func hasAny(text string, parts []string) bool {
	return slices.ContainsFunc(parts, func(part string) bool { return strings.Contains(text, part) })
}

func cookieWord(header string) string {
	word := "none"
	for _, pair := range strings.FieldsFunc(header, func(r rune) bool { return r == ';' || r == ',' }) {
		name, value, _ := strings.Cut(pair, "=")
		name = withoutAuthor.Replace(hostOnly.ReplaceAllString(strings.ToLower(strings.TrimSpace(name)), ""))
		if name == "" || !isValue(value) || hasAny(name, notASignIn) || startsWith(name, everydayCookies) {
			continue
		}
		session := hasAny(name, sessionCookie) || sessionName.MatchString(name)
		if session && !hasAny(name, visitorCookie) {
			return "cookie"
		}
		// Names that start with _ belong to analytics and ads. The id of a visit, a device or an ad click
		// is no sign-in either: "user_id" could be one, "assessment_id" is not.
		isPlainID := plainID.MatchString(name) && !personID.MatchString(name)
		if session || !(strings.HasPrefix(name, "_") || isPlainID) {
			word = "unsure"
		}
	}
	return word
}

func queryWord(query string) string {
	word := "none"
	for _, pair := range strings.Split(query, "&") {
		name, value, _ := strings.Cut(pair, "=")
		name = strings.ToLower(name)
		if !isValue(value) || hasAny(name, notASignIn) {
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

// isMaybeValue: a long value that was made by a computer, such as a signature, under a name that we don't know.
func isMaybeValue(name, value string) bool {
	if len(value) < 32 || startsWith(name, hostHeaders) {
		return false
	}
	if startsAsJWT.MatchString(value) {
		return true
	}
	words := strings.FieldsFunc(name, func(r rune) bool { return strings.ContainsRune("-_.", r) })
	if slices.ContainsFunc(words, func(w string) bool { return slices.Contains(notAboutWho, w) }) {
		return false
	}
	for _, run := range longRun.FindAllString(uuidValue.ReplaceAllString(value, " "), -1) {
		digits, letters := 0, 0
		for _, c := range run {
			if c >= '0' && c <= '9' {
				digits++
			} else if c >= 'A' && c <= 'Z' || c >= 'a' && c <= 'z' {
				letters++
			}
		}
		if digits >= 4 && letters >= 4 {
			return true
		}
	}
	return false
}

// ObserveSignIn returns the word for these headers and the query part of the address.
func ObserveSignIn(headers map[string]string, query string) string {
	sent := map[string]string{}
	for k, v := range headers {
		if v = strings.TrimSpace(v); isValue(v) {
			sent[strings.ToLower(k)] = v
		}
	}
	scheme, credentials, _ := strings.Cut(strings.ToLower(sent["authorization"]), " ")
	if credentials = strings.TrimSpace(credentials); credentials != "" && !isValue(credentials) {
		delete(sent, "authorization")
	} else if credentials != "" {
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
	for name, value := range sent {
		if isMaybeHeader(name) || isMaybeValue(name, value) {
			return "unsure"
		}
	}
	if byQuery == "unsure" || byCookie == "unsure" {
		return "unsure"
	}
	return "none"
}
