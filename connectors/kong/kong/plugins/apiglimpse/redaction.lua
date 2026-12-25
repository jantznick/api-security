-- Turns headers and bodies into names, types and formats inside the gateway: no value from a body
-- ever leaves it (envelope v1, parity with @apiglimpse/shared; fixture no-values.json).
-- The Nginx and Kong copies of this file are identical; CI compares them.
-- Pure Lua — no ngx dependency (unit-testable with stock Lua 5.1+).

local _M = {}

-- redaction_words.lua is next to this file: "redaction_words" for Nginx, "kong.plugins..." for Kong.
local words = require((((...) or "redaction"):gsub("redaction$", "redaction_words")))

local MAX_HEADER_NAMES = 60
local MAX_DEPTH = 12 -- deep enough for JSON:API and GraphQL answers
local MAX_KEYS = 200
-- Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much.
local MAX_NODES = 2000

local SENSITIVE_HEADERS = {
  authorization = true,
  cookie = true,
  ["set-cookie"] = true,
  ["x-api-key"] = true,
  ["x-auth-token"] = true,
  ["proxy-authorization"] = true,
}

function _M.is_sensitive_header(name)
  return SENSITIVE_HEADERS[string.lower(tostring(name or ""))] == true
end

local function set_of(text)
  local set = {}
  for word in text:gmatch("%S+") do
    set[word] = true
  end
  return set
end

-- Labels a caller can fill in freely, only sent when they are on a list. Mirrors
-- packages/shared/src/labels.js; both are tested against fixtures/labels.json.
local METHODS = set_of(words.methods)
local CONTENT_TYPES = set_of(words.content_types)
local HEADER_WORDS = set_of(words.path .. words.field .. words.header)

local function trimmed(value)
  return (tostring(type(value) == "table" and value[1] or value or ""):match("^%s*(.-)%s*$"))
end

function _M.method(value)
  local method = tostring(value or "GET"):upper()
  return METHODS[method] and method or "OTHER"
end

--- "application/json; charset=utf-8" into "application/json"; nil for none, "other" for one we don't know.
function _M.content_type_base(value)
  local text = trimmed(tostring(value or ""):gsub(";.*$", "")):lower()
  if text == "" then
    return nil
  end
  return CONTENT_TYPES[text] and text or "other"
end

--- The name as the customer wrote it in API_SENSOR_CALLERS, nil when it isn't there.
local function caller_name(value, callers)
  local name = trimmed(value):lower()
  for one in tostring(callers or ""):gmatch("[^,]+") do
    if name ~= "" and trimmed(one):lower() == name then
      return trimmed(one)
    end
  end
end

--- Header values for the sample: the content type, credentials as "[REDACTED]" so it is clear they
--- were present, nothing else. Keys are lowercased.
function _M.redact_headers(headers)
  local out = {}
  if type(headers) ~= "table" then
    return out
  end
  for raw_key, raw_val in pairs(headers) do
    local key = string.lower(tostring(raw_key))
    if SENSITIVE_HEADERS[key] then
      out[key] = "[REDACTED]"
    elseif key == "content-type" then
      out[key] = _M.content_type_base(type(raw_val) == "table" and raw_val[1] or raw_val)
    end
  end
  return out
end

-- How card numbers start and how long they are then. Without it 1 in 10 long numbers looks like a card.
local function starts_like_a_card(digits)
  local n, two, three, four = #digits, tonumber(digits:sub(1, 2)), tonumber(digits:sub(1, 3)), tonumber(digits:sub(1, 4))
  if two == 34 or two == 37 then -- American Express
    return n == 15
  end
  if (three >= 300 and three <= 305) or two == 36 or two == 38 or two == 39 then -- Diners
    return n == 14 or n == 16
  end
  if two == 62 then -- UnionPay
    return n >= 16
  end
  return n == 16
    and (digits:sub(1, 1) == "4" -- Visa
      or (two >= 51 and two <= 55) or (four >= 2221 and four <= 2720) -- Mastercard
      or four == 6011 or two == 65 or (three >= 644 and three <= 649) -- Discover
      or (four >= 3528 and four <= 3589)) -- JCB
