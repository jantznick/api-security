package apiglimpse

import (
	"encoding/json"
	"math"
	"reflect"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"unicode/utf8"
)

// EnvelopeVersion is the wire-protocol version shared with @apiglimpse/shared.
const EnvelopeVersion = 1

const (
	// Deep enough for JSON:API and GraphQL answers.
	maxDepth = 12
	maxKeys  = 200
	// Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much.
	maxNodes = 2000
)

// SensitiveHeaderNames carry credentials: their values never leave the app, names do.
var SensitiveHeaderNames = map[string]struct{}{
	"authorization":       {},
	"cookie":              {},
	"set-cookie":          {},
	"x-api-key":           {},
	"x-auth-token":        {},
	"proxy-authorization": {},
}

var (
	reEmail = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	// A mailbox of a company, not of a person (RFC 2142 and the usual others).
	reOfficeMail = regexp.MustCompile(`(?i)^(info|contact|hello|help|support|sales|marketing|office|team|service|billing|press|jobs|privacy|legal|security|abuse|admin|postmaster|webmaster|feedback|no-?reply|do-?not-?reply)@`)
	reJWT        = regexp.MustCompile(`^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`)
	reSSN        = regexp.MustCompile(`^\d{3}-\d{2}-\d{4}$`)
	// Hidden before it got here: ***-**-1234, xxxx.
	reMasked     = regexp.MustCompile(`^(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}$`)
	reLongNumber = regexp.MustCompile(`^\d[\d -]{11,29}\d$`)
	rePhone      = regexp.MustCompile(`^\+?[\d\s().-]{7,20}$`)
	reUSPhone    = regexp.MustCompile(`^(1[ .-])?(\(\d{3}\) ?|\d{3}[ .-])\d{3}[ .-]\d{4}$`)
	// Names that say a number is a phone.
	rePhoneName = regexp.MustCompile(`(?i)phone|mobile|cell|whatsapp|fax|(^|[^a-z])(tel|sms|msisdn)([^a-z]|$)`)
	rePlain     = regexp.MustCompile(`^\+?[\d\s().-]+$`)
	notDigit    = regexp.MustCompile(`\D`)
)

// How card numbers start, and how long they are then. Without this 1 in 10 long numbers looks like a card.
var cards = []struct {
	start   *regexp.Regexp
	lengths []int
}{
	{regexp.MustCompile(`^4`), []int{16}},                                            // Visa
	{regexp.MustCompile(`^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)`), []int{16}}, // Mastercard
	{regexp.MustCompile(`^3[47]`), []int{15}},                                        // American Express
	{regexp.MustCompile(`^(6011|65|64[4-9])`), []int{16}},                            // Discover
	{regexp.MustCompile(`^(30[0-5]|36|3[89])`), []int{14, 16}},                       // Diners
	{regexp.MustCompile(`^35(2[89]|[3-8])`), []int{16}},                              // JCB
	{regexp.MustCompile(`^62`), []int{16, 17, 18, 19}},                               // UnionPay
}

// RedactHeaders keeps the content type and credentials as "[REDACTED]", so it is clear they
// were there. Every other header is only a name in HeaderNames. Keys are lowercased.
func RedactHeaders(headers map[string]string) map[string]string {
	out := map[string]string{}
	for rawKey, val := range headers {
		key := strings.ToLower(rawKey)
		if _, sens := SensitiveHeaderNames[key]; sens {
			out[key] = "[REDACTED]"
		} else if key == "content-type" {
			if kind := contentTypeToSend(val); kind != "" {
				out[key] = kind
			}
		}
	}
	return out
}

// longNumber: "card", or "digits" for another number that is as long. A field with both kinds holds
// no cards.
func longNumber(v string) string {
	if !reLongNumber.MatchString(v) {
		return ""
	}
	digits := notDigit.ReplaceAllString(v, "")
	if len(digits) < 14 || len(digits) > 19 {
		return ""
	}
	known := false
	for _, card := range cards {
		known = known || (slices.Contains(card.lengths, len(digits)) && card.start.MatchString(digits))
	}
	sum := 0
	for i := range digits {
		d := int(digits[len(digits)-1-i] - '0')
		if i%2 == 1 {
			d *= 2
		}
		if d > 9 {
			d -= 9
		}
		sum += d
	}
	if known && sum%10 == 0 {
		return "card"
	}
	return "digits"
}

// isPhone: +1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so.
func isPhone(v, name string) bool {
	if !rePhone.MatchString(v) {
		return false
	}
	n := len(notDigit.ReplaceAllString(v, ""))
	if n > 15 {
		return false
	}
	if rePhoneName.MatchString(name) {
		return n >= 7
	}
	return (n >= 10 && v[0] == '+') || reUSPhone.MatchString(v)
}

// isSSN leaves out numbers that were never given out.
func isSSN(v string) bool {
	return reSSN.MatchString(v) && v[0] != '9' && v[:3] != "000" && v[:3] != "666" && v[4:6] != "00" && v[7:] != "0000"
}

// DetectFormat says what kind of value a string looks like ("" for none), decided inside the
// customer's app: email, jwt, ssn, card, phone; "masked" and "empty" for nothing to protect;
// "digits" for a long number that is no card.
func DetectFormat(v string) string { return detectFormat(v, "") }

