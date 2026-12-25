-- Turns headers and bodies into names, types and formats inside the gateway: no value from a body
-- ever leaves it (envelope v1, parity with @apiglimpse/shared; fixture no-values.json).
-- The Nginx and Kong copies of this file are identical; CI compares them.
-- Pure Lua — no ngx dependency (unit-testable with stock Lua 5.1+).

local _M = {}

-- redaction_words.lua is next to this file: "redaction_words" for Nginx, "kong.plugins..." for Kong.
local words = require((((...) or "redaction"):gsub("redaction$", "redaction_words")))

local MAX_HEADER_VAL = 128
local MAX_DEPTH = 4
local MAX_KEYS = 40
local MAX_ARRAY_ITEMS = 5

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

--- Header values for the sample: content-type as is, credentials as "[REDACTED]" so it is clear
--- they were present, nothing else. Keys are lowercased.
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
      local val = type(raw_val) == "table" and raw_val[1] or raw_val
      out[key] = tostring(val or ""):sub(1, MAX_HEADER_VAL)
    end
  end
  return out
end

-- 13 to 19 digits that start like a card and pass its check digit. Timestamps and ids don't.
local function is_card(v)
  if #v < 13 or #v > 30 or not v:match("^[%d %-]+$") then
    return false
  end
  local digits = v:gsub("[ %-]", "")
  if #digits < 13 or #digits > 19 or not digits:match("^[2-6]") then
    return false
  end
  local sum = 0
  for i = 1, #digits do
    local d = tonumber(digits:sub(-i, -i)) * (i % 2 == 0 and 2 or 1)
    sum = sum + (d > 9 and d - 9 or d)
  end
  return sum % 10 == 0
end

local function is_phone(v)
  local rest = v:gsub("^%+", "")
  if #rest < 10 or #rest > 20 or not rest:match("^[%d%s().%-]+$") then
    return false
  end
  local _, digits = rest:gsub("%d", "")
  return digits >= 10 and digits <= 15
end

--- What kind of sensitive value a string looks like, or nil.
function _M.detect_format(v)
  if #v <= 320 and v:match("^[^%s@]+@[^%s@]+%.[^%s@]+$") then
    return "email"
  end
  local token = v:gsub("^Bearer%s+", "")
  if token:match("^eyJ[%w_%-]+%.[%w_%-]+%.[%w_%-]+") then
    return "jwt"
  end
  if v:match("^%d%d%d%-%d%d%-%d%d%d%d$") then
    return "ssn"
  end
  if is_card(v) then
    return "card"
  end
  if is_phone(v) then
    return "phone"
  end
  return nil
end

local function set_of(text)
  local set = {}
  for word in text:gmatch("%S+") do
    set[word] = true
  end
  return set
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
  return #parts > 1 and (ENDINGS[parts[#parts]] or BEGINNINGS[parts[1]]) and "ordinary" or "new"
end

--- {"jane": 1, "bob": 2} is data used as names: both become {key}.
local function names_to_send(keys)
  local kinds, count = {}, { ordinary = 0, new = 0, data = 0 }
  for i, key in ipairs(keys) do
    kinds[i] = kind_of(key)
    count[kinds[i]] = count[kinds[i]] + 1
  end
  local is_map = count.data > 0 or count.new >= count.ordinary
  local out = {}
  for i, key in ipairs(keys) do
    out[i] = (kinds[i] == "data" or (kinds[i] == "new" and is_map)) and "{key}" or key
  end
  return out
end

local function is_integer(n)
  return n == math.floor(n) and n > -math.huge and n < math.huge
end

