using System.Collections.Concurrent;
using System.Net;
using System.Text.Json;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;

namespace ApiGlimpse.AspNetCore.Tests;

/// <summary>What is sent for a path: packages/shared/fixtures/paths.json.</summary>
public class PathsTests
{
    private static readonly JsonElement Fixture = JsonDocument.Parse(File.ReadAllText(Path.Combine("Fixtures", "paths.json"))).RootElement;

    private static void Check(string path, string sent, string sample)
    {
        Assert.Equal(sent, JsonDocument.Parse(sample).RootElement.GetProperty("path").GetString());
        Assert.All(Fixture.GetProperty("neverSent").EnumerateArray(), value => Assert.DoesNotContain(value.GetString()!, sample));
    }

    [Fact]
    public void CleansAPathDownToOrdinaryWords()
    {
        Assert.Equal(Fixture.GetProperty("words").GetString(), OneLine(Words.Path));
        foreach (var c in Fixture.GetProperty("clean").EnumerateArray())
        {
            var path = c.GetProperty("path").GetString()!;
            Check(path, c.GetProperty("sent").GetString()!, JsonSerializer.Serialize(EnvelopeFactory.CreateSample(new SampleInput { Path = path })));
        }
    }

    private static string OneLine(string words) => string.Join(' ', words.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    [Fact]
    public void DataUsedAsAFieldNameNeverLeaves()
    {
        var names = JsonDocument.Parse(File.ReadAllText(Path.Combine("Fixtures", "field-names.json"))).RootElement;
        Assert.Equal(names.GetProperty("words").GetString(), OneLine(Words.Field));
        foreach (var c in names.GetProperty("cases").EnumerateArray())
        {
            string[] List(string name) => c.GetProperty(name).EnumerateArray().Select(v => v.GetString()!).ToArray();
            var shape = Redaction.ShapeBody(List("object").ToDictionary(key => key, _ => (object?)true));
            Assert.Equal(List("sent").Distinct().Order(), ((Dictionary<string, object?>)shape["properties"]!).Keys.Order());
        }
    }

    [Theory]
    [InlineData(false, false)]
    [InlineData(true, false)]
    [InlineData(false, true)]
    [InlineData(true, true)]
    public async Task SendsTheRoute(bool refuse, bool routingFirst)
    {
        var sent = new BlockingCollection<string>();
        using var collector = new TestCollector((_, body) =>
        {
            foreach (var sample in JsonDocument.Parse(body).RootElement.GetProperty("samples").EnumerateArray()) sent.Add(sample.GetRawText());
            return new HttpResponseMessage(HttpStatusCode.Accepted);
        });

        var builder = WebApplication.CreateBuilder();
        builder.WebHost.UseTestServer();
        builder.Services.AddControllersWithViews().AddApplicationPart(typeof(PathsTests).Assembly);
        builder.Services.AddApiGlimpse(new ApiGlimpseOptions
        {
            AgentUrl = "http://collector.test",
            ApiKey = "ask_test",
            FlushInterval = TimeSpan.FromMilliseconds(20),
            MaxBatchSize = 1,
            HttpClient = new HttpClient(collector.Handler),
        });
        await using var app = builder.Build();
        if (routingFirst) app.UseRouting();
        app.UseApiGlimpse();
        if (refuse)
        {
            app.Use((HttpContext context, RequestDelegate _) =>
            {
                context.Response.StatusCode = 401;
                return Task.CompletedTask;
            });
        }
        if (!routingFirst) app.UseRouting();
        app.MapGet("/users/{id}", () => new { ok = true });
        app.MapGet("/reset/{email}/{code:minlength(3)}", () => new { ok = true });
        app.MapGet("/health", () => new { ok = true });
        app.MapGroup("/shops/{shop}").MapGet("/orders/{order:int}", () => new { ok = true });
        app.MapGet("/files/{**path}", () => new { ok = true });
        app.MapControllerRoute("mvc", "mvc/{controller=Home}/{action=Index}/{id?}");
        await app.StartAsync();

        var cases = Fixture.GetProperty("routed").EnumerateArray()
            .Select(c => (Path: c.GetProperty("path").GetString()!, Sent: c.GetProperty("sent").GetString()!))
            .Append(("/files/jane/2.pdf", "/files/{rest}"))
            .Append(("/mvc/Parcels/Show/jane", "/mvc/Parcels/Show/{id}"));
        foreach (var (path, expected) in cases)
        {
            await app.GetTestClient().GetAsync(path);
            Assert.True(sent.TryTake(out var sample, TimeSpan.FromSeconds(5)), path);
            Check(path, expected, sample!);
        }
    }
}

public class ParcelsController : Controller
{
    public IActionResult Show(string id) => Json(new { ok = true });
}