end

--- "card", or "digits" for another number that is as long: a field with both kinds holds no cards.
local function long_number(v)
  if #v < 13 or #v > 31 or not v:match("^%d[%d %-]+%d$") then
    return nil
  end
  local digits = v:gsub("[ %-]", "")
  if #digits < 14 or #digits > 19 then
    return nil
  end
  local sum = 0
  for i = 1, #digits do
    local d = tonumber(digits:sub(-i, -i)) * (i % 2 == 0 and 2 or 1)
    sum = sum + (d > 9 and d - 9 or d)
  end
  return sum % 10 == 0 and starts_like_a_card(digits) and "card" or "digits"
end

-- Names that say a number is a phone.
local PHONE_WORDS = { "phone", "mobile", "cell", "whatsapp", "fax" }
local function is_phone_name(name)
  name = name:lower()
  for _, word in ipairs(PHONE_WORDS) do
    if name:find(word, 1, true) then
      return true
    end
  end
  for word in name:gmatch("%a+") do
    if word == "tel" or word == "sms" or word == "msisdn" then
      return true
    end
  end
  return false
end

--- +1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so.
local function is_phone(v, name)
  local rest = v:gsub("^%+", "")
  if #rest < 7 or #rest > 20 or not rest:match("^[%d%s().%-]+$") then
    return false
  end
  local _, digits = rest:gsub("%d", "")
  if digits > 15 then
    return false
  end
  if is_phone_name(name) then
    return digits >= 7
  end
  local us = v:gsub("^1[ .%-]", "")
  return (digits >= 10 and v:sub(1, 1) == "+")
    or us:match("^%(%d%d%d%) ?%d%d%d[ .%-]%d%d%d%d$") ~= nil
    or us:match("^%d%d%d[ .%-]%d%d%d[ .%-]%d%d%d%d$") ~= nil
end

-- A mailbox of a company, not of a person (RFC 2142 and the usual others).
local OFFICE_MAIL = set_of(
  "info contact hello help support sales marketing office team service billing press jobs privacy legal security "
    .. "abuse admin postmaster webmaster feedback noreply no-reply donotreply do-not-reply do-notreply donot-reply"
)