--- Describe a decoded JSON value: field names, types and, for sensitive-looking values, a format.
function _M.shape_body(body, depth)
  depth = depth or 0
  if body == nil then -- cjson.null may be userdata; treat plain nil as null
    return { type = "null" }
  end
  -- cjson.null
  if type(body) == "userdata" then
    return { type = "null" }
  end
  if depth >= MAX_DEPTH then
    return { type = "truncated" }
  end

  local t = type(body)
  if t == "string" then
    return { type = "string", format = _M.detect_format(body) }
  end
  if t == "number" then
    if is_integer(body) then
      -- A bare number is only ever a card: ten digits are more often a timestamp or an id.
      return { type = "integer", format = is_card(string.format("%.0f", body)) and "card" or nil }
    end
    return { type = "number" }
  end
  if t == "boolean" then
    return { type = "boolean" }
  end
  if t == "table" then
    -- Array if consecutive integer keys from 1..n
    local n = #body
    local is_array = n > 0
    if is_array then
      for i = 1, n do
        if body[i] == nil then
          is_array = false
          break
        end
      end
    end
    -- empty table: treat as object (matches JS empty object more often than empty array)
    if is_array then
      local limit = math.min(n, MAX_ARRAY_ITEMS)
      local items = {}
      for i = 1, limit do
        items[i] = _M.shape_body(body[i], depth + 1)
      end
      return {
        type = "array",
        length = n,
        items = items,
      }
    end

    local keys = {}
    for k in pairs(body) do
      if type(k) == "string" then
        keys[#keys + 1] = k
      end
    end
    table.sort(keys)
    local truncated = #keys > MAX_KEYS
    local properties = {}
    for i = MAX_KEYS + 1, #keys do
      keys[i] = nil
    end
    local names = names_to_send(keys)
    for i, key in ipairs(keys) do
      -- Maps keyed by an email, a card number or a person: the key is a value too.
      local format = _M.detect_format(key)
      properties[format and "{" .. format .. "}" or names[i]] = _M.shape_body(body[key], depth + 1)
    end
    return {
      type = "object",
      properties = properties,
      truncatedKeys = truncated,
    }
  end

  return { type = "unknown" }
end

function _M.header_names(headers)
  local names = {}
  if type(headers) ~= "table" then
    return names
  end
  for raw_key in pairs(headers) do
    names[#names + 1] = string.lower(tostring(raw_key))
  end
  table.sort(names)
  return names
end

function _M.content_type_base(ct)
  if not ct or ct == "" then
    return nil
  end
  local s = tostring(ct)
  local semi = s:find(";", 1, true)
  if semi then
    s = s:sub(1, semi - 1)
  end
  return (s:match("^%s*(.-)%s*$")) or s
end

-- How the caller of one request signed in, as one word. Only the word is ever sent.
-- Mirrors packages/shared/src/signIn.js, where the words are explained; both are tested against
-- fixtures/sign-in.json.
local API_KEY_HEADERS = { "x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token" }
local API_KEY_SCHEMES = { apikey = true, ["api-key"] = true, token = true }
local API_KEY_QUERY = { api_key = true, ["api-key"] = true, apikey = true, access_token = true }
local UNSURE_QUERY = { key = true, token = true, auth = true, jwt = true, sig = true, signature = true }
local MAYBE_HEADER = { "sign", "token", "key", "auth", "jwt" }
-- Sent by browsers and libraries whether or not anyone is signed in.
local NOT_A_SIGN_IN = { "csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url" }
local EVERYDAY_COOKIES = {
  "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
  "mp_", "amp_", "ph_", "intercom", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
}
local SESSION_COOKIE = { "sess", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies" }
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

local function cookie_word(header)
  local word = "none"
  for pair in header:gmatch("[^;,]+") do
    local name, value = pair:match("^%s*([^=]-)%s*=%s*(.-)%s*$")
    name = (name or ""):lower()
    if name ~= "" and value ~= "" and not has(name, NOT_A_SIGN_IN) and not starts(name, EVERYDAY_COOKIES) then
      local session = has(name, SESSION_COOKIE) or name == "sid" or name:match("[._-]sid$")
      if session and not has(name, VISITOR_COOKIE) then
        return "cookie"
      end
      word = "unsure"
    end
  end
  return word
end

local function query_word(query)
  local word = "none"
  for pair in query:gmatch("[^&]+") do
    local name = (pair:match("^([^=]+)=.") or ""):lower()
    if name ~= "" and not has(name, NOT_A_SIGN_IN) then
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
    if value:match("%S") then
      sent[tostring(name):lower()] = value
    end
  end

  local scheme = (sent.authorization or ""):lower():match("^%s*(%S+)%s+%S")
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
  for name in pairs(sent) do
    if has(name, MAYBE_HEADER) and not has(name, NOT_A_SIGN_IN) then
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
function _M.resolve_caller(headers, service_name)
  local h = headers or {}
  local explicit = tostring(
    h["x-service-name"]
      or h["X-Service-Name"]
      or h["x-client-name"]
      or h["X-Client-Name"]
      or service_name
      or ""
  ):match("^%s*(.-)%s*$")
  if explicit == "" then
    explicit = nil
  end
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

_M.MAX_HEADER_VAL = MAX_HEADER_VAL
_M.MAX_DEPTH = MAX_DEPTH
_M.MAX_KEYS = MAX_KEYS
_M.MAX_ARRAY_ITEMS = MAX_ARRAY_ITEMS
_M.SENSITIVE_HEADERS = SENSITIVE_HEADERS

return _M
