package com.apiglimpse;

import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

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
  private static final List<String> MAYBE_HEADER = List.of("sign", "token", "key", "auth", "jwt");

  /** Sent by browsers and libraries whether or not anyone is signed in. */
  private static final List<String> NOT_A_SIGN_IN = List.of(
      "csrf", "xsrf", "antiforgery", "idempotency", "websocket", "authority", "callback-url");
  private static final List<String> EVERYDAY_COOKIES = List.of(
      "_ga", "_gid", "_gcl", "_fb", "_hj", "_pk_", "_ym", "__utm", "__cf", "_cf", "cf_", "__stripe", "ajs_",
      "mp_", "amp_", "ph_", "intercom", "optanon", "cookie", "consent", "theme", "lang", "locale", "i18n");
  private static final List<String> SESSION_COOKIE =
      List.of("sess", "auth", "token", "jwt", "identity", "remember", "aspnetcore.cookies");
  private static final List<String> VISITOR_COOKIE = List.of("anon", "guest", "visitor");

  private SignIn() {}

  private static boolean has(String text, List<String> parts) {
    return parts.stream().anyMatch(text::contains);
  }

  private static String cookieWord(String header) {
    String word = "none";
    for (String pair : header.split("[;,]")) {
      int at = pair.indexOf('=');
      if (at < 1 || pair.substring(at + 1).isBlank()) {
        continue;
      }
      String name = pair.substring(0, at).trim().toLowerCase(Locale.ROOT);
      if (name.isEmpty() || has(name, NOT_A_SIGN_IN) || EVERYDAY_COOKIES.stream().anyMatch(name::startsWith)) {
        continue;
      }
      boolean session = has(name, SESSION_COOKIE) || name.equals("sid") || name.endsWith(".sid")
          || name.endsWith("_sid") || name.endsWith("-sid");
      if (session && !has(name, VISITOR_COOKIE)) {
        return "cookie";
      }
      word = "unsure";
    }
    return word;
  }

  private static String queryWord(String query) {
    String word = "none";
    for (String pair : query.split("&")) {
      int at = pair.indexOf('=');
      if (at < 1 || at == pair.length() - 1) {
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
      if (name != null && value != null && !value.isBlank()) {
        sent.put(name.toLowerCase(Locale.ROOT), value.trim());
      }
    });

    String[] authorization = sent.getOrDefault("authorization", "").toLowerCase(Locale.ROOT).split("\\s+", 2);
    if (authorization.length == 2) {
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
    boolean maybe = sent.keySet().stream().anyMatch(name -> has(name, MAYBE_HEADER) && !has(name, NOT_A_SIGN_IN));
    return maybe || byQuery.equals("unsure") || byCookie.equals("unsure") ? "unsure" : "none";
  }
}
