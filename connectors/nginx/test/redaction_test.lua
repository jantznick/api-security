#!/usr/bin/env lua5.1
-- Unit tests for redaction.lua, the same file in the Nginx and Kong connectors (no ngx required).
-- Run: ./connectors/nginx/test/run_tests.sh or ./connectors/kong/test/run_tests.sh
-- Usage: lua redaction_test.lua [folder of redaction.lua]

local here = arg[0]:gsub("[^/]+$", "")
package.path = (arg[1] or (here .. "..")) .. "/?.lua;" .. package.path

local redaction = require "redaction"
local cjson = require "cjson"

local failures = 0

local function assert_eq(actual, expected, msg)
  if actual ~= expected then
    failures = failures + 1
    io.stderr:write(string.format(
      "FAIL %s: expected %q got %q\n",
      msg or "assert_eq",
      tostring(expected),
      tostring(actual)
    ))
  end
end

local function assert_true(cond, msg)
  if not cond then
    failures = failures + 1
    io.stderr:write("FAIL " .. (msg or "assert_true") .. "\n")
  end
end

-- headers
local rh = redaction.redact_headers({
  Authorization = "Bearer secret",
  ["Content-Type"] = "application/json",
  Cookie = "sid=1",
  ["X-Request-Id"] = "req-abc-123",
})
assert_eq(rh["authorization"], "[REDACTED]", "auth redacted")
assert_eq(rh["cookie"], "[REDACTED]", "cookie redacted")
assert_eq(rh["content-type"], "application/json", "ct kept")
assert_eq(rh["x-request-id"], nil, "other header values stay out")

-- formats
for value, want in pairs({
  ["ada@example.com"] = "email",
  ["eyJhbGciOi.eyJzdWIi.sig"] = "jwt",
  ["Bearer eyJhbGciOi.eyJzdWIi.sig"] = "jwt",
  ["078-05-1120"] = "ssn",
  ["4111 1111 1111 1111"] = "card",
  ["+1 (555) 010-4477"] = "phone",
  ["4111111111111112"] = "digits", -- fails the card check digit, too long for a phone
  ["1735689600123456"] = "digits",
  ["5555555555554444"] = "card",
  ["378282246310005"] = "card",
  ["30569309025904"] = "card",
  ["5901234123457"] = "none",
  ["192.168.100.200"] = "none",
  ["978-0-306-40615-7"] = "none",
  ["support@example.com"] = "none",
  ["000-12-3456"] = "none",
  ["***-**-1234"] = "masked",
  ["\226\128\162\226\128\162\226\128\162\226\128\162 4242"] = "masked",
  [""] = "empty",
  ["short"] = "none",
}) do
  assert_eq(redaction.detect_format(value) or "none", want, "format of " .. value)
end
assert_eq(redaction.shape_body(4111111111111111).format, "card", "card as a number")
assert_eq(redaction.shape_body(5550104477).format, nil, "a bare number is never a phone")

-- sign-in: the same words as every other connector
local words = assert(io.open(here .. "../../../packages/shared/fixtures/sign-in.json", "r"))
for i, c in ipairs(cjson.decode(words:read("*a")).cases) do
  assert_eq(redaction.observe_sign_in(c.headers, c.query, c.user), c.word, "sign-in case " .. i .. " " .. cjson.encode(c))
end
words:close()

-- paths and field names: the same rules as every other connector
local function fixture_of(name)
  local file = assert(io.open(here .. "../../../packages/shared/fixtures/" .. name, "r"))
  local fixture = cjson.decode(file:read("*a"))
  file:close()
  return fixture
end
local function one_line(text)
  return (text:gsub("%s+", " "):match("^%s*(.-)%s*$"))
end
local lists = require "redaction_words"
local paths, names = fixture_of("paths.json"), fixture_of("field-names.json")
assert_eq(one_line(lists.path), paths.words, "path words")
assert_eq(one_line(lists.field), names.words, "field words")
for _, c in ipairs(paths.clean) do
  local sent = redaction.clean_path(c.path)
  assert_eq(sent, c.sent, c.path)
  for _, value in ipairs(paths.neverSent) do
    assert_eq(sent:find(value, 1, true), nil, value .. " was sent for " .. c.path)
  end
end
assert_eq(redaction.clean_path("/gizmos/jane", { gizmos = true }), "/gizmos/{value}", "words of a route")
for _, c in ipairs(names.cases) do
  local body, want = {}, {}
  for i, key in ipairs(c.object) do
    body[key], want[c.sent[i]] = 1, true
  end
  for name in pairs(redaction.shape_body(body).properties) do
    assert_eq(want[name], true, "field name " .. name)
    want[name] = nil
  end
  assert_eq(next(want), nil, "missing field name in " .. table.concat(c.object, ","))
end

