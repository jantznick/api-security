using System.Net;
using System.Text.Json;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;

namespace ApiGlimpse.AspNetCore.Tests;

/// <summary>The shared rule for the address and the key: packages/shared/fixtures/connection.json.</summary>
public class ConnectionTests
{
    [Fact]
    public async Task SendsToTheRightAddress_OrStaysQuietWithoutAKey()
    {
        var rule = FixtureLoader.Load("connection.json");
        Assert.Equal(ApiGlimpseOptions.DefaultAgentUrl, rule.GetProperty("defaultAgentUrl").GetString());
        try
        {
            foreach (var c in rule.GetProperty("cases").EnumerateArray())
            {
                var name = c.GetProperty("name").GetString();
                string? Text(string part, string field) =>
                    c.GetProperty(part).TryGetProperty(field, out var v) ? v.GetString() : null;
                Environment.SetEnvironmentVariable("API_SENSOR_AGENT_URL", Text("env", "agentUrl"));
                Environment.SetEnvironmentVariable("API_SENSOR_KEY", Text("env", "apiKey"));

                // Nothing in this test may reach the network.
                var sent = new List<string>();
                using var collector = new TestCollector((req, _) =>
                {
                    sent.Add($"{req.RequestUri} {req.Headers.GetValues("X-API-Key").First()}");
                    return new HttpResponseMessage(HttpStatusCode.Accepted);
                });
                var log = new ListLogger();
                var services = new ServiceCollection();
                services.AddSingleton<ILogger<ApiGlimpseSensor>>(log);
                services.AddApiGlimpse(configure: o =>
                {
                    o.AgentUrl = Text("options", "agentUrl") ?? o.AgentUrl;
                    o.ApiKey = string.IsNullOrEmpty(Text("options", "apiKey")) ? o.ApiKey : Text("options", "apiKey")!;
                    o.HttpClient = new HttpClient(collector.Handler);
                    o.FlushInterval = TimeSpan.FromHours(1);
                });
                using var provider = services.BuildServiceProvider();
                var sensor = provider.GetRequiredService<ApiGlimpseSensor>();
                await sensor.StartAsync(default);
                sensor.Enqueue(EnvelopeFactory.CreateSample(new SampleInput { Method = "GET", Path = "/x", StatusCode = 200 }));
                await sensor.StopAsync(default);

                var want = c.GetProperty("sendsTo").GetString();
                Assert.True(sent.SequenceEqual(want is null ? [] : [$"{want} ask_test"]), $"{name}: {string.Join(", ", sent)}");
                Assert.Equal(want is not null, sensor.ShouldSample());
                Assert.Equal(want is null ? [rule.GetProperty("noKeyMessage").GetString()!] : [], log.Lines);
            }
        }
        finally
        {
            Environment.SetEnvironmentVariable("API_SENSOR_AGENT_URL", null);
            Environment.SetEnvironmentVariable("API_SENSOR_KEY", null);
        }
    }

    private sealed class ListLogger : ILogger<ApiGlimpseSensor>
    {
        public List<string> Lines { get; } = [];
        public IDisposable? BeginScope<TState>(TState state) where TState : notnull => null;
        public bool IsEnabled(LogLevel level) => level >= LogLevel.Warning;
        public void Log<TState>(LogLevel level, EventId id, TState state, Exception? e, Func<TState, Exception?, string> text) =>
            Lines.Add(text(state, e));
    }
}
