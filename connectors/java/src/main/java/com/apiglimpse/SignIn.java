package com.apiglimpse;

import java.util.Arrays;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * How the caller of one request signed in, as one word. Only the word is ever sent. Mirrors
 * packages/shared/src/signIn.js, where the words are explained; both are tested against
 * fixtures/sign-in.json.
 */
final class SignIn {

  private static final List<String> API_KEY_HEADERS =
      List.of("x-api-key", "x-apikey", "api-key", "apikey", "x-auth-token", "x-access-token");
  private static final List<String> API_KEY_SCHEMES = List.of("apikey", "api-key", "token");
  private static final List<String> API_KEY_QUERY = List.of("api_key", "api-key", "apikey", "access_token");
  private static final List<String> UNSURE_QUERY = List.of("key", "token", "auth", "jwt", "sig", "signature");
  /** Whole words in a header name, so x-design-version is not a signature. */
  private static final List<String> MAYBE_WORDS = List.of(
      "sign", "signed", "signature", "key", "apikey", "jwt", "user", "userid", "username", "cert", "certificate",
      "principal", "license", "licence", "credential", "credentials", "identity", "sid");
  /** Also as a part of a word: x-authtoken, x-sessionid. */
  private static final List<String> MAYBE_PARTS = List.of("token", "auth", "session", "secret", "passw", "init-data", "dpop");
  /** Added by hosts to every request. */
  private static final List<String> HOST_HEADERS = List.of("x-vercel-", "sec-");
  /** Words in names of headers that are often long, but say nothing about who is calling. */
  private static final Set<String> NOT_ABOUT_WHO = Set.of(
      "accept", "agent", "ua", "trace", "traceparent", "tracestate", "traceid", "baggage", "span", "b3",
      "request", "correlation", "id", "etag", "match", "range", "referer", "origin", "url", "uri", "path",
      "host", "forwarded", "via", "version", "build", "content", "digest", "tree", "action", "rsc", "cookie",
      "sentry", "newrelic", "datadog", "fingerprint", "device", "client");
  private static final Pattern UUID =
      Pattern.compile("[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", Pattern.CASE_INSENSITIVE);
  private static final Pattern LONG_RUN = Pattern.compile("[A-Za-z0-9+/_-]{32,}");
  private static final Pattern STARTS_AS_JWT = Pattern.compile("^eyJ[\\w-]+\\.[\\w-]+\\.");
  /** What web apps send when there is no sign-in: "Bearer null", or a user name and password that are empty. */
  private static final List<String> NO_VALUE =
      List.of("null", "undefined", "none", "nil", "false", "nan", "[object", "og==");

