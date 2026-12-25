namespace ApiGlimpse.AspNetCore;

/// <summary>Labels a caller can fill in freely, only sent when they are on a list; mirrors packages/shared/src/labels.js.</summary>
internal static class Labels
{
    private static HashSet<string> SetOf(string words) => new(words.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static readonly HashSet<string> Methods = SetOf(Words.Methods);
    private static readonly HashSet<string> ContentTypes = SetOf(Words.ContentTypes);
    private static readonly HashSet<string> HeaderWords = SetOf(Words.Path + Words.Field + Words.Header);
    private const int MaxHeaderNames = 60;

    internal static string Method(string? value)
    {
        var method = string.IsNullOrEmpty(value) ? "GET" : value.ToUpperInvariant();
        return Methods.Contains(method) ? method : "OTHER";
    }

    /// <summary>Null for none, "other" for one we don't know.</summary>
    internal static string? ContentType(string? value)
    {
        var type = (value ?? string.Empty).Split(';')[0].Trim().ToLowerInvariant();
        if (type.Length == 0) return null;
        return ContentTypes.Contains(type) ? type : "other";
    }

    /// <summary>Those made of words we know.</summary>
    internal static List<string> HeaderNames(IEnumerable<string> names) =>
        names.Select(name => name.ToLowerInvariant()).Where(name => name.Split('-', '_').All(HeaderWords.Contains)).Take(MaxHeaderNames).ToList();

    /// <summary>The name as the customer wrote it in API_SENSOR_CALLERS, null when it isn't there.</summary>
    internal static string? CallerName(string? value, string? callers)
    {
        var name = (value ?? string.Empty).Trim();
        return name.Length == 0
            ? null
            : (callers ?? string.Empty).Split(',', StringSplitOptions.TrimEntries).FirstOrDefault(one => one.Equals(name, StringComparison.OrdinalIgnoreCase));
    }
}