--- Hidden before it got here: ***-**-1234, xxxx.
local function is_masked(v)
  if #v > 120 then
    return false
  end
  local plain = v:gsub("\226\128\162", "*"):gsub("\226\151\143", "*") -- the two round bullets
  for shown = 0, math.min(4, #plain) do
    local head, tail = plain:sub(1, #plain - shown), plain:sub(#plain - shown + 1)
    local _, stars = head:gsub("[*xX.]", "")
    if #plain <= 40 and stars >= 3 and head:match("^[%s().*xX%-]+$") and tail:match("^%w*$") then
      return true
    end
  end
  return false
end

local function is_ssn(v)
  local area, group, serial = v:match("^(%d%d%d)%-(%d%d)%-(%d%d%d%d)$")
  return area and area ~= "000" and area ~= "666" and area:sub(1, 1) ~= "9" and group ~= "00" and serial ~= "0000"
end

--- What kind of value a string looks like, or nil: email, jwt, ssn, card, phone; "masked" and "empty"
--- for nothing to protect; "digits" for a long number that is no card.
--- name: of its field. A bare number is only a phone when the name says so.
function _M.detect_format(v, name)
  if v == "" then
    return "empty"
  end
  if is_masked(v) then
    return "masked"
  end
  if #v <= 320 and v:match("^[^%s@]+@[^%s@]+%.[^%s@]+$") and not OFFICE_MAIL[v:match("^[^@]+"):lower()] then
    return "email"
  end
  local token = v:gsub("^Bearer%s+", "")
  if token:match("^eyJ[%w_%-]+%.[%w_%-]+%.[%w_%-]+") then
    return "jwt"
  end
  if is_ssn(v) then
    return "ssn"
  end
  return is_phone(v, name or "") and "phone" or long_number(v)
end

local function is_sensitive(format)
  return format ~= nil and format ~= "empty" and format ~= "masked" and format ~= "digits"
end

--- "city-store" into { "city", "store" }; separators is a character class.
local function split(text, separators)
  local parts = {}
  for part in (text .. "-"):gmatch("(.-)" .. separators) do
    parts[#parts + 1] = part
  end
  return parts
end

local function hump(text)
  return (text:gsub("(%l)(%u)", "%1_%2"):lower())
end

-- What leaves the gateway for a path, never the path itself. Mirrors packages/shared/src/paths.js;
-- both are tested against fixtures/paths.json.
local PATH_WORDS = set_of(words.path)

local function clean_segment(raw, previous)
  local segment = raw:gsub(";.*$", ""):gsub("%%(%x%x)", function(hex)
    return string.char(tonumber(hex, 16))
  end)
  if segment == "" then
    return nil
  end
  if segment:match("^%d+$") then
    return "{id}"
  end
  if #segment == 36 and segment:gsub("%x", "0") == "00000000-0000-0000-0000-000000000000" then
    return "{uuid}"
  end
  if segment:find("@", 1, true) then
    return "{email}"
  end
  local parts = split(hump(segment), "[-_.]")
  for _, part in ipairs(parts) do
    if part ~= "" and not PATH_WORDS[part] and not part:match("^v%d%d?%d?$") then
      return "{value}"
    end
  end
  -- After a collection comes one of its items: in /shops/city-store the second part is a name.
  if not segment:match("%a") or (#parts > 1 and previous:lower():match("s$")) then
    return "{value}"
  end
  return segment
end

--- Only ordinary words stay: /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}.
--- known: optional set of parts that come from the gateway's own setup.
function _M.clean_path(path, known)
  local out = {}
  for segment in tostring(path or ""):gsub("[?#].*$", ""):gmatch("[^/]+") do
    out[#out + 1] = known and known[segment] and segment or clean_segment(segment, out[#out] or "")
  end
  return "/" .. table.concat(out, "/")
end

-- Data used as a field name must not leave the gateway. Mirrors packages/shared/src/fieldNames.js,
-- where the rule is explained; both are tested against fixtures/field-names.json.
local FIELD_WORDS = set_of(words.path .. words.field)
-- gizmoId, gizmo_count, isGizmo: likely a field name, whatever a gizmo is. But so is ann_id.
local ENDINGS = set_of("id ids at by on code count type date time url uri key ref number no name amount total status flag enabled index size")
local BEGINNINGS = set_of("is has can num min max total")

local function kind_of(key)
  local parts = split(hump((key:gsub("^[$@_]+", ""))), "[-_.:/ ]")
  if #key > 40 then
    return "data"
  end
  local known = true
  for _, part in ipairs(parts) do
    known = known and (FIELD_WORDS[part] or FIELD_WORDS[(part:gsub("%d%d?$", ""))])
  end
  if known then
    return "ordinary"
  end
  if not key:match("^[$@_]*%a[%w_]*$") then
    return "data"
  end
  local rest = key:lower():gsub("sha%d%d%d%d?", ""):gsub("iso%d%d%d%d?", ""):gsub("[reh]s%d%d%d%d?", "")
  local groups, digits = 0, 0
  for group in rest:gmatch("%d+") do
    groups, digits = groups + 1, digits + #group
  end
  if groups > 1 or digits > 2 then
    return "data"
  end
  return #parts > 1 and (ENDINGS[parts[#parts]] or BEGINNINGS[parts[1]]) and "likely" or "new"
end

-- Which unknown names keep coming back in the same place of the same endpoint: a field does, a
-- person's name used as a key mostly doesn't. Explained in packages/shared/src/fieldNames.js.
-- Each worker process learns for itself.
local ENOUGH, HALVE_AT, MAX_PLACES, MAX_NAMES = 5, 100, 2000, 50
local places, place_count, request_count = {}, 0, 0

local function visit(key, request)
  local place = places[key]
  if not place then
    if place_count >= MAX_PLACES then
      places, place_count = {}, 0
    end
    place = { requests = 0, last = 0, names = {}, size = 0 }
    places[key], place_count = place, place_count + 1
  end
  if place.last ~= request then
    place.last, place.requests = request, place.requests + 1
    if place.requests >= HALVE_AT then
      place.requests = math.floor(place.requests / 2)
      for name, seen in pairs(place.names) do
        seen.count = math.floor(seen.count / 2)
        if seen.count == 0 then
          place.names[name], place.size = nil, place.size - 1
        end
      end
    end
  end
  return place
end

--- Call once per request or answer; gives a function (place in the body) -> (name) -> is it a field?
function _M.look(endpoint)
  request_count = request_count + 1
  local request = request_count
  return function(where)
    local place = visit(endpoint .. " " .. where, request)
    return function(name)
      local seen = place.names[name]
      if not seen then
        if place.size >= MAX_NAMES then -- too many different names: this is data, start again
          place.names, place.size = {}, 0
        end
        seen = { count = 0, last = 0 }
        place.names[name], place.size = seen, place.size + 1
      end
      if seen.last ~= request then
        seen.count, seen.last = seen.count + 1, request
      end
      return seen.count >= ENOUGH and seen.count * 2 >= place.requests
    end
  end
end

local function no_memory()
  return function()
    return false
  end
end

--- {"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know is only sent
--- when it keeps coming back, none of its neighbours is data, and most are ordinary or likely names.
local function names_to_send(keys, is_field)
  local kinds, count = {}, { ordinary = 0, likely = 0, new = 0, data = 0 }
  for i, key in ipairs(keys) do
    kinds[i] = kind_of(key)
    count[kinds[i]] = count[kinds[i]] + 1
  end
  local is_map = count.data > 0 or count.new >= count.ordinary + count.likely
  local out = {}
  for i, key in ipairs(keys) do
    local send = kinds[i] == "ordinary" or (kinds[i] ~= "data" and not is_map and is_field(key))
    out[i] = send and key or "{key}"
  end
  return out
end

local function is_integer(n)
  return n == math.floor(n) and n > -math.huge and n < math.huge
end

--- The same email or phone, also when it is written another way.
local function plain(value)
  local text = value:match("^%s*(.-)%s*$"):lower()
  local digits = text:gsub("%D", "")
  return #digits >= 10 and text:match("^%+?[%d%s().%-]+$") and digits:sub(-10) or text
end

--- A text or a whole number, as text.
local function text_of(value)
  if type(value) == "string" then
    return value
  end
  return type(value) == "number" and is_integer(value) and string.format("%.0f", value) or nil
end

--- Every text and long number in a request body, to recognize it in the answer. Stays in memory for
--- one request.
function _M.values_in(body, found, depth)
  found, depth = found or { n = 0, set = {} }, depth or 0
  if found.n >= 200 or depth > MAX_DEPTH then
    return found
  end
  local text = text_of(body)
  if text then
    if #text:match("^%s*(.-)%s*$") >= 5 then
      found.n, found.set[plain(text)] = found.n + 1, true
    end
  elseif type(body) == "table" then
    for _, one in pairs(body) do
      _M.values_in(one, found, depth + 1)
    end
  end
  return found
end

local function is_list(t)
  for i = 1, #t do
    if t[i] == nil then
      return false
    end
  end
  return #t > 0 -- an empty table is treated as an object
end

--- Describe a decoded JSON value: field names, types and, for sensitive-looking values, a format.
--- look: see _M.look. Without it every field name we don't know becomes {key}.
--- sent: values_in(request body). What the caller sent and gets back is marked, because it tells them
--- nothing new.
function _M.shape_body(body, look, sent)
  look = look or no_memory
  local left = MAX_NODES
  local describe -- gives the shape, and the same as text to compare it

  local function scalar(kind, text, name)
    local format, back = _M.detect_format(text, name), sent and sent.set[plain(text)] or nil
    return { type = kind, format = format, sent = back }, kind .. (format or "") .. (back and "+" or "")
  end
  local function typed(kind)
    return { type = kind }, kind
  end

  local function describe_list(list, name, where, depth)
    -- Every row counts, but rows that look the same are described once.
    local items, seen, all = {}, {}, {}
    for _, item in ipairs(list) do
      if left <= 0 then
        break
      end
      local shape, text = describe(item, name, where .. "[]", depth + 1)
      if not seen[text] then
        seen[text], items[#items + 1], all[#all + 1] = true, shape, text
      end
    end
    return { type = "array", length = #list, items = items }, #list .. "[" .. table.concat(all, ",") .. "]"
  end

  local function describe_object(object, where, depth)
    local keys = {}
    for k in pairs(object) do
      if type(k) == "string" then
        keys[#keys + 1] = k
      end
    end
    table.sort(keys)
    local truncated = #keys > MAX_KEYS
    for i = MAX_KEYS + 1, #keys do
      keys[i] = nil
    end
    local properties, all = {}, {}
    local names = names_to_send(keys, look(where))
    for i, key in ipairs(keys) do
      -- Maps keyed by an email, a card number or a person: the key is a value too.
      local format = _M.detect_format(key)
      local shown = is_sensitive(format) and "{" .. format .. "}" or names[i]
      local shape, text = describe(object[key], key, where .. "." .. shown, depth + 1)
      all[#all + 1] = shown .. ":" .. text
      -- Several keys can become one {key}: an email among them must not get lost.
      if not (properties[shown] and is_sensitive(properties[shown].format)) or is_sensitive(shape.format) then
        properties[shown] = shape
      end
    end
    return { type = "object", properties = properties, truncatedKeys = truncated }, "{" .. table.concat(all, ",") .. "}"
  end

  describe = function(value, name, where, depth)
    left = left - 1
    if value == nil or type(value) == "userdata" then -- cjson.null
      return typed("null")
    end
    if left < 0 then
      return typed("truncated")
    end
    local text = text_of(value)
    if text then
      return scalar(type(value) == "string" and "string" or "integer", text, name)
    end
    if type(value) == "number" or type(value) == "boolean" then
      return typed(type(value))
    end
    if type(value) ~= "table" then
      return typed("unknown")
    end
    if depth >= MAX_DEPTH then
      return typed("truncated")
    end
    if is_list(value) then
      return describe_list(value, name, where, depth)
    end
    return describe_object(value, where, depth)
  end

  return (describe(body, "", "", 0))
end

local function is_header_name(name)
  for word in (name .. "-"):gmatch("([^-_]*)[-_]") do
    if not HEADER_WORDS[word] then
      return false
    end
  end
  return true
end

function _M.header_names(headers)
  local names = {}
  for raw_key in pairs(type(headers) == "table" and headers or {}) do
    local name = string.lower(tostring(raw_key))
    if #names < MAX_HEADER_NAMES and is_header_name(name) then
      names[#names + 1] = name
    end
  end
  table.sort(names)
  return names
end

-- How the caller of one request signed in, as one word. Only the word is ever sent.
-- Mirrors packages/shared/src/signIn.js, where the words are explained; both are tested against
-- fixtures/sign-in.json.
local API_KEY_HEADERS = { "x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token" }
local API_KEY_SCHEMES = { apikey = true, ["api-key"] = true, token = true }
local API_KEY_QUERY = { api_key = true, ["api-key"] = true, apikey = true, access_token = true }
local UNSURE_QUERY = { key = true, token = true, auth = true, jwt = true, sig = true, signature = true }
-- Whole words in a header name, so x-design-version is not a signature.
local MAYBE_WORDS = set_of(
  "sign signed signature key apikey jwt user userid username cert certificate principal license licence credential "
    .. "credentials identity sid"
)
-- Also as a part of a word: x-authtoken, x-sessionid.
local MAYBE_PARTS = { "token", "auth", "session", "secret", "passw", "init-data", "dpop" }
-- Added by hosts to every request.
local HOST_HEADERS = { "x-vercel-", "sec-" }
-- Words in names of headers that are often long, but say nothing about who is calling.
local NOT_ABOUT_WHO = set_of(
  "accept agent ua trace traceparent tracestate traceid baggage span b3 request correlation id etag "
    .. "match range referer origin url uri path host forwarded via version build content digest tree action "
    .. "rsc cookie sentry newrelic datadog fingerprint device client"
)
-- What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty.
local NO_VALUE = set_of("null undefined none nil false nan [object og==")
-- Sent by browsers and libraries whether or not anyone is signed in.
local NOT_A_SIGN_IN = {
  "csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url", "user-agent",
}
local EVERYDAY_COOKIES = {
  "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
  "mp_", "amp_", "ph_", "intercom", "hubspot", "messagesutk", "optanon", "cookie", "consent", "theme", "lang",
  "locale", "i18n",
}
local SESSION_COOKIE = { "session", "sessid", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies" }
local VISITOR_COOKIE = { "anon", "guest", "visitor" }

local function has(text, parts)
  for _, part in ipairs(parts) do
    if text:find(part, 1, true) then
      return true
    end
  end
  return false
end

local function starts(text, parts)
  for _, part in ipairs(parts) do
    if text:sub(1, #part) == part then
      return true
    end
  end
  return false
end

local function is_value(text)
  local first = text:lower():match("%S+")
  return first ~= nil and not NO_VALUE[first]
end

--- An author is not a sign-in, and "unauth" says there is none. "authorized" stays.
local function without_author(name)
  return (name:gsub("authoriz", "authz"):gsub("author", ""):gsub("unauth", ""))
end

local PERSON = { "user", "account", "acct", "member", "customer", "client", "login", "emp", "person", "uid" }
--- An id of a visit, a device or an ad click. "user_id" could be a sign-in, "assessment_id" is not.
local function is_plain_id(name)
  return name:match("[._-]id$") and not has(name, PERSON)
end

local function is_maybe_header(name)
  if has(name, NOT_A_SIGN_IN) or starts(name, HOST_HEADERS) then
    return false
  end
  name = without_author(name)
  if has(name, MAYBE_PARTS) then
    return true
  end
  for word in name:gmatch("[^-_.]+") do
    if MAYBE_WORDS[word] then
      return true
    end
  end
  return false
end

--- A long value that was made by a computer, such as a signature, under a name that we don't know.
local HEX4 = "%x%x%x%x"
local UUID = HEX4 .. HEX4 .. "%-" .. HEX4 .. "%-" .. HEX4 .. "%-" .. HEX4 .. "%-" .. HEX4 .. HEX4 .. HEX4
local function is_maybe_value(name, value)
  if #value < 32 or starts(name, HOST_HEADERS) then
    return false
  end
  if value:match("^eyJ[%w_-]+%.[%w_-]+%.") then
    return true
  end
  for word in name:gmatch("[^-_.]+") do
    if NOT_ABOUT_WHO[word] then
      return false
    end
  end
  for run in value:gsub(UUID, " "):gmatch("[%w+/_-]+") do
    if #run >= 32 and select(2, run:gsub("%d", "")) >= 4 and select(2, run:gsub("%a", "")) >= 4 then
      return true
    end
  end
  return false
end

local function cookie_word(header)
  local word = "none"
  for pair in header:gmatch("[^;,]+") do
    local name, value = pair:match("^%s*([^=]-)%s*=%s*(.-)%s*$")
    name = without_author((name or ""):lower():gsub("^__host%-", ""):gsub("^__secure%-", ""))
    if name ~= "" and is_value(value) and not has(name, NOT_A_SIGN_IN) and not starts(name, EVERYDAY_COOKIES) then
      local session = has(name, SESSION_COOKIE) or name:match("^sess") or name:match("[._-]sess")
        or name == "sid" or name:match("[._-]sid$")
      if session and not has(name, VISITOR_COOKIE) then
        return "cookie"
      end
      -- Names that start with _ belong to analytics and ads.
      if session or not (name:sub(1, 1) == "_" or is_plain_id(name)) then
        word = "unsure"
      end
    end
  end
  return word
end

local function query_word(query)
  local word = "none"
  for pair in query:gmatch("[^&]+") do
    local name, value = pair:match("^([^=]+)=(.+)$")
    name = (name or ""):lower()
    if name ~= "" and is_value(value) and not has(name, NOT_A_SIGN_IN) then
      if API_KEY_QUERY[name] then
        return "api_key"
      end
      if UNSURE_QUERY[name] or name:match("signature$") or name:match("token$") then
        word = "unsure"
      end
    end
  end
  return word
end

--- query: the part of the address after "?". user: the gateway itself signed someone in.
function _M.observe_sign_in(headers, query, user)
  local sent = {}
  for name, value in pairs(headers or {}) do
    if type(value) == "table" then
      value = table.concat(value, "; ")
    end
    value = tostring(value)
    if is_value(value) then
      sent[tostring(name):lower()] = value
    end
  end

  local scheme, credentials = (sent.authorization or ""):lower():match("^%s*(%S+)%s+(%S.*)$")
  if scheme and not is_value(credentials) then
    scheme, sent.authorization = nil, nil
  end
  if scheme == "bearer" or scheme == "basic" then
    return scheme
  end
  if scheme and API_KEY_SCHEMES[scheme] then
    return "api_key"
  end
  for _, name in ipairs(API_KEY_HEADERS) do
    if sent[name] then
      return "api_key"
    end
  end
  local by_query = query_word(tostring(query or ""))
  if by_query == "api_key" then
    return by_query
  end
  local by_cookie = cookie_word(sent.cookie or "")
  if by_cookie == "cookie" then
    return by_cookie
  end
  if user then
    return "user"
  end
  for name, value in pairs(sent) do
    if is_maybe_header(name) or is_maybe_value(name, value) then
      return "unsure"
    end
  end
  return (by_query == "unsure" or by_cookie == "unsure") and "unsure" or "none"
end

function _M.classify_user_agent(ua)
  local s = string.lower(tostring(ua or ""))
  if s == "" then
    return "unknown"
  end
  if s:find("curl/", 1, true) or s == "curl" then
    return "curl"
  end
  if s:find("mozilla/", 1, true)
    or s:find("chrome/", 1, true)
    or s:find("safari/", 1, true)
    or s:find("firefox/", 1, true)
    or s:find("edg/", 1, true)
  then
    return "browser"
  end
  if s:find("axios", 1, true)
    or s:find("node-fetch", 1, true)
    or s:find("go-http", 1, true)
    or s:find("python-requests", 1, true)
    or s:find("okhttp", 1, true)
    or s:find("java/", 1, true)
    or s:find("apiglimpse", 1, true)
  then
    return "sdk"
  end
  return "unknown"
end

--- Resolve caller identity (mirrors @apiglimpse/shared resolveCallerHints).
--- callers: names the customer listed, "web,billing-api".
function _M.resolve_caller(headers, callers)
  local h = headers or {}
  local explicit = caller_name(h["x-service-name"] or h["X-Service-Name"], callers)
  local ua = h["user-agent"] or h["User-Agent"] or ""
  local ua_family = _M.classify_user_agent(ua)
  if explicit then
    return {
      key = "svc:" .. string.lower(explicit),
      label = explicit,
      serviceName = explicit,
      userAgentFamily = ua_family,
    }
  end
  return {
    key = "ua:" .. ua_family,
    label = "ua:" .. ua_family,
    serviceName = nil,
    userAgentFamily = ua_family,
  }
end

_M.MAX_DEPTH = MAX_DEPTH
_M.MAX_KEYS = MAX_KEYS
_M.SENSITIVE_HEADERS = SENSITIVE_HEADERS

return _M