  /** Sent by browsers and libraries whether or not anyone is signed in. */
  private static final List<String> NOT_A_SIGN_IN = List.of(
      "csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url", "user-agent");
  private static final List<String> EVERYDAY_COOKIES = List.of(
      "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
      "mp_", "amp_", "ph_",
      "intercom", "hubspot", "messagesutk", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n");
  private static final List<String> SESSION_COOKIE =
      List.of("session", "sessid", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies");
  private static final List<String> VISITOR_COOKIE = List.of("anon", "guest", "visitor");

  private static final Pattern SESSION_NAME = Pattern.compile("(^|[._-])(sess|sid$)");
  private static final Pattern PLAIN_ID = Pattern.compile("[._-]id$");
  private static final Pattern PERSON_ID =
      Pattern.compile("user|account|acct|member|customer|client|login|emp|person|uid");

  private SignIn() {}

  private static boolean isValue(String text) {
    return !text.isBlank() && !NO_VALUE.contains(text.trim().toLowerCase(Locale.ROOT).split("\\s+")[0]);
  }

  /** An author is not a sign-in, and "unauth" says there is none. "authorized" stays. */
  private static String withoutAuthor(String name) {
    return name.replace("authoriz", "authz").replace("author", "").replace("unauth", "");
  }

  private static boolean isMaybeHeader(String name) {
    if (has(name, NOT_A_SIGN_IN) || HOST_HEADERS.stream().anyMatch(name::startsWith)) {
      return false;
    }
    String plain = withoutAuthor(name);
    return has(plain, MAYBE_PARTS) || Arrays.stream(plain.split("[-_.]")).anyMatch(MAYBE_WORDS::contains);
  }

  /** A long value that was made by a computer, such as a signature, under a name that we don't know. */
  private static boolean isMaybeValue(String name, String value) {
    if (value.length() < 32 || HOST_HEADERS.stream().anyMatch(name::startsWith)) {
      return false;
    }
    if (STARTS_AS_JWT.matcher(value).find()) {
      return true;
    }
    if (Arrays.stream(name.split("[-_.]")).anyMatch(NOT_ABOUT_WHO::contains)) {
      return false;
    }
    return LONG_RUN.matcher(UUID.matcher(value).replaceAll(" ")).results().map(run -> run.group()).anyMatch(run ->
        run.replaceAll("[^0-9]", "").length() >= 4 && run.replaceAll("[^A-Za-z]", "").length() >= 4);
  }

  private static boolean has(String text, List<String> parts) {
    return parts.stream().anyMatch(text::contains);
  }

  private static String cookieWord(String header) {
    String word = "none";
    for (String pair : header.split("[;,]")) {
      int at = pair.indexOf('=');
      if (at < 1 || !isValue(pair.substring(at + 1))) {
        continue;
      }
      String name = withoutAuthor(
          pair.substring(0, at).trim().toLowerCase(Locale.ROOT).replaceFirst("^__(host|secure)-", ""));
      if (name.isEmpty() || has(name, NOT_A_SIGN_IN) || EVERYDAY_COOKIES.stream().anyMatch(name::startsWith)) {
        continue;
      }
      boolean session = has(name, SESSION_COOKIE) || SESSION_NAME.matcher(name).find();
      if (session && !has(name, VISITOR_COOKIE)) {
        return "cookie";
      }
      // Names that start with _ belong to analytics and ads. The id of a visit, a device or an ad
      // click is no sign-in either: "user_id" could be one, "assessment_id" is not.
      boolean plainId = PLAIN_ID.matcher(name).find() && !PERSON_ID.matcher(name).find();
      if (session || !(name.startsWith("_") || plainId)) {
        word = "unsure";
      }
    }
    return word;
  }

  private static String queryWord(String query) {
    String word = "none";
    for (String pair : query.split("&")) {
      int at = pair.indexOf('=');
      if (at < 1 || !isValue(pair.substring(at + 1))) {
        continue;
      }
      String name = pair.substring(0, at).toLowerCase(Locale.ROOT);
      if (has(name, NOT_A_SIGN_IN)) {
        continue;
      }
      if (API_KEY_QUERY.contains(name)) {
        return "api_key";
      }
      if (UNSURE_QUERY.contains(name) || name.endsWith("signature") || name.endsWith("token")) {
        word = "unsure";
      }
    }
    return word;
  }

  /** query: the part of the address after "?", or null. user: the app itself says there is a user. */
  static String observe(Map<String, String> headers, String query, boolean user) {
    Map<String, String> sent = new HashMap<>();
    headers.forEach((name, value) -> {
      if (name != null && value != null && isValue(value)) {
        sent.put(name.toLowerCase(Locale.ROOT), value.trim());
      }
    });

    String[] authorization = sent.getOrDefault("authorization", "").toLowerCase(Locale.ROOT).split("\\s+", 2);
    if (authorization.length == 2 && !isValue(authorization[1])) {
      sent.remove("authorization");
    } else if (authorization.length == 2) {
      if (authorization[0].equals("bearer") || authorization[0].equals("basic")) {
        return authorization[0];
      }
      if (API_KEY_SCHEMES.contains(authorization[0])) {
        return "api_key";
      }
    }
    if (API_KEY_HEADERS.stream().anyMatch(sent::containsKey)) {
      return "api_key";
    }
    String byQuery = queryWord(query == null ? "" : query);
    if (byQuery.equals("api_key")) {
      return byQuery;
    }
    String byCookie = cookieWord(sent.getOrDefault("cookie", ""));
    if (byCookie.equals("cookie")) {
      return byCookie;
    }
    if (user) {
      return "user";
    }
    boolean maybe = sent.entrySet().stream()
        .anyMatch(header -> isMaybeHeader(header.getKey()) || isMaybeValue(header.getKey(), header.getValue()));
    return maybe || byQuery.equals("unsure") || byCookie.equals("unsure") ? "unsure" : "none";
  }
}
