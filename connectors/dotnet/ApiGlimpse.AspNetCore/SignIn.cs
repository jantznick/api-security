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
    private static readonly string[] MaybeHeader = ["sign", "token", "key", "auth", "jwt"];

    // Sent by browsers and libraries whether or not anyone is signed in.
    private static readonly string[] NotASignIn =
        ["csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url"];
    private static readonly string[] EverydayCookies =
    [
        "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
        "mp_", "amp_", "ph_", "intercom", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n",
    ];
    private static readonly string[] SessionCookie =
        ["sess", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies"];
    private static readonly string[] SidEndings = [".sid", "_sid", "-sid"];
    private static readonly string[] VisitorCookie = ["anon", "guest", "visitor"];

    private static bool Has(string text, string[] parts) =>
        parts.Any(part => text.Contains(part, StringComparison.Ordinal));

    private static string CookieWord(string header)
    {
        var word = "none";
        foreach (var pair in header.Split(';', ','))
        {
            var at = pair.IndexOf('=');
            if (at < 1 || string.IsNullOrWhiteSpace(pair[(at + 1)..])) continue;
            var name = pair[..at].Trim().ToLowerInvariant();
            if (name.Length == 0 || Has(name, NotASignIn)) continue;
            if (EverydayCookies.Any(start => name.StartsWith(start, StringComparison.Ordinal))) continue;
            var session = Has(name, SessionCookie) || name == "sid"
                || SidEndings.Any(end => name.EndsWith(end, StringComparison.Ordinal));
            if (session && !Has(name, VisitorCookie)) return "cookie";
            word = "unsure";
        }
        return word;
    }

    private static string QueryWord(string query)
    {
        var word = "none";
        foreach (var pair in query.TrimStart('?').Split('&'))
        {
            var at = pair.IndexOf('=');
            if (at < 1 || at == pair.Length - 1) continue;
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
            if (!string.IsNullOrWhiteSpace(value)) sent[name.ToLowerInvariant()] = value.Trim();
        }

        var authorization = sent.GetValueOrDefault("authorization", "").ToLowerInvariant().Split(' ', 2);
        if (authorization.Length == 2)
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
        var maybe = sent.Keys.Any(name => Has(name, MaybeHeader) && !Has(name, NotASignIn));
        return maybe || byQuery == "unsure" || byCookie == "unsure" ? "unsure" : "none";
    }
}
