using System.Text.Json;
using System.Text.Json.Nodes;
using ApiGlimpse.AspNetCore;

namespace ApiGlimpse.AspNetCore.Tests;

public class RedactionTests
{
    [Fact]
    public void EnvelopeVersion_IsOne()
    {
        Assert.Equal(1, Redaction.EnvelopeVersion);
    }

    [Fact]
    public void RedactHeaders_RedactsSensitive()
    {
        var input = new Dictionary<string, string>
        {
            ["Content-Type"] = "application/json",
            ["Authorization"] = "Bearer secret-token",
            ["X-Request-Id"] = "req-abc-123",
            ["Cookie"] = "sid=1",
        };
        var output = Redaction.RedactHeaders(input);
        Assert.Equal("[REDACTED]", output["authorization"]);
        Assert.Equal("[REDACTED]", output["cookie"]);
        Assert.Equal("application/json", output["content-type"]);
        Assert.False(output.ContainsKey("x-request-id"));
    }

    [Theory]
    [InlineData("ada@example.com", "email")]
    [InlineData("eyJhbGciOi.eyJzdWIi.sig", "jwt")]
    [InlineData("Bearer eyJhbGciOi.eyJzdWIi.sig", "jwt")]
    [InlineData("078-05-1120", "ssn")]
    [InlineData("4111 1111 1111 1111", "card")]
    [InlineData("+1 (555) 010-4477", "phone")]
    [InlineData("4111111111111112", "digits")] // fails the card check digit, too long for a phone
    [InlineData("1735689600123456", "digits")]
    [InlineData("5901234123457", null)]
    [InlineData("192.168.100.200", null)]
    [InlineData("support@example.com", null)]
    [InlineData("000-12-3456", null)]
    [InlineData("***-**-1234", "masked")]
    [InlineData("", "empty")]
    [InlineData("078-05-1120\n", null)]
    [InlineData("short", null)]
    public void DetectFormat_Patterns(string input, string? want)
    {
        Assert.Equal(want, Redaction.DetectFormat(input));
    }

    [Theory]
    [InlineData(4111111111111111L, "card")]
    [InlineData(4111111111111111d, "card")]
    [InlineData(1735689600123L, null)]
    [InlineData(5550104477L, null)] // a bare number is never a phone
    public void ShapeBody_WholeNumbers(object input, string? want)
    {
        var shape = Redaction.ShapeBody(input);
        Assert.Equal("integer", shape["type"]);
        Assert.Equal(want, shape.GetValueOrDefault("format"));
    }

    [Fact]
    public void ShapeBody_RepeatedKeysDoNotThrow()
    {
        var body = JsonDocument.Parse("""{"a":1,"a":"x","ada@example.com":1,"bob@example.com":2}""").RootElement;
        var properties = (Dictionary<string, object?>)Redaction.ShapeBody(body)["properties"]!;
        Assert.Equal(new[] { "a", "{email}" }, properties.Keys);
        Assert.Equal("string", ((Dictionary<string, object?>)properties["a"]!)["type"]);
    }

    /// <summary>The same fixture every connector must pass: no value from the body is sent.</summary>
    [Fact]
    public void Sample_NeverCarriesValues()
    {
        var fixture = FixtureLoader.Load("no-values.json");
        Dictionary<string, string> Headers(string name) =>
            fixture.GetProperty(name).EnumerateObject().ToDictionary(h => h.Name, h => h.Value.GetString()!);

        var sample = EnvelopeFactory.CreateSample(new SampleInput
        {
            Method = "POST",
            Path = "/orders",
            StatusCode = 200,
            RequestHeaders = Headers("requestHeaders"),
            ResponseHeaders = Headers("responseHeaders"),
            RequestBody = fixture.GetProperty("body"),
            ResponseBody = fixture.GetProperty("body"),
            HasRequestBody = true,
            HasResponseBody = true,
            Timestamp = "2026-01-15T12:00:00.000Z",
        });

        JsonAssert.Equal(fixture.GetProperty("bodyShape"), sample.Request.BodyShape!);
        // The same values came back: each is marked, and otherwise the shape is the same.
        var marked = JsonSerializer.Serialize(sample.Response.BodyShape);
        Assert.Contains(",\"sent\":true", marked);
        JsonAssert.Equal(fixture.GetProperty("bodyShape"),
            JsonDocument.Parse(marked.Replace(",\"sent\":true", string.Empty)).RootElement);
        JsonAssert.Equal(fixture.GetProperty("sentRequestHeaders"), sample.Request.Headers);
        JsonAssert.Equal(fixture.GetProperty("sentResponseHeaders"), sample.Response.Headers);

        var sent = JsonSerializer.Serialize(sample);
        Assert.All(fixture.GetProperty("neverSent").EnumerateArray(),
            value => Assert.DoesNotContain(value.GetString()!, sent));
    }

    [Fact]
    public void ShapeBody_MatchesFixture()
    {
        var fixture = FixtureLoader.Load("sample-shaped.json");
        var reqBody = new Dictionary<string, object?>
        {
            ["email"] = "user@example.com",
            ["password"] = "s3cret",
            ["profile"] = new Dictionary<string, object?>
            {
                ["name"] = "Ada",
                ["age"] = 36,
            },
        };
        var reqShape = Redaction.ShapeBody(reqBody);

        var wantReq = fixture.GetProperty("request").GetProperty("bodyShape");

        JsonAssert.Equal(wantReq, reqShape);
    }
}