// detectFormat also takes the name of the field: a bare number is only a phone when the name says so.
func detectFormat(v, name string) string {
	switch {
	case v == "":
		return "empty"
	case utf8.RuneCountInString(v) <= 40 && reMasked.MatchString(v):
		return "masked"
	case len(v) <= 320 && reEmail.MatchString(v) && !reOfficeMail.MatchString(v):
		return "email"
	case reJWT.MatchString(v):
		return "jwt"
	case isSSN(v):
		return "ssn"
	case isPhone(v, name):
		return "phone"
	}
	return longNumber(v)
}

func isSensitive(format any) bool {
	return format != nil && format != "" && format != "empty" && format != "masked" && format != "digits"
}

func typed(name string) map[string]any { return map[string]any{"type": name} }

// digitsOf: an integer as text, or "" for anything else.
func digitsOf(value any) string {
	switch rv := reflect.ValueOf(value); {
	case rv.CanInt():
		return strconv.FormatInt(rv.Int(), 10)
	case rv.CanUint():
		return strconv.FormatUint(rv.Uint(), 10)
	case rv.CanFloat():
		if f := rv.Float(); f == math.Trunc(f) && math.Abs(f) < math.MaxInt64 {
			return strconv.FormatInt(int64(f), 10)
		}
	}
	return ""
}

// plain is the same email or phone, also when it is written another way.
func plain(value string) string {
	text := strings.ToLower(strings.TrimSpace(value))
	if digits := notDigit.ReplaceAllString(text, ""); len(digits) >= 10 && rePlain.MatchString(text) {
		return digits[len(digits)-10:]
	}
	return text
}

// valuesIn collects every text and long number in a request body, to recognize it in the answer.
// It stays in memory for one request.
func valuesIn(body any, found map[string]bool, depth int) map[string]bool {
	if found == nil {
		found = map[string]bool{}
	}
	if len(found) >= 200 || depth > maxDepth {
		return found
	}
	switch v := body.(type) {
	case []any:
		for _, one := range v[:min(len(v), maxKeys)] {
			valuesIn(one, found, depth+1)
		}
	case map[string]any:
		for _, one := range v {
			valuesIn(one, found, depth+1)
		}
	default:
		text, ok := body.(string)
		if !ok {
			text = digitsOf(body)
		}
		if len(strings.TrimSpace(text)) >= 5 {
			found[plain(text)] = true
		}
	}
	return found
}

// ShapeBody describes a decoded JSON body: field names, types and, for sensitive-looking values,
// a format such as "email". The values themselves are never part of the result.
// Mirrors shapeBody in packages/shared; both are tested against fixtures/no-values.json.
// Used alone it has no memory, so every field name we don't know becomes {key}.
func ShapeBody(body any, depth int) map[string]any {
	s := shaper{look: noMemory, left: maxNodes}
	return s.describe(body, "", "", depth)
}

// shapeBody: sent is valuesIn(request body). What the caller sent and gets back is marked, because
// it tells them nothing new.
func shapeBody(body any, look lookup, sent map[string]bool) map[string]any {
	s := shaper{look: look, sent: sent, left: maxNodes}
	return s.describe(body, "", "", 0)
}

type shaper struct {
	look lookup
	sent map[string]bool
	left int
}

func (s *shaper) scalar(kind, value, name string) map[string]any {
	out := typed(kind)
	if f := detectFormat(value, name); f != "" {
		out["format"] = f
	}
	if len(s.sent) > 0 && s.sent[plain(value)] {
		out["sent"] = true
	}
	return out
}

func (s *shaper) describe(body any, name, where string, depth int) map[string]any {
	s.left--
	if body == nil {
		return typed("null")
	}
	if s.left < 0 {
		return typed("truncated")
	}

	switch v := body.(type) {
	case string:
		return s.scalar("string", v, name)
	case bool:
		return typed("boolean")
	case []any:
		if depth >= maxDepth {
			return typed("truncated")
		}
		// Every row counts, but rows that look the same are described once.
		items, seen := []any{}, map[string]bool{}
		for _, item := range v {
			if s.left <= 0 {
				break
			}
			shape := s.describe(item, name, where+"[]", depth+1)
			if key, err := json.Marshal(shape); err == nil && !seen[string(key)] {
				seen[string(key)] = true
				items = append(items, shape)
			}
		}
		return map[string]any{"type": "array", "length": len(v), "items": items}
	case map[string]any:
		if depth >= maxDepth {
			return typed("truncated")
		}
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		sort.Strings(keys) // so the same body always gives the same keys
		properties := map[string]any{}
		keys = keys[:min(len(keys), maxKeys)]
		names := namesToSend(keys, s.look(where))
		for i, key := range keys {
			// Maps keyed by an email, a card number or a person: the key is a value too.
			shown := names[i]
			if f := DetectFormat(key); isSensitive(f) {
				shown = "{" + f + "}"
			}
			shape := s.describe(v[key], key, where+"."+shown, depth+1)
			// Several keys can become one {key}: an email among them must not get lost.
			if old, _ := properties[shown].(map[string]any); !isSensitive(old["format"]) || isSensitive(shape["format"]) {
				properties[shown] = shape
			}
		}
		return map[string]any{
			"type":          "object",
			"properties":    properties,
			"truncatedKeys": len(v) > maxKeys,
		}
	}

	if digits := digitsOf(body); digits != "" {
		return s.scalar("integer", digits, name)
	}
	if reflect.ValueOf(body).CanFloat() {
		return typed("number")
	}
	return typed("unknown")
}
