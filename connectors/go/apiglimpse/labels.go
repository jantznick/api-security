package apiglimpse

import (
	"regexp"
	"strings"
)

// Labels a caller can fill in freely, only sent in a safe format; mirrors packages/shared/src/labels.js.
var (
	serviceNameRe = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9._/-]{0,63}$`)
	contentTypeRe = regexp.MustCompile(`^(application|audio|font|image|message|model|multipart|text|video)/[a-z][a-z0-9.+_-]{0,79}$`)
	headerNameRe  = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,63}$`)
)

const maxHeaderNames = 60

// More than four digits is an ID, a phone number or a code, not a version.
func fits(re *regexp.Regexp, text string) bool {
	return re.MatchString(text) && len(notDigit.ReplaceAllString(text, "")) <= 4
}

func serviceNameToSend(value string) string {
	if name := strings.TrimSpace(value); fits(serviceNameRe, name) {
		return name
	}
	return ""
}

func contentTypeToSend(value string) string {
	kind := strings.ToLower(strings.TrimSpace(strings.Split(value, ";")[0]))
	if fits(contentTypeRe, kind) {
		return kind
	}
	return ""
}

func headerNamesToSend(names []string) []string {
	out := []string{}
	for _, name := range names {
		if name = strings.ToLower(name); len(out) < maxHeaderNames && fits(headerNameRe, name) {
			out = append(out, name)
		}
	}
	return out
}