public class EnvelopeTests
{
    [Fact]
    public void CreateSample_MatchesFixture()
    {
        var want = FixtureLoader.Load("sample-shaped.json");
        var sample = EnvelopeFactory.CreateSample(new SampleInput
        {
            Method = "POST",
            Path = "/api/users",
            StatusCode = 201,
            LatencyMs = 42,
            RequestHeaders = new Dictionary<string, string>
            {
                ["content-type"] = "application/json",
                ["authorization"] = "Bearer secret",
                ["x-request-id"] = "req-abc-123",
            },
            ResponseHeaders = new Dictionary<string, string>
            {
                ["content-type"] = "application/json",
                ["set-cookie"] = "sid=abc",
            },
            RequestHeaderNames = new[] { "content-type", "authorization", "x-request-id" },
            ResponseHeaderNames = new[] { "content-type", "set-cookie" },
            RequestBody = new Dictionary<string, object?>
            {
                ["email"] = "user@example.com",
                ["password"] = "s3cret",
                ["profile"] = new Dictionary<string, object?>
                {
                    ["name"] = "Ada",
                    ["age"] = 36,
                },
            },
            ResponseBody = new Dictionary<string, object?>
            {
                ["id"] = "usr_01",
                ["email"] = "user@example.com",
                ["token"] = "tok_live",
            },
            HasRequestBody = true,
            HasResponseBody = true,
            AuthObserved = "bearer",
            Timestamp = "2026-01-15T12:00:00.000Z",
        });

        JsonAssert.Equal(want, sample);
    }

    [Fact]
    public void CreateEnvelope_MinimalFixture()
    {
        var want = FixtureLoader.Load("envelope-v1-minimal.json");
        var env = new Envelope
        {
            Version = Redaction.EnvelopeVersion,
            ApiKey = "ask_minimal",
            Samples = new List<Sample>(),
            SentAt = "2026-01-15T12:00:00.000Z",
        };
        JsonAssert.Equal(want, env);
    }

    [Fact]
    public void CreateEnvelope_SampleFixture()
    {
        var want = FixtureLoader.Load("envelope-v1-sample.json");
        var sample = EnvelopeFactory.CreateSample(new SampleInput
        {
            Method = "POST",
            Path = "/api/users",
            StatusCode = 201,
            LatencyMs = 42,
            RequestHeaders = new Dictionary<string, string>
            {
                ["content-type"] = "application/json",
                ["authorization"] = "Bearer secret",
                ["x-request-id"] = "req-abc-123",
            },
            ResponseHeaders = new Dictionary<string, string>
            {
                ["content-type"] = "application/json",
                ["set-cookie"] = "sid=abc",
            },
            RequestHeaderNames = new[] { "content-type", "authorization", "x-request-id" },
            ResponseHeaderNames = new[] { "content-type", "set-cookie" },
            RequestBody = new Dictionary<string, object?>
            {
                ["email"] = "user@example.com",
                ["password"] = "s3cret",
                ["profile"] = new Dictionary<string, object?>
                {
                    ["name"] = "Ada",
                    ["age"] = 36,
                },
            },
            ResponseBody = new Dictionary<string, object?>
            {
                ["id"] = "usr_01",
                ["email"] = "user@example.com",
                ["token"] = "tok_live",
            },
            HasRequestBody = true,
            HasResponseBody = true,
            AuthObserved = "bearer",
            Timestamp = "2026-01-15T12:00:00.000Z",
        });
        var env = new Envelope
        {
            Version = Redaction.EnvelopeVersion,
            ApiKey = "ask_test_key_fixture",
            Samples = new List<Sample> { sample },
            SentAt = "2026-01-15T12:00:01.000Z",
        };
        JsonAssert.Equal(want, env);
    }

    [Fact]
    public void ValidateEnvelope_ChecksVersionAndSamples()
    {
        var (ok, _) = EnvelopeFactory.ValidateEnvelope(new Envelope { Version = 1, Samples = new List<Sample>() });
        Assert.True(ok);
        var (bad, _) = EnvelopeFactory.ValidateEnvelope(new Envelope { Version = 2, Samples = new List<Sample>() });
        Assert.False(bad);
    }

    [Fact]
    public void SignIn_GivesTheSharedWord()
    {
        foreach (var c in FixtureLoader.Load("sign-in.json").GetProperty("cases").EnumerateArray())
        {
            var headers = c.GetProperty("headers").EnumerateObject().ToDictionary(h => h.Name, h => h.Value.GetString()!);
            var query = c.TryGetProperty("query", out var q) ? "?" + q.GetString() : null;
            Assert.True(
                c.GetProperty("word").GetString() == SignIn.Observe(headers, query, c.TryGetProperty("user", out _)),
                c.ToString());
        }
    }
}

internal static class JsonAssert
{
    public static void Equal(object want, object got)
    {
        var wantNode = ToNode(want);
        var gotNode = ToNode(got);
        Assert.True(JsonNode.DeepEquals(wantNode, gotNode),
            $"mismatch\nwant:\n{wantNode?.ToJsonString(new JsonSerializerOptions { WriteIndented = true })}\ngot:\n{gotNode?.ToJsonString(new JsonSerializerOptions { WriteIndented = true })}");
    }

    private static JsonNode? ToNode(object v)
    {
        if (v is JsonElement je)
        {
            return JsonNode.Parse(je.GetRawText());
        }
        var json = JsonSerializer.Serialize(v);
        return JsonNode.Parse(json);
    }
}

internal static class FixtureLoader
{
    public static JsonElement Load(string name)
    {
        var path = Path.Combine(AppContext.BaseDirectory, "Fixtures", name);
        if (!File.Exists(path))
        {
            // Fall back to source-relative path during some runners
            path = Path.GetFullPath(Path.Combine(
                AppContext.BaseDirectory, "..", "..", "..", "Fixtures", name));
        }
        var json = File.ReadAllText(path);
        return JsonDocument.Parse(json).RootElement.Clone();
    }
}
