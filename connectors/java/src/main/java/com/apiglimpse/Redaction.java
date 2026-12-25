package com.apiglimpse;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * What leaves the app: field names, types and formats, never values. Mirrors
 * packages/shared/src/redaction.js; both are tested against fixtures/no-values.json.
 */
public final class Redaction {

  public static final int ENVELOPE_VERSION = 1;

  /** Headers that carry credentials (their values never leave the app; names do). */
  public static final Set<String> SENSITIVE_HEADER_NAMES = Set.of(
      "authorization",
      "cookie",
      "set-cookie",
      "x-api-key",
      "x-auth-token",
      "proxy-authorization"
  );

  static final int MAX_DEPTH = 4;
  static final int MAX_KEYS = 40;
  static final int MAX_ARRAY_ITEMS = 5;

  private static final Pattern RE_EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
  private static final Pattern RE_JWT =
      Pattern.compile("(?:Bearer\\s+)?eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+");
  private static final Pattern RE_SSN = Pattern.compile("[0-9]{3}-[0-9]{2}-[0-9]{4}");
  private static final Pattern RE_CARD = Pattern.compile("[0-9 -]{13,30}");
  private static final Pattern RE_CARD_DIGITS = Pattern.compile("[2-6][0-9]{12,18}");
  private static final Pattern RE_PHONE = Pattern.compile("\\+?[0-9\\s().-]{10,20}");

  private Redaction() {}

  /**
   * The content type, credentials as "[REDACTED]" so it is clear they were there, no others.
   * Keys are lowercased.
   */
  public static Map<String, String> redactHeaders(Map<String, String> headers) {
    Map<String, String> out = new LinkedHashMap<>();
    if (headers == null) {
      return out;
    }
    for (Map.Entry<String, String> entry : headers.entrySet()) {
      String key = entry.getKey() == null ? "" : entry.getKey().toLowerCase(Locale.ROOT);
      if (SENSITIVE_HEADER_NAMES.contains(key)) {
        out.put(key, "[REDACTED]");
      } else if (key.equals("content-type") && Labels.contentType(entry.getValue()) != null) {
        out.put(key, Labels.contentType(entry.getValue()));
      }
    }
    return out;
  }

  /** 13 to 19 digits that start like a card and pass its check digit. */
  private static boolean isCard(String v) {
    if (!RE_CARD.matcher(v).matches()) {
      return false;
    }
    String digits = v.replaceAll("[ -]", "");
    if (!RE_CARD_DIGITS.matcher(digits).matches()) {
      return false;
    }
    int sum = 0;
    for (int i = 0; i < digits.length(); i++) {
      int d = (digits.charAt(digits.length() - 1 - i) - '0') * (i % 2 == 1 ? 2 : 1);
      sum += d > 9 ? d - 9 : d;
    }
    return sum % 10 == 0;
  }

  private static boolean isPhone(String v) {
    int digits = v.replaceAll("[^0-9]", "").length();
    return digits >= 10 && digits <= 15 && RE_PHONE.matcher(v).matches();
  }

  /**
   * What kind of sensitive value this looks like, or null, decided inside the customer's app.
   */
  public static String detectFormat(String v) {
    if (v.length() <= 320 && RE_EMAIL.matcher(v).matches()) {
      return "email";
    }
    if (RE_JWT.matcher(v).lookingAt()) {
      return "jwt";
    }
    if (RE_SSN.matcher(v).matches()) {
      return "ssn";
    }
    if (isCard(v)) {
      return "card";
    }
    return isPhone(v) ? "phone" : null;
  }

  /**
   * Describe a JSON body: field names, types and, for sensitive-looking values, a format such as
   * "email". The values themselves are never part of the result. Used alone it has no memory, so
   * every field name we don't know becomes {key}.
   */
  public static Map<String, Object> shapeBody(Object body) {
    return shapeBody(body, FieldNames.Look.NO_MEMORY, "", 0);
  }

  static Map<String, Object> shapeBody(Object body, FieldNames.Look look, String where, int depth) {
    if (body == null) {
      return typed("null", null);
    }
    if (depth >= MAX_DEPTH) {
      return typed("truncated", null);
    }
    if (body instanceof String s) {
      return typed("string", detectFormat(s));
    }
    if (body instanceof Boolean) {
      return typed("boolean", null);
    }
    if (body instanceof Integer || body instanceof Long || body instanceof Short
        || body instanceof Byte || body instanceof BigInteger) {
      return shapeInteger(body.toString());
    }
    if (body instanceof Number n) {
      double d = n.doubleValue();
      return d == Math.rint(d) && Math.abs(d) < Long.MAX_VALUE
          ? shapeInteger(Long.toString((long) d))
          : typed("number", null);
    }

    if (body instanceof List<?> list) {
      List<Object> items = new ArrayList<>();
      for (Object item : list.subList(0, Math.min(list.size(), MAX_ARRAY_ITEMS))) {
        items.add(shapeBody(item, look, where + "[]", depth + 1));
      }
      Map<String, Object> out = typed("array", null);
      out.put("length", list.size());
      out.put("items", items);
      return out;
    }

    if (body instanceof Map<?, ?> map) {
      Map<String, Object> properties = new LinkedHashMap<>();
      List<String> keys = map.keySet().stream().limit(MAX_KEYS).map(String::valueOf).toList();
      Iterator<String> names = FieldNames.toSend(keys, look.at(where)).iterator();
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (!names.hasNext()) {
          break;
        }
        // Maps keyed by an email, a card number or a person: the key is a value too.
        String name = names.next();
        String format = detectFormat(String.valueOf(entry.getKey()));
        name = format == null ? name : "{" + format + "}";
        Map<String, Object> shape = shapeBody(entry.getValue(), look, where + "." + name, depth + 1);
        // Several keys can become one {key}: an email among them must not get lost.
        if (!(properties.get(name) instanceof Map<?, ?> old && old.containsKey("format"))
            || shape.containsKey("format")) {
          properties.put(name, shape);
        }
      }
      Map<String, Object> out = typed("object", null);
      out.put("properties", properties);
      out.put("truncatedKeys", map.size() > MAX_KEYS);
      return out;
    }

    return typed("unknown", null);
  }

  /** A bare number is only ever a card: ten digits are more often a timestamp than a phone. */
  private static Map<String, Object> shapeInteger(String digits) {
    return typed("integer", isCard(digits) ? "card" : null);
  }

  private static Map<String, Object> typed(String type, String format) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("type", type);
    if (format != null) {
      m.put("format", format);
    }
    return m;
  }
}
