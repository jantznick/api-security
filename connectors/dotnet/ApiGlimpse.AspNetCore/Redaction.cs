using System.Collections;
using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace ApiGlimpse.AspNetCore;

/// <summary>
/// Turns headers and bodies into names, types and formats inside the customer's app. No value from
/// a body ever leaves it. Mirrors packages/shared/src/redaction.js; the shared fixture
/// no-values.json holds both to the same result.
/// </summary>
public static class Redaction
{
    public const int EnvelopeVersion = 1;

    /// <summary>Headers that carry credentials: their values never leave the app, names do.</summary>
    public static readonly HashSet<string> SensitiveHeaderNames = new(StringComparer.OrdinalIgnoreCase)
    {
        "authorization",
        "cookie",
        "set-cookie",
        "x-api-key",
        "x-auth-token",
        "proxy-authorization",
    };

    private const int MaxHeaderVal = 128;
    private const int MaxDepth = 4;
    private const int MaxKeys = 40;
    private const int MaxArrayItems = 5;

    // [0-9] and \z on purpose: in .NET \d also matches other scripts' digits and $ allows a newline.
    private static readonly Regex ReEmail = new(@"^[^\s@]+@[^\s@]+\.[^\s@]+\z", RegexOptions.Compiled);
    private static readonly Regex ReJwt =
        new(@"^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", RegexOptions.Compiled);
    private static readonly Regex ReSsn = new(@"^[0-9]{3}-[0-9]{2}-[0-9]{4}\z", RegexOptions.Compiled);
    private static readonly Regex ReCardChars = new(@"^[0-9 -]{13,30}\z", RegexOptions.Compiled);
    private static readonly Regex ReCardDigits = new(@"^[2-6][0-9]{12,18}\z", RegexOptions.Compiled);
    private static readonly Regex RePhone = new(@"^\+?[0-9\s().-]{10,20}\z", RegexOptions.Compiled);

    /// <summary>
    /// Header values for the sample: content-type as is, credentials as "[REDACTED]" so it is clear
    /// they were present, nothing else. Keys are lowercased.
    /// </summary>
    public static Dictionary<string, string> RedactHeaders(IDictionary<string, string>? headers)
    {
        var result = new Dictionary<string, string>(StringComparer.Ordinal);
        if (headers is null) return result;

        foreach (var (rawKey, rawVal) in headers)
        {
            var key = rawKey.ToLowerInvariant();
            if (SensitiveHeaderNames.Contains(key))
            {
                result[key] = "[REDACTED]";
            }
            else if (key == "content-type")
            {
                var value = rawVal ?? string.Empty;
                result[key] = value.Length > MaxHeaderVal ? value[..MaxHeaderVal] : value;
            }
        }
        return result;
    }

    /// <summary>What kind of sensitive value a string looks like, or null.</summary>
    public static string? DetectFormat(string value)
    {
        if (value.Length <= 320 && ReEmail.IsMatch(value)) return "email";
        if (ReJwt.IsMatch(value)) return "jwt";
        if (ReSsn.IsMatch(value)) return "ssn";
        if (IsCard(value)) return "card";
        if (IsPhone(value)) return "phone";
        return null;
    }

    /// <summary>13 to 19 digits that start like a card and pass its check digit. Timestamps don't.</summary>
    private static bool IsCard(string value)
    {
        if (!ReCardChars.IsMatch(value)) return false;
        var digits = value.Replace(" ", string.Empty).Replace("-", string.Empty);
        if (!ReCardDigits.IsMatch(digits)) return false;
        var sum = 0;
        for (var i = 0; i < digits.Length; i++)
        {
            var d = (digits[digits.Length - 1 - i] - '0') * (i % 2 == 1 ? 2 : 1);
            sum += d > 9 ? d - 9 : d;
        }
        return sum % 10 == 0;
    }

    private static bool IsPhone(string value) =>
        RePhone.IsMatch(value) && value.Count(char.IsAsciiDigit) is >= 10 and <= 15;

