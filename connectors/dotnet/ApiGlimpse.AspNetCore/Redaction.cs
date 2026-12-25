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

    // Deep enough for JSON:API and GraphQL answers.
    private const int MaxDepth = 12;
    private const int MaxKeys = 200;
    // Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much.
    private const int MaxNodes = 2000;

    // [0-9] and \z on purpose: in .NET \d also matches other scripts' digits and $ allows a newline.
    private static readonly Regex ReEmail = new(@"^[^\s@]+@[^\s@]+\.[^\s@]+\z", RegexOptions.Compiled);
    private static readonly Regex ReJwt =
        new(@"^(?:Bearer\s+)?eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", RegexOptions.Compiled);
    // A mailbox of a company, not of a person (RFC 2142 and the usual others).
    private static readonly Regex ReOfficeMail = new(
        "^(info|contact|hello|help|support|sales|marketing|office|team|service|billing|press|jobs|privacy|legal"
        + "|security|abuse|admin|postmaster|webmaster|feedback|no-?reply|do-?not-?reply)@",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex ReSsn =
        new(@"^(?!000|666|9)[0-9]{3}-(?!00)[0-9]{2}-(?!0000)[0-9]{4}\z", RegexOptions.Compiled);
    // Hidden before it got here: ***-**-1234, xxxx.
    private static readonly Regex ReMasked =
        new(@"^(?:[\s().-]*[*xX.•●]){3}[\s().*xX•●-]*[A-Za-z0-9]{0,4}\z", RegexOptions.Compiled);
    private static readonly Regex ReLongNumber = new(@"^[0-9][0-9 -]{11,29}[0-9]\z", RegexOptions.Compiled);
    // How card numbers start and how long they are then. Without it 1 in 10 long numbers looks like a card.
    private static readonly (Regex Start, int[] Lengths)[] Cards =
    [
        (new("^4"), [16]), // Visa
        (new("^(5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)"), [16]), // Mastercard
        (new("^3[47]"), [15]), // American Express
        (new("^(6011|65|64[4-9])"), [16]), // Discover
        (new("^(30[0-5]|36|3[89])"), [14, 16]), // Diners
        (new("^35(2[89]|[3-8])"), [16]), // JCB
        (new("^62"), [16, 17, 18, 19]), // UnionPay
    ];
    private static readonly Regex RePhone = new(@"^\+?[0-9\s().-]{7,20}\z", RegexOptions.Compiled);
    private static readonly Regex ReUsPhone =
        new(@"^(1[ .-])?(\([0-9]{3}\) ?|[0-9]{3}[ .-])[0-9]{3}[ .-][0-9]{4}\z", RegexOptions.Compiled);
    // Names that say a number is a phone.
    private static readonly Regex RePhoneName = new(
        @"phone|mobile|cell|whatsapp|fax|(^|[^a-z])(tel|sms|msisdn)([^a-z]|\z)",
        RegexOptions.Compiled | RegexOptions.IgnoreCase | RegexOptions.CultureInvariant);
    private static readonly Regex RePlain = new(@"^\+?[0-9\s().-]+\z", RegexOptions.Compiled);

    /// <summary>
    /// Header values for the sample: the content type, credentials as "[REDACTED]" so it is clear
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
            else if (key == "content-type" && Labels.ContentType(rawVal) is { } type)
            {
                result[key] = type;
            }
        }
        return result;
    }

    /// <summary>
    /// What kind of value a string looks like, or null: email, jwt, ssn, card, phone; "masked" and
    /// "empty" for nothing to protect; "digits" for a long number that is no card.
    /// </summary>
    /// <param name="value">The value.</param>
    /// <param name="name">Of its field: a bare number is only a phone when the name says so.</param>
    public static string? DetectFormat(string value, string name = "")
    {
        if (value.Length == 0) return "empty";
        if (value.Length <= 40 && ReMasked.IsMatch(value)) return "masked";
        if (value.Length <= 320 && ReEmail.IsMatch(value) && !ReOfficeMail.IsMatch(value)) return "email";
        if (ReJwt.IsMatch(value)) return "jwt";
        if (ReSsn.IsMatch(value)) return "ssn";
        return IsPhone(value, name) ? "phone" : LongNumber(value);
    }

    /// <summary>"card", or "digits" for another number that is as long: a field with both holds no cards.</summary>
    private static string? LongNumber(string value)
    {
        if (!ReLongNumber.IsMatch(value)) return null;
        var digits = value.Replace(" ", string.Empty).Replace("-", string.Empty);
        if (digits.Length is < 14 or > 19) return null;
        var sum = 0;
        for (var i = 0; i < digits.Length; i++)
        {
            var d = (digits[digits.Length - 1 - i] - '0') * (i % 2 == 1 ? 2 : 1);
            sum += d > 9 ? d - 9 : d;
        }
        var known = Cards.Any(card => card.Lengths.Contains(digits.Length) && card.Start.IsMatch(digits));
        return known && sum % 10 == 0 ? "card" : "digits";
    }

    /// <summary>+1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so.</summary>
    private static bool IsPhone(string value, string name)
    {
        if (!RePhone.IsMatch(value)) return false;
        var digits = value.Count(char.IsAsciiDigit);
        if (digits > 15) return false;
        if (RePhoneName.IsMatch(name)) return digits >= 7;
        return (value[0] == '+' && digits >= 10) || ReUsPhone.IsMatch(value);
    }

    private static bool IsSensitive(object? format) => format is string and not ("empty" or "masked" or "digits");

    /// <summary>A whole number as text, or null for anything else.</summary>
    private static string? DigitsOf(object? value) => value switch
    {
        byte or sbyte or short or ushort or int or uint or long or ulong =>
            Convert.ToString(value, CultureInfo.InvariantCulture),
        decimal m when m == decimal.Truncate(m) => m.ToString("F0", CultureInfo.InvariantCulture),
        double d when double.IsInteger(d) => d.ToString("F0", CultureInfo.InvariantCulture),
        float f when float.IsInteger(f) => f.ToString("F0", CultureInfo.InvariantCulture),
        _ => null,
    };

    /// <summary>The same email or phone, also when it is written another way.</summary>
    private static string Plain(string value)
    {
        var text = value.Trim().ToLowerInvariant();
        var digits = string.Concat(text.Where(char.IsAsciiDigit));
        return digits.Length >= 10 && RePlain.IsMatch(text) ? digits[^10..] : text;
    }

    /// <summary>
    /// Every text and long number in a request body, to recognize it in the answer. Stays in memory
    /// for one request.
    /// </summary>
    internal static HashSet<string> ValuesIn(object? body)
    {
        var found = new HashSet<string>(StringComparer.Ordinal);
        Collect(body, found, 0);
        return found;
    }

    private static void Collect(object? body, HashSet<string> found, int depth)
    {
        if (found.Count >= 200 || depth > MaxDepth) return;
        if (body is JsonElement json) body = Unwrap(json);
        if ((body as string ?? DigitsOf(body)) is { } text)
        {
            if (text.Trim().Length >= 5) found.Add(Plain(text));
        }
        else if (body is IDictionary<string, object?> dict)
        {
            foreach (var one in dict.Values.Take(MaxKeys)) Collect(one, found, depth + 1);
        }
        else if (body is IDictionary other)
        {
            foreach (var one in other.Values.Cast<object?>().Take(MaxKeys)) Collect(one, found, depth + 1);
        }
        else if (body is IEnumerable list)
        {
            foreach (var one in list.Cast<object?>().Take(MaxKeys)) Collect(one, found, depth + 1);
        }
    }

    /// <summary>
    /// Describe a JSON-like value: field names, types and, for sensitive-looking values, a format.
    /// Used alone it has no memory, so every field name we don't know becomes {key}.
    /// </summary>
    public static Dictionary<string, object?> ShapeBody(object? body) => ShapeBody(body, FieldNames.NoMemory, []);

    /// <param name="body">The value.</param>
    /// <param name="look">Which unknown field names come back.</param>
    /// <param name="sent">
    /// ValuesIn(request body): what the caller sent and gets back is marked, because it tells them
    /// nothing new.
    /// </param>
    internal static Dictionary<string, object?> ShapeBody(object? body, FieldNames.Look look, HashSet<string> sent) =>
        new Shaper(look, sent).Describe(body, string.Empty, string.Empty, 0);

    private sealed class Shaper(FieldNames.Look look, HashSet<string> sent)
    {
        private int left = MaxNodes;

        private Dictionary<string, object?> Scalar(string type, string value, string name)
        {
            var shape = Typed(type);
            if (DetectFormat(value, name) is { } format) shape["format"] = format;
            if (sent.Count > 0 && sent.Contains(Plain(value))) shape["sent"] = true;
            return shape;
        }

        public Dictionary<string, object?> Describe(object? body, string name, string where, int depth)
        {
            left--;
            if (body is JsonElement json) body = Unwrap(json);
            if (body is null) return Typed("null");
            if (left < 0) return Typed("truncated");
            if (body is string s) return Scalar("string", s, name);
            if (body is bool) return Typed("boolean");
            if (DigitsOf(body) is { } digits) return Scalar("integer", digits, name);
            if (body is float or double or decimal) return Typed("number");
            if (body is not IEnumerable list) return Typed("unknown");
            if (depth >= MaxDepth) return Typed("truncated");
            if (body is IDictionary<string, object?> dict) return DescribeObject(dict, where, depth);
            if (body is IDictionary other)
            {
                var mapped = new Dictionary<string, object?>();
                foreach (DictionaryEntry entry in other)
                {
                    mapped[Convert.ToString(entry.Key, CultureInfo.InvariantCulture) ?? string.Empty] = entry.Value;
                }
                return DescribeObject(mapped, where, depth);
            }

            // Every row counts, but rows that look the same are described once.
            var length = 0;
            var items = new List<object?>();
            var seen = new HashSet<string>(StringComparer.Ordinal);
            foreach (var item in list)
            {
                length++;
                if (left <= 0) continue;
                var shape = Describe(item, name, where + "[]", depth + 1);
                if (seen.Add(JsonSerializer.Serialize(shape))) items.Add(shape);
            }
            return new Dictionary<string, object?> { ["type"] = "array", ["length"] = length, ["items"] = items };
        }

        private Dictionary<string, object?> DescribeObject(IDictionary<string, object?> body, string where, int depth)
        {
            var properties = new Dictionary<string, object?>(StringComparer.Ordinal);
            var fields = body.Take(MaxKeys).ToList();
            foreach (var ((key, value), given) in fields.Zip(FieldNames.ToSend(fields.ConvertAll(f => f.Key), look(where))))
            {
                // Maps keyed by an email, a card number or a person: the key is a value too.
                var format = DetectFormat(key);
                var shown = IsSensitive(format) ? $"{{{format}}}" : given;
                var shape = Describe(value, key, $"{where}.{shown}", depth + 1);
                // Several keys can become one {key}: an email among them must not get lost.
                var old = properties.GetValueOrDefault(shown) as Dictionary<string, object?>;
                if (!IsSensitive(old?.GetValueOrDefault("format")) || IsSensitive(shape.GetValueOrDefault("format")))
                {
                    properties[shown] = shape;
                }
            }
            return new Dictionary<string, object?>
            {
                ["type"] = "object",
                ["properties"] = properties,
                ["truncatedKeys"] = body.Count > MaxKeys,
            };
        }
    }

    private static Dictionary<string, object?> Typed(string type) => new() { ["type"] = type };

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
