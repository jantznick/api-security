using System.Text.RegularExpressions;

namespace ApiGlimpse.AspNetCore;

/// <summary>Data used as a field name must not leave the app; mirrors packages/shared/src/fieldNames.js.</summary>
internal static class FieldNames
{
    private enum Kind
    {
        /// <summary>Made of common words.</summary>
        Ordinary,
        /// <summary>gizmoId, or ann_id.</summary>
        Likely,
        /// <summary>A field name we don't know, or a name such as "jane".</summary>
        New,
        /// <summary>Can't be a field name: codes, dates, slugs, other alphabets.</summary>
        Data,
    }

    private static HashSet<string> SetOf(string words) => new(words.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    private static readonly HashSet<string> Known = SetOf(Words.Path + Words.Field);

    // gizmoId, gizmo_count, isGizmo: likely a field name, whatever a gizmo is. But so is ann_id.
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
        return parts.Length > 1 && (Endings.Contains(parts[^1]) || Beginnings.Contains(parts[0])) ? Kind.Likely : Kind.New;
    }

    /// <summary>For a place in a body: is a name there a field?</summary>
    internal delegate Func<string, bool> Look(string where);

    internal static readonly Look NoMemory = _ => _ => false;

    /// <summary>
    /// {"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know is only sent
    /// when it keeps coming back, none of its neighbours is data, and most are ordinary or likely names.
    /// </summary>
    internal static List<string> ToSend(IReadOnlyCollection<string> keys, Func<string, bool> isField)
    {
        var kinds = keys.Select(KindOf).ToList();
        var isMap = kinds.Contains(Kind.Data) || kinds.Count(k => k == Kind.New) >= kinds.Count(k => k is Kind.Ordinary or Kind.Likely);
        return keys.Zip(kinds, (key, kind) =>
            kind == Kind.Ordinary || (kind != Kind.Data && !isMap && isField(key)) ? key : "{key}").ToList();
    }

    /// <summary>
    /// Which unknown names keep coming back in the same place of the same endpoint: a field does, a
    /// person's name used as a key mostly doesn't. Explained in packages/shared/src/fieldNames.js.
    /// </summary>
    internal sealed class Memory
    {
        private const int Enough = 5;
        private const int HalveAt = 100;
        private const int MaxPlaces = 2000;
        private const int MaxNames = 50;

        private sealed class Place
        {
            public int Requests;
            public long Last;
            public readonly Dictionary<string, (int Count, long Last)> Names = new(StringComparer.Ordinal);
        }

        private readonly object _gate = new();
        private readonly Dictionary<string, Place> _places = new(StringComparer.Ordinal);
        private long _requests;

        /// <summary>Call once per request or answer.</summary>
        internal Look At(string endpoint)
        {
            var request = Interlocked.Increment(ref _requests);
            return where =>
            {
                var place = Visit($"{endpoint} {where}", request);
                return name => IsField(place, name, request);
            };
        }

        private Place Visit(string key, long request)
        {
            lock (_gate)
            {
                if (!_places.TryGetValue(key, out var place))
                {
                    if (_places.Count >= MaxPlaces) _places.Clear();
                    _places[key] = place = new Place();
                }
                if (place.Last == request) return place;
                place.Last = request;
                if (++place.Requests < HalveAt) return place;
                place.Requests /= 2;
                foreach (var (name, seen) in place.Names.ToList())
                {
                    if (seen.Count < 2) place.Names.Remove(name);
                    else place.Names[name] = (seen.Count / 2, seen.Last);
                }
                return place;
            }
        }

        private bool IsField(Place place, string name, long request)
        {
            lock (_gate)
            {
                var (count, last) = place.Names.GetValueOrDefault(name);
                if (last != request)
                {
                    // Too many different names for one place: this is data. Forget them and start again.
                    if (count == 0 && place.Names.Count >= MaxNames) place.Names.Clear();
                    place.Names[name] = (++count, request);
                }
                return count >= Enough && count * 2 >= place.Requests;
            }
        }
    }
}