    /// <summary>
    /// Describe a JSON-like value: field names, types and, for sensitive-looking values, a format.
    /// Caps match JS: depth 4 / keys 40 / array items 5.
    /// </summary>
    public static Dictionary<string, object?> ShapeBody(object? body, int depth = 0)
    {
        if (body is JsonElement json) body = Unwrap(json);
        if (body is null) return Typed("null");
        if (depth >= MaxDepth) return Typed("truncated");

        switch (body)
        {
            case string s:
                return Typed("string", DetectFormat(s));
            case bool:
                return Typed("boolean");
            case byte or sbyte or short or ushort or int or uint or long or ulong:
                return Whole(Convert.ToString(body, CultureInfo.InvariantCulture)!);
            case decimal m:
                return m == decimal.Truncate(m)
                    ? Whole(m.ToString("F0", CultureInfo.InvariantCulture))
                    : Typed("number");
            case float or double:
            {
                var d = Convert.ToDouble(body, CultureInfo.InvariantCulture);
                return double.IsInteger(d)
                    ? Whole(d.ToString("F0", CultureInfo.InvariantCulture))
                    : Typed("number");
            }
            case IDictionary<string, object?> dict:
                return ShapeObject(dict, depth);
            case IDictionary other:
            {
                var mapped = new Dictionary<string, object?>();
                foreach (DictionaryEntry entry in other)
                {
                    mapped[Convert.ToString(entry.Key, CultureInfo.InvariantCulture) ?? string.Empty] = entry.Value;
                }
                return ShapeObject(mapped, depth);
            }
            case IEnumerable list:
            {
                var length = 0;
                var items = new List<object?>();
                foreach (var item in list)
                {
                    if (length++ < MaxArrayItems) items.Add(ShapeBody(item, depth + 1));
                }
                return new Dictionary<string, object?>
                {
                    ["type"] = "array",
                    ["length"] = length,
                    ["items"] = items,
                };
            }
            default:
                return Typed("unknown");
        }
    }

    private static Dictionary<string, object?> Typed(string type, string? format = null)
    {
        var shape = new Dictionary<string, object?> { ["type"] = type };
        if (format is not null) shape["format"] = format;
        return shape;
    }

    // A bare number is only ever a card: ten digits are more often a timestamp or an id than a phone.
    private static Dictionary<string, object?> Whole(string digits) =>
        Typed("integer", IsCard(digits) ? "card" : null);

    private static Dictionary<string, object?> ShapeObject(IDictionary<string, object?> body, int depth)
    {
        var properties = new Dictionary<string, object?>(StringComparer.Ordinal);
        var fields = body.Take(MaxKeys).ToList();
        foreach (var ((key, value), name) in fields.Zip(FieldNames.ToSend(fields.ConvertAll(f => f.Key))))
        {
            // Maps keyed by an email, a card number or a person: the key is a value too.
            var format = DetectFormat(key);
            properties[format is null ? name : $"{{{format}}}"] = ShapeBody(value, depth + 1);
        }
        return new Dictionary<string, object?>
        {
            ["type"] = "object",
            ["properties"] = properties,
            ["truncatedKeys"] = body.Count > MaxKeys,
        };
    }

    private static object? Unwrap(JsonElement json)
    {
        switch (json.ValueKind)
        {
            case JsonValueKind.String:
                return json.GetString();
            case JsonValueKind.True or JsonValueKind.False:
                return json.GetBoolean();
            case JsonValueKind.Number:
                return json.TryGetInt64(out var whole) ? whole : json.GetDouble();
            case JsonValueKind.Array:
                return json.EnumerateArray();
            case JsonValueKind.Object:
            {
                // Not ToDictionary: a body may repeat a key, and the last one wins as in JS.
                var map = new Dictionary<string, object?>(StringComparer.Ordinal);
                foreach (var property in json.EnumerateObject()) map[property.Name] = property.Value;
                return map;
            }
            default:
                return null;
        }
    }
}
