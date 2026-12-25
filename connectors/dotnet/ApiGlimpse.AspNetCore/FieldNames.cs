using System.Text.RegularExpressions;

namespace ApiGlimpse.AspNetCore;

/// <summary>Data used as a field name must not leave the app; mirrors packages/shared/src/fieldNames.js.</summary>
internal static class FieldNames
{
    private enum Kind
    {
        /// <summary>Made of common words.</summary>
        Ordinary,
        /// <summary>A field name we don't know, or a name such as "jane".</summary>
        New,
        /// <summary>Can't be a field name: codes, dates, slugs, other alphabets.</summary>
        Data,
    }

    private static HashSet<string> SetOf(string words) => new(words.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static readonly HashSet<string> Known = SetOf(Words.Path + Words.Field);

    // gizmoId, gizmo_count, isGizmo: a field name, whatever a gizmo is.
    private static readonly HashSet<string> Endings =
        SetOf("id ids at by on code count type date time url uri key ref number no name amount total status flag enabled index size");
    private static readonly HashSet<string> Beginnings = SetOf("is has can num min max total");

    private static Kind KindOf(string key)
    {
        var parts = Regex.Replace(key.TrimStart('$', '@', '_'), "([a-z])([A-Z])", "$1_$2").ToLowerInvariant()
            .Split('-', '_', '.', ':', '/', ' ');
        if (key.Length > 40) return Kind.Data;
        if (parts.All(p => Known.Contains(p) || Known.Contains(Regex.Replace(p, "[0-9]{1,2}\\z", string.Empty)))) return Kind.Ordinary;
        if (!Regex.IsMatch(key, "^[$@_]*[A-Za-z][A-Za-z0-9_]*\\z")) return Kind.Data;
        var digits = Regex.Matches(Regex.Replace(key, "(sha|iso|[reh]s)[0-9]{3,4}", string.Empty, RegexOptions.IgnoreCase | RegexOptions.CultureInvariant), "[0-9]+");
        if (digits.Count > 1 || digits.Sum(m => m.Length) > 2) return Kind.Data;
        return parts.Length > 1 && (Endings.Contains(parts[^1]) || Beginnings.Contains(parts[0])) ? Kind.Ordinary : Kind.New;
    }

    /// <summary>
    /// {"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know stays only
    /// when most of its neighbours are ordinary field names and none of them is data.
    /// </summary>
    internal static List<string> ToSend(IReadOnlyCollection<string> keys)
    {
        var kinds = keys.Select(KindOf).ToList();
        var isMap = kinds.Contains(Kind.Data) || kinds.Count(k => k == Kind.New) >= kinds.Count(k => k == Kind.Ordinary);
        return keys.Zip(kinds, (key, kind) => kind == Kind.Data || (kind == Kind.New && isMap) ? "{key}" : key).ToList();
    }
}
