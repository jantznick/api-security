using System.Text.RegularExpressions;

namespace ApiGlimpse.AspNetCore;

/// <summary>Labels a caller can fill in freely, only sent in a safe format; mirrors packages/shared/src/labels.js.</summary>
internal static class Labels
{
    private static readonly Regex ServiceNameShape = new(@"^[A-Za-z][A-Za-z0-9._/-]{0,63}\z", RegexOptions.Compiled);
    private static readonly Regex ContentTypeShape =
        new(@"^(application|audio|font|image|message|model|multipart|text|video)/[a-z][a-z0-9.+_-]{0,79}\z", RegexOptions.Compiled);
    private static readonly Regex HeaderNameShape = new(@"^[a-z][a-z0-9_-]{0,63}\z", RegexOptions.Compiled);
    private const int MaxHeaderNames = 60;

    // More than four digits is an ID, a phone number or a code, not a version.
    private static bool Fits(Regex shape, string text) => shape.IsMatch(text) && text.Count(char.IsAsciiDigit) <= 4;

    internal static string? ServiceName(string? value)
    {
        var name = (value ?? string.Empty).Trim();
        return Fits(ServiceNameShape, name) ? name : null;
    }

    internal static string? ContentType(string? value)
    {
        var type = (value ?? string.Empty).Split(';')[0].Trim().ToLowerInvariant();
        return Fits(ContentTypeShape, type) ? type : null;
    }

    internal static List<string> HeaderNames(IEnumerable<string> names) =>
        names.Select(name => name.ToLowerInvariant()).Where(name => Fits(HeaderNameShape, name)).Take(MaxHeaderNames).ToList();
}
