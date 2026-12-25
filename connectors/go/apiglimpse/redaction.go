package apiglimpse

import (
	"math"
	"reflect"
	"regexp"
	"sort"
	"strconv"
	"strings"
)

// EnvelopeVersion is the wire-protocol version shared with @apiglimpse/shared.
const EnvelopeVersion = 1

const (
	maxDepth      = 4
	maxKeys       = 40
	maxArrayItems = 5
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
	reEmail      = regexp.MustCompile(`^[^\s@]+@[^\s@]+\.[^\s@]+$`)
	reJWT        = regexp.MustCompile(`^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+`)
	reSSN        = regexp.MustCompile(`^\d{3}-\d{2}-\d{4}$`)
	reCard       = regexp.MustCompile(`^[\d -]{13,30}$`)
	reCardDigits = regexp.MustCompile(`^[2-6]\d{12,18}$`)
	rePhone      = regexp.MustCompile(`^\+?[\d\s().-]{10,20}$`)
	notDigit     = regexp.MustCompile(`\D`)
)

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

// isCard: 13 to 19 digits that start like a card and pass its check digit.
func isCard(v string) bool {
	if !reCard.MatchString(v) {
		return false
	}
	digits := notDigit.ReplaceAllString(v, "")
	if !reCardDigits.MatchString(digits) {
		return false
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
	return sum%10 == 0
}

func isPhone(v string) bool {
	n := len(notDigit.ReplaceAllString(v, ""))
	return n >= 10 && n <= 15 && rePhone.MatchString(v)
}

// DetectFormat says what kind of sensitive value a string looks like ("" for none), decided
// inside the customer's app.
func DetectFormat(v string) string {
	switch {
	case len(v) <= 320 && reEmail.MatchString(v):
		return "email"
	case reJWT.MatchString(v):
		return "jwt"
	case reSSN.MatchString(v):
		return "ssn"
	case isCard(v):
		return "card"
	case isPhone(v):
		return "phone"
	}
	return ""
}

func typed(name string) map[string]any { return map[string]any{"type": name} }

func shapeString(v string) map[string]any {
	out := typed("string")
	if f := DetectFormat(v); f != "" {
		out["format"] = f
	}
	return out
}

// A bare number is only ever a card: ten digits are more often a timestamp or an id than a phone.
func shapeInteger(digits string) map[string]any {
	out := typed("integer")
	if isCard(digits) {
		out["format"] = "card"
	}
	return out
}

func shapeFloat(v float64) map[string]any {
	if v == math.Trunc(v) && math.Abs(v) < math.MaxInt64 {
		return shapeInteger(strconv.FormatInt(int64(v), 10))
	}
	return typed("number")
}

// ShapeBody describes a decoded JSON body: field names, types and, for sensitive-looking values,
// a format such as "email". The values themselves are never part of the result.
// Mirrors shapeBody in packages/shared; both are tested against fixtures/no-values.json.
// Used alone it has no memory, so every field name we don't know becomes {key}.
func ShapeBody(body any, depth int) map[string]any { return shapeBody(body, noMemory, "", depth) }

func shapeBody(body any, look lookup, where string, depth int) map[string]any {
	if body == nil {
		return typed("null")
	}
	if depth >= maxDepth {
		return typed("truncated")
	}

	switch v := body.(type) {
	case string:
		return shapeString(v)
	case bool:
		return typed("boolean")
	case []any:
		limit := min(len(v), maxArrayItems)
		items := make([]any, 0, limit)
		for _, item := range v[:limit] {
			items = append(items, shapeBody(item, look, where+"[]", depth+1))
		}
		return map[string]any{
			"type":   "array",
			"length": len(v),
			"items":  items,
		}
	case map[string]any:
		keys := make([]string, 0, len(v))
		for k := range v {
			keys = append(keys, k)
		}
		sort.Strings(keys) // so the same body always gives the same 40 keys
		properties := map[string]any{}
		keys = keys[:min(len(keys), maxKeys)]
		names := namesToSend(keys, look(where))
		for i, key := range keys {
			// Maps keyed by an email, a card number or a person: the key is a value too.
			name := names[i]
			if f := DetectFormat(key); f != "" {
				name = "{" + f + "}"
			}
			shape := shapeBody(v[key], look, where+"."+name, depth+1)
			// Several keys can become one {key}: an email among them must not get lost.
			if old, _ := properties[name].(map[string]any); old["format"] == nil || shape["format"] != nil {
				properties[name] = shape
			}
		}
		return map[string]any{
			"type":          "object",
			"properties":    properties,
			"truncatedKeys": len(v) > maxKeys,
		}
	}

	switch rv := reflect.ValueOf(body); {
	case rv.CanInt():
		return shapeInteger(strconv.FormatInt(rv.Int(), 10))
	case rv.CanUint():
		return shapeInteger(strconv.FormatUint(rv.Uint(), 10))
	case rv.CanFloat():
		return shapeFloat(rv.Float())
	}
	return typed("unknown")
}
