#!/usr/bin/env lua5.1
-- The shared rule for the address and the key (packages/shared/fixtures/connection.json), with a
-- stand-in for ngx, kong and resty.http: nothing here reaches the network.
-- Usage: lua connection_test.lua nginx|kong

local here = arg[0]:gsub("[^/]+$", "")
local connectors = here .. "../../"
package.path = connectors .. "nginx/?.lua;" .. connectors .. "kong/?.lua;" .. package.path
local cjson = require "cjson"
local file = assert(io.open(connectors .. "../packages/shared/fixtures/connection.json"))
local rule = cjson.decode(file:read("*a"))
file:close()

local env, sent, logged, path_sent = {}, {}, {}, nil
os.getenv = function(name) return env[name] end -- luacheck: ignore
local function log(...) logged[#logged + 1] = table.concat({ ... }) end
package.loaded["resty.http"] = {
  new = function()
    return {
      set_timeout = function() end,
      request_uri = function(_, url, o)
        path_sent = cjson.decode(o.body).samples[1].path
        sent[#sent + 1] = url .. " " .. o.headers["X-API-Key"]
        return { status = 202 }
      end,
    }
  end,
}
local function now(_, f) f(false); return true end
ngx = {
  WARN = 1, ERR = 2, log = function(_, ...) log(...) end, now = os.time, ctx = {}, header = {}, status = 200,
  var = { request_method = "GET", uri = "/shops/janes-bakery", request_time = "0", status = "200" },
  req = { get_headers = function() return {} end, get_method = function() return "GET" end, get_body_data = function() end },
  timer = { every = function() return true end, at = now },
}

local request
if arg[1] == "nginx" then
  local sensor = require "apiglimpse"
  request = function(options)
    sensor._reset_for_tests()
    options.max_batch = 1
    sensor.init(options)
    sensor.log_request()
  end
else
  package.loaded["kong.db.schema.typedefs"] = {}
  local handler = require "kong.plugins.apiglimpse.handler"
  local schema = require "kong.plugins.apiglimpse.schema"
  ngx.timer.at = function(delay, f) if delay == 0 then f(false) end; return true end
  kong = {
    log = { warn = log },
    request = { get_method = function() return "GET" end, get_path = function() return "/gizmos/shops/janes-bakery" end, get_headers = function() return {} end },
    response = { get_status = function() return 200 end, get_headers = function() return {} end },
  }
  kong.router = { get_route = function() return { paths = { "/gizmos", "~/jane$" } } end }
  request = function(options)
    -- Kong has one place for settings: its own config, filled in from the schema.
    local conf = {}
    for _, field in ipairs(schema.fields[3].config.fields) do
      for name, f in pairs(field) do conf[name] = f.default end
    end
    conf.agent_url = options.agentUrl or env.API_SENSOR_AGENT_URL or conf.agent_url
    conf.api_key = (options.apiKey ~= "" and options.apiKey) or env.API_SENSOR_KEY
    conf.max_batch = 1
    handler:log(conf)
  end
end

local want_logs = arg[1] == "nginx" and 3 or 1 -- nginx says it at each start, Kong once
for _, c in ipairs(rule.cases) do
  env = { API_SENSOR_AGENT_URL = c.env.agentUrl, API_SENSOR_KEY = c.env.apiKey }
  sent = {}
  request(c.options)
  local want = c.sendsTo ~= cjson.null and (c.sendsTo .. " ask_test") or ""
  assert(table.concat(sent, ",") == want, c.name .. ": sent " .. table.concat(sent, ",") .. " want " .. want .. " " .. table.concat(logged, "\n"))
end
assert(path_sent == (arg[1] == "nginx" and "/shops/{value}" or "/gizmos/shops/{value}"), path_sent)
assert(#logged == want_logs, "log lines: " .. table.concat(logged, "\n"))
for _, line in ipairs(logged) do assert(line:find("API Glimpse is off", 1, true), line) end
print("connection_test: ok (" .. arg[1] .. ")")