for _, step in ipairs(names.requests) do
  local shape
  for _ = 1, step.times do
    shape = redaction.shape_body(step.body, redaction.look("GET " .. step.endpoint .. " response"))
  end
  local properties, want = (shape.items and shape.items[1] or shape).properties, {}
  for _, name in ipairs(step.sent) do
    want[name] = true
    assert_true(properties[name], step.why .. ": no " .. name)
  end
  for name in pairs(properties) do
    assert_true(want[name], step.why .. ": " .. name)
  end
  if step.format then
    assert_eq(properties["{key}"].format, step.format, step.why)
  end
end

-- labels a caller can fill in freely
local labels = fixture_of("labels.json")
local function or_null(value)
  return value == nil and cjson.null or value
end
for list, ours in pairs({ methods = lists.methods, contentTypeList = lists.content_types, headerWords = lists.header }) do
  assert_eq((ours:gsub("%s+", " "):match("^%s*(.-)%s*$")), labels[list], list)
end
for _, c in ipairs(labels.methodCases) do
  assert_eq(redaction.method(c.value), c.sent, "method " .. c.value)
end
for _, c in ipairs(labels.serviceNames) do
  local sent = { ["x-service-name"] = c.value, ["x-client-name"] = "checkout" }
  assert_eq(or_null(redaction.resolve_caller(sent, nil, labels.callers).serviceName), c.sent, "service " .. c.value)
  assert_eq(redaction.resolve_caller(sent).serviceName, nil, "nothing listed")
end
for _, c in ipairs(labels.contentTypes) do
  assert_eq(or_null(redaction.content_type_base(c.value)), c.sent, "content type " .. c.value)
  assert_eq(or_null(redaction.redact_headers({ ["Content-Type"] = c.value })["content-type"]), c.sent, "header " .. c.value)
end
for _, c in ipairs(labels.headerNames) do
  assert_eq(or_null(redaction.header_names({ [c.value] = "1" })[1]), c.sent, "header name " .. c.value)
end

-- caller
local c1 = redaction.resolve_caller({ ["user-agent"] = "curl/8.0" }, "nginx-gateway")
assert_eq(c1.key, "svc:nginx-gateway", "caller svc key")
assert_eq(c1.userAgentFamily, "curl", "caller ua curl")
local c2 = redaction.resolve_caller({ ["user-agent"] = "curl/8.0", ["x-service-name"] = "payments" }, nil, "web,payments")
assert_eq(c2.key, "svc:payments", "caller x-service-name")

-- The same fixture every connector must pass: no value from headers or body is sent.
local function same(a, b)
  if type(a) ~= "table" or type(b) ~= "table" then
    return a == b
  end
  for k, v in pairs(a) do
    if not same(v, b[k]) then
      return false
    end
  end
  for k in pairs(b) do
    if a[k] == nil then
      return false
    end
  end
  return true
end

local f = assert(io.open(here .. "../../../packages/shared/fixtures/no-values.json", "r"))
local fixture = cjson.decode(f:read("*a"))
f:close()

local sent = {
  request = redaction.redact_headers(fixture.requestHeaders),
  response = redaction.redact_headers(fixture.responseHeaders),
  body = redaction.shape_body(fixture.body),
}
assert_true(same(sent.request, fixture.sentRequestHeaders), "fixture request headers")
assert_true(same(sent.response, fixture.sentResponseHeaders), "fixture response headers")
assert_true(same(sent.body, fixture.bodyShape), "fixture body shape: " .. cjson.encode(sent.body))
local text = cjson.encode(sent)

-- What the caller sent and gets back is marked. Deep answers and every row of a list are looked at.
local given = redaction.values_in({ contact = { email = "Ada@Example.com", phone = "+1 612 555 0142" } })
local answer = redaction.shape_body({ email = "ada@example.com", phone = "(612) 555-0142", city = "Turin" }, nil, given)
assert_eq(answer.properties.email.sent, true, "the caller's own email")
assert_eq(answer.properties.phone.sent, true, "the caller's own phone")
assert_eq(answer.properties.city.sent, nil, "not sent before")
local rows, deep = {}, { email = "ada@example.com" }
for i = 1, 40 do
  rows[i] = { id = i }
end
rows[41] = { id = 41, email = "ada@example.com" }
assert_eq(#redaction.shape_body(rows).items, 2, "rows that look the same once")
for _ = 1, 8 do
  deep = { data = deep }
end
assert_true(cjson.encode(redaction.shape_body(deep)):find('"email"', 1, true), "deep fields")
for _, value in ipairs(fixture.neverSent) do
  assert_eq(text:find(value, 1, true), nil, "value sent: " .. value)
end

if failures > 0 then
  io.stderr:write(string.format("%d failure(s)\n", failures))
  os.exit(1)
end

print("ok — redaction.lua unit tests passed")
