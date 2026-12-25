using System.Text.RegularExpressions;

namespace ApiGlimpse.AspNetCore;

/// <summary>
/// How the caller of one request signed in, as one word. Only the word is ever sent. Mirrors
/// packages/shared/src/signIn.js, where the words are explained; both are tested against
/// fixtures/sign-in.json.
/// </summary>
public static class SignIn
{
    private static readonly string[] ApiKeyHeaders =
        ["x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token"];
    private static readonly string[] ApiKeySchemes = ["apikey", "api-key", "token"];
    private static readonly string[] ApiKeyQuery = ["api_key", "api-key", "apikey", "access_token"];
    private static readonly string[] UnsureQuery = ["key", "token", "auth", "jwt", "sig", "signature"];
    // Whole words in a header name, so x-design-version is not a signature.
    private static readonly string[] MaybeWords =
    [
        "sign", "signed", "signature", "key", "apikey", "jwt", "user", "userid", "username", "cert", "certificate",
        "principal", "license", "licence", "credential", "credentials", "identity", "sid",
    ];
    // Also as a part of a word: x-authtoken, x-sessionid.
    private static readonly string[] MaybeParts = ["token", "auth", "session", "secret", "passw"];
    // Added by hosts to every request.
    private static readonly string[] HostHeaders = ["x-vercel-", "sec-"];
    // What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty.
    private static readonly string[] NoValue = ["null", "undefined", "none", "nil", "false", "nan", "[object", "og=="];

    // Sent by browsers and libraries whether or not anyone is signed in.
    private static readonly string[] NotASignIn =
        ["csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url", "user-agent"];
    private static readonly string[] EverydayCookies =
    [
        "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
        "mp_", "amp_", "ph_", "intercom", "hubspot", "messagesutk", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
    ];
    private static readonly string[] SessionCookie =
        ["session", "sessid", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies"];
    private static readonly string[] VisitorCookie = ["anon", "guest", "visitor"];

    private static readonly Regex SessionName = new(@"(^|[._-])(sess|sid\z)", RegexOptions.Compiled);
    private static readonly Regex PlainId = new(@"[._-]id\z", RegexOptions.Compiled);
    private static readonly Regex PersonId =
        new("user|account|acct|member|customer|client|login|emp|person|uid", RegexOptions.Compiled);
    private static readonly Regex HostOnly = new("^__(host|secure)-", RegexOptions.Compiled);

    private static bool IsValue(string? text) =>
        text?.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries) is [var first, ..]
        && !NoValue.Contains(first.ToLowerInvariant());

    private static bool StartsWith(string text, string[] starts) =>
        starts.Any(start => text.StartsWith(start, StringComparison.Ordinal));

    /// <summary>An author is not a sign-in, and "unauth" says there is none. "authorized" stays.</summary>
    private static string WithoutAuthor(string name) =>
        name.Replace("authoriz", "authz").Replace("author", string.Empty).Replace("unauth", string.Empty);

    private static bool IsMaybeHeader(string name)
    {
        if (Has(name, NotASignIn) || StartsWith(name, HostHeaders)) return false;
        var plain = WithoutAuthor(name);
        return Has(plain, MaybeParts) || plain.Split('-', '_', '.').Any(MaybeWords.Contains);
    }

    private static bool Has(string text, string[] parts) =>
        parts.Any(part => text.Contains(part, StringComparison.Ordinal));

    private static string CookieWord(string header)
    {
        var word = "none";
        foreach (var pair in header.Split(';', ','))
        {
            var at = pair.IndexOf('=');
            if (at < 1 || !IsValue(pair[(at + 1)..])) continue;
            var name = WithoutAuthor(HostOnly.Replace(pair[..at].Trim().ToLowerInvariant(), string.Empty));
            if (name.Length == 0 || Has(name, NotASignIn) || StartsWith(name, EverydayCookies)) continue;
            var session = Has(name, SessionCookie) || SessionName.IsMatch(name);
            if (session && !Has(name, VisitorCookie)) return "cookie";
            // Names that start with _ belong to analytics and ads. The id of a visit, a device or an ad
            // click is no sign-in either: "user_id" could be one, "assessment_id" is not.
            var plainId = PlainId.IsMatch(name) && !PersonId.IsMatch(name);
            if (session || !(name.StartsWith('_') || plainId)) word = "unsure";
        }
        return word;
    }

    private static string QueryWord(string query)
    {
        var word = "none";
        foreach (var pair in query.TrimStart('?').Split('&'))
        {
            var at = pair.IndexOf('=');
            if (at < 1 || !IsValue(pair[(at + 1)..])) continue;
            var name = pair[..at].ToLowerInvariant();
            if (Has(name, NotASignIn)) continue;
            if (ApiKeyQuery.Contains(name)) return "api_key";
            if (UnsureQuery.Contains(name) || name.EndsWith("signature", StringComparison.Ordinal)
                || name.EndsWith("token", StringComparison.Ordinal))
            {
                word = "unsure";
            }
        }
        return word;
    }

    /// <param name="headers">The request's headers.</param>
    /// <param name="query">The part of the address from "?" on.</param>
    /// <param name="user">The app itself says there is a user.</param>
    public static string Observe(IDictionary<string, string> headers, string? query = null, bool user = false)
    {
        var sent = new Dictionary<string, string>();
        foreach (var (name, value) in headers)
        {
            if (IsValue(value)) sent[name.ToLowerInvariant()] = value.Trim();
        }

        var authorization = sent.GetValueOrDefault("authorization", "").ToLowerInvariant().Split(' ', 2);
        if (authorization.Length == 2 && !IsValue(authorization[1]))
        {
            sent.Remove("authorization");
        }
        else if (authorization.Length == 2)
        {
            if (authorization[0] is "bearer" or "basic") return authorization[0];
            if (ApiKeySchemes.Contains(authorization[0])) return "api_key";
        }
        if (ApiKeyHeaders.Any(sent.ContainsKey)) return "api_key";
        var byQuery = QueryWord(query ?? "");
        if (byQuery == "api_key") return byQuery;
        var byCookie = CookieWord(sent.GetValueOrDefault("cookie", ""));
        if (byCookie == "cookie") return byCookie;
        if (user) return "user";
        var maybe = sent.Keys.Any(IsMaybeHeader);
        return maybe || byQuery == "unsure" || byCookie == "unsure" ? "unsure" : "none";
    }
}
