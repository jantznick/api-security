package apiglimpse

import (
	"regexp"
	"strings"
	"sync"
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
	// gizmoId, gizmo_count, isGizmo: likely a field name, whatever a gizmo is. But so is ann_id.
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
	likelyName                   // gizmoId, or ann_id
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
		return likelyName
	}
	return newName
}

const (
	enoughRequests = 5
	halveAt        = 100
	maxPlaces      = 2000
	maxNames       = 50
)

type seenName struct{ count, last int }

type place struct {
	requests, last int
	names          map[string]seenName
}

// fieldMemory knows which unknown names keep coming back in the same place of the same endpoint: a
// field does, a person's name used as a key mostly doesn't. Explained in packages/shared/src/fieldNames.js.
type fieldMemory struct {
	mu       sync.Mutex
	requests int
	places   map[string]*place
}

// lookup answers, for a place in a body and a name there: is this name a field?
type lookup func(where string) func(name string) bool

func noMemory(string) func(string) bool { return func(string) bool { return false } }

// look is called once per request or answer.
func (m *fieldMemory) look(endpoint string) lookup {
	m.mu.Lock()
	defer m.mu.Unlock()
	m.requests++
	request := m.requests
	return func(where string) func(string) bool {
		p := m.visit(endpoint+" "+where, request)
		return func(name string) bool { return m.isField(p, name, request) }
	}
}

func (m *fieldMemory) visit(key string, request int) *place {
	m.mu.Lock()
	defer m.mu.Unlock()
	p := m.places[key]
	if p == nil {
		if m.places == nil || len(m.places) >= maxPlaces {
			m.places = map[string]*place{}
		}
		p = &place{names: map[string]seenName{}}
		m.places[key] = p
	}
	if p.last != request {
		p.last = request
		if p.requests++; p.requests >= halveAt {
			p.requests /= 2
			for name, seen := range p.names {
				if seen.count /= 2; seen.count == 0 {
					delete(p.names, name)
				} else {
					p.names[name] = seen
				}
			}
		}
	}
	return p
}

func (m *fieldMemory) isField(p *place, name string, request int) bool {
	m.mu.Lock()
	defer m.mu.Unlock()
	seen := p.names[name]
	if seen.last != request {
		// Too many different names for one place: this is data. Forget them and start again.
		if seen.count == 0 && len(p.names) >= maxNames {
			p.names = map[string]seenName{}
		}
		seen = seenName{seen.count + 1, request}
		p.names[name] = seen
	}
	return seen.count >= enoughRequests && seen.count*2 >= p.requests
}

// namesToSend keeps data used as field names inside the app; mirrors packages/shared/src/fieldNames.js.
// {"jane": 1, "bob": 2} is data: both become {key}. A name we don't know is only sent when it keeps
// coming back, none of its neighbours is data, and most are ordinary or likely names.
func namesToSend(keys []string, isField func(string) bool) []string {
	count := map[nameKind]int{}
	for _, key := range keys {
		count[kindOfName(key)]++
	}
	isMap := count[dataName] > 0 || count[newName] >= count[ordinaryName]+count[likelyName]
	out := make([]string, len(keys))
	for i, key := range keys {
		kind := kindOfName(key)
		if kind == ordinaryName || kind != dataName && !isMap && isField(key) {
			out[i] = key
		} else {
			out[i] = "{key}"
		}
	}
	return out
}
