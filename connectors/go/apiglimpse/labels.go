package apiglimpse

import "strings"

// Labels a caller can fill in freely, only sent when they are on a list; mirrors packages/shared/src/labels.js.
var (
	methodSet      = setOf(methodList)
	contentTypeSet = setOf(contentTypeList)
	headerWordSet  = setOf(pathWords + fieldWords + headerWords)
)

const maxHeaderNames = 60

func methodToSend(value string) string {
	method := strings.ToUpper(value)
	switch {
	case method == "":
		return "GET"
	case methodSet[method]:
		return method
	}
	return "OTHER"
}

// contentTypeToSend gives "" for none and "other" for one we don't know.
func contentTypeToSend(value string) string {
	kind := strings.ToLower(strings.TrimSpace(strings.Split(value, ";")[0]))
	if kind == "" || contentTypeSet[kind] {
		return kind
	}
	return "other"
}

func headerNamesToSend(names []string) []string {
	out := []string{}
	for _, name := range names {
		if name = strings.ToLower(name); len(out) < maxHeaderNames && isHeaderName(name) {
			out = append(out, name)
		}
	}
	return out
}

func isHeaderName(name string) bool {
	for _, word := range strings.Split(strings.ReplaceAll(name, "_", "-"), "-") {
		if !headerWordSet[word] {
			return false
		}
	}
	return true
}

// callerNameToSend gives the name as the customer wrote it in API_SENSOR_CALLERS, "" when it isn't there.
func callerNameToSend(value, callers string) string {
	name := strings.TrimSpace(value)
	for _, one := range strings.Split(callers, ",") {
		if one = strings.TrimSpace(one); name != "" && strings.EqualFold(one, name) {
			return one
		}
	}
	return ""
}
