using System.Text;
using System.Text.RegularExpressions;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Routing.Patterns;
using Microsoft.AspNetCore.Routing.Template;
using Microsoft.Extensions.DependencyInjection;

namespace ApiGlimpse.AspNetCore;

/// <summary>What leaves the app for a path; mirrors packages/shared/src/paths.js. Never the path itself.</summary>
internal static class Paths
{
    /// <summary>Sent instead of a path when the app has no route for it.</summary>
    internal const string Unmatched = "unmatched";

    private static readonly HashSet<string> Known =
        new(Words.Path.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static readonly Regex Uuid = new("^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);

    private static string CleanSegment(string raw, string previous)
    {
        var segment = Uri.UnescapeDataString(raw.Split(';')[0]);
        if (segment.Length == 0) return string.Empty;
        if (segment.All(char.IsAsciiDigit)) return "{id}";
        if (Uuid.IsMatch(segment)) return "{uuid}";
        if (segment.Contains('@')) return "{email}";

        var parts = Regex.Replace(segment, "([a-z])([A-Z])", "$1-$2").ToLowerInvariant().Split('-', '_', '.');
        var words = parts.All(part => part.Length == 0 || Known.Contains(part) || Regex.IsMatch(part, "^v[0-9]{1,3}$"));
        // After a collection comes one of its items: in /shops/city-store the second part is a name.
        var isName = parts.Length > 1 && previous.EndsWith("s", StringComparison.OrdinalIgnoreCase);
        return words && !isName && segment.Any(char.IsAsciiLetter) ? segment : "{value}";
    }

    /// <summary>Only ordinary words stay: /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}.</summary>
    internal static string Clean(string? path)
    {
        var kept = new List<string>();
        foreach (var segment in (path ?? string.Empty).Split('?', '#')[0].Split('/'))
        {
            var cleaned = CleanSegment(segment, kept.LastOrDefault() ?? string.Empty);
            if (cleaned.Length > 0) kept.Add(cleaned);
        }
        return "/" + string.Join('/', kept);
    }

    /// <summary>/users/{id:int}, /files/{**path} and {controller=Home} as /users/{id}, /files/{rest} and /Home.</summary>
    internal static string Template(RoutePattern pattern)
    {
        var text = new StringBuilder();
        foreach (var segment in pattern.PathSegments)
        {
            text.Append('/');
            foreach (var part in segment.Parts)
            {
                text.Append(part switch
                {
                    RoutePatternLiteralPart literal => literal.Content,
                    RoutePatternSeparatorPart separator => separator.Content,
                    RoutePatternParameterPart { IsCatchAll: true } => "{rest}",
                    // One route for every MVC controller: this endpoint's own controller and action.
                    RoutePatternParameterPart p when pattern.RequiredValues.TryGetValue(p.Name, out var own) && own is string { Length: > 0 } name => name,
                    RoutePatternParameterPart p => "{" + p.Name + "}",
                    _ => string.Empty,
                });
            }
        }
        return text.Length == 0 ? "/" : text.ToString();
    }

    /// <summary>
    /// The app's own route for a request, such as /users/{id}; null if it has none. Known is false when
    /// we can't tell. A request refused before routing still lands on the right route.
    /// </summary>
    internal static (string? Route, bool Known) RouteOf(HttpContext context, string path)
    {
        try
        {
            if (context.GetEndpoint() is RouteEndpoint endpoint) return (Template(endpoint.RoutePattern), true);

            var source = context.RequestServices.GetService<EndpointDataSource>();
            if (source is null) return (null, false);
            var match = source.Endpoints.OfType<RouteEndpoint>()
                .Where(e => e.Metadata.GetMetadata<IHttpMethodMetadata>() is not { HttpMethods.Count: > 0 } allowed
                    || allowed.HttpMethods.Contains(context.Request.Method, StringComparer.OrdinalIgnoreCase))
                .Select(e => (Endpoint: e, Template: new RouteTemplate(e.RoutePattern)))
                .Where(e => new TemplateMatcher(e.Template, new RouteValueDictionary(e.Endpoint.RoutePattern.Defaults))
                    .TryMatch(path, new RouteValueDictionary()))
                .OrderBy(e => e.Endpoint.Order).ThenBy(e => RoutePrecedence.ComputeInbound(e.Template))
                .FirstOrDefault();
            return (match.Endpoint is null ? null : Template(match.Endpoint.RoutePattern), true);
        }
        catch (Exception)
        {
            return (null, false);
        }
    }

    /// <summary>The one place that decides what leaves the app for a path.</summary>
    internal static string ToSend(string? route, bool known, string? path, int status)
    {
        var refused = status >= 400;
        // A route for everything (a web app's index page) says nothing about a path that failed.
        if (!string.IsNullOrEmpty(route) && !(refused && route == "/{rest}")) return route;
        return known && refused ? Unmatched : Clean(path);
    }
}
