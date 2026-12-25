package apiglimpse

import (
	"regexp"
	"strings"
)

func setOf(words string) map[string]bool {
	set := map[string]bool{}
	for _, word := range strings.Fields(words) {
		set[word] = true
	}
	return set
}

var (
	fieldSet = setOf(pathWords + fieldWords)
	// gizmoId, gizmo_count, isGizmo: a field name, whatever a gizmo is.
	fieldEndings    = setOf("id ids at by on code count type date time url uri key ref number no name amount total status flag enabled index size")
	fieldBeginnings = setOf("is has can num min max total")
	sigilRe         = regexp.MustCompile(`^[$@_]+`)
	partRe          = regexp.MustCompile(`[-_.:/ ]`)
	lastDigitsRe    = regexp.MustCompile(`[0-9]{1,2}$`)
	identifierRe    = regexp.MustCompile(`^[$@_]*[A-Za-z][A-Za-z0-9_]*$`)
	numberWordRe    = regexp.MustCompile(`(?i)(sha|iso|[reh]s)[0-9]{3,4}`)
	digitGroupRe    = regexp.MustCompile(`[0-9]+`)
)

type nameKind int

const (
	ordinaryName nameKind = iota // made of common words
	newName                      // a field name we don't know, or a name such as "jane"
	dataName                     // can't be a field name: codes, dates, slugs, other alphabets
)

func kindOfName(key string) nameKind {
	parts := partRe.Split(strings.ToLower(humpRe.ReplaceAllString(sigilRe.ReplaceAllString(key, ""), "${1}_$2")), -1)
	known := true
	for _, part := range parts {
		known = known && (fieldSet[part] || fieldSet[lastDigitsRe.ReplaceAllString(part, "")])
	}
	if len([]rune(key)) > 40 {
		return dataName
	}
	if known {
		return ordinaryName
	}
	digits := digitGroupRe.FindAllString(numberWordRe.ReplaceAllString(key, ""), -1)
	if !identifierRe.MatchString(key) || len(digits) > 1 || len(strings.Join(digits, "")) > 2 {
		return dataName
	}
	if len(parts) > 1 && (fieldEndings[parts[len(parts)-1]] || fieldBeginnings[parts[0]]) {
		return ordinaryName
	}
	return newName
}

// namesToSend keeps data used as field names inside the app; mirrors packages/shared/src/fieldNames.js.
// {"jane": 1, "bob": 2} is data: both become {key}. A name we don't know stays only when most of its
// neighbours are ordinary field names and none of them is data.
func namesToSend(keys []string) []string {
	count := map[nameKind]int{}
	for _, key := range keys {
		count[kindOfName(key)]++
	}
	isMap := count[dataName] > 0 || count[newName] >= count[ordinaryName]
	out := make([]string, len(keys))
	for i, key := range keys {
		kind := kindOfName(key)
		if out[i] = key; kind == dataName || kind == newName && isMap {
			out[i] = "{key}"
		}
	}
	return out
}
