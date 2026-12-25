package com.apiglimpse;

import java.math.BigInteger;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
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

  /** Deep enough for JSON:API and GraphQL answers. */
  static final int MAX_DEPTH = 12;
  static final int MAX_KEYS = 200;
  /** Things described per body, however it is nested. The rest is cut off, so a big answer can't cost much. */
  static final int MAX_NODES = 2000;

  private static final Pattern RE_EMAIL = Pattern.compile("[^\\s@]+@[^\\s@]+\\.[^\\s@]+");
  private static final Pattern RE_JWT =
      Pattern.compile("(?:Bearer\\s+)?eyJ[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+\\.[A-Za-z0-9_-]+");
  /** A mailbox of a company, not of a person (RFC 2142 and the usual others). */
  private static final Pattern RE_OFFICE_MAIL = Pattern.compile(
      "(info|contact|hello|help|support|sales|marketing|office|team|service|billing|press|jobs|privacy|legal"
          + "|security|abuse|admin|postmaster|webmaster|feedback|no-?reply|do-?not-?reply)@",
      Pattern.CASE_INSENSITIVE);
  private static final Pattern RE_SSN =
      Pattern.compile("(?!000|666|9)[0-9]{3}-(?!00)[0-9]{2}-(?!0000)[0-9]{4}");
  /** Hidden before it got here: ***-**-1234, xxxx. */
  private static final Pattern RE_MASKED =
      Pattern.compile("(?:[\\s().-]*[*xX.\u2022\u25cf]){3}[\\s().*xX\u2022\u25cf-]*[A-Za-z0-9]{0,4}");
  private static final Pattern RE_LONG_NUMBER = Pattern.compile("[0-9][0-9 -]{11,29}[0-9]");
  /** How card numbers start and how long they are then. Without it 1 in 10 long numbers looks like a card. */
  private static final Pattern RE_CARD = Pattern.compile(
      "4[0-9]{15}" // Visa
          + "|(?:5[1-5]|222[1-9]|22[3-9]|2[3-6]|27[01]|2720)[0-9]*(?<=^[0-9]{16})" // Mastercard
          + "|3[47][0-9]{13}" // American Express
          + "|(?:6011|65|64[4-9])[0-9]*(?<=^[0-9]{16})" // Discover
          + "|(?:30[0-5]|36|3[89])[0-9]*(?:(?<=^[0-9]{14})|(?<=^[0-9]{16}))" // Diners
          + "|35(?:2[89]|[3-8])[0-9]*(?<=^[0-9]{16})" // JCB
          + "|62[0-9]{14,17}"); // UnionPay
  private static final Pattern RE_PHONE = Pattern.compile("\\+?[0-9\\s().-]{7,20}");
  private static final Pattern RE_US_PHONE =
      Pattern.compile("(1[ .-])?(\\([0-9]{3}\\) ?|[0-9]{3}[ .-])[0-9]{3}[ .-][0-9]{4}");
  /** Names that say a number is a phone. */
  private static final Pattern RE_PHONE_NAME = Pattern.compile(
      "phone|mobile|cell|whatsapp|fax|(^|[^a-z])(tel|sms|msisdn)([^a-z]|$)", Pattern.CASE_INSENSITIVE);
  private static final Pattern RE_PLAIN = Pattern.compile("\\+?[0-9\\s().-]+");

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

  /** "card", or "digits" for another number that is as long: a field with both kinds holds no cards. */
  private static String longNumber(String v) {
    if (!RE_LONG_NUMBER.matcher(v).matches()) {
      return null;
    }
    String digits = v.replaceAll("[ -]", "");
    if (digits.length() < 14 || digits.length() > 19) {
      return null;
    }
    int sum = 0;
    for (int i = 0; i < digits.length(); i++) {
      int d = (digits.charAt(digits.length() - 1 - i) - '0') * (i % 2 == 1 ? 2 : 1);
      sum += d > 9 ? d - 9 : d;
    }
    return sum % 10 == 0 && RE_CARD.matcher(digits).matches() ? "card" : "digits";
  }

  /** +1 612 555 0142 and (612) 555-0142 are phones. Other digits only when the name says so. */
  private static boolean isPhone(String v, String name) {
    if (!RE_PHONE.matcher(v).matches()) {
      return false;
    }
    int digits = v.replaceAll("[^0-9]", "").length();
    if (digits > 15) {
      return false;
    }
    if (RE_PHONE_NAME.matcher(name).find()) {
      return digits >= 7;
    }
    return (v.startsWith("+") && digits >= 10) || RE_US_PHONE.matcher(v).matches();
  }

  /** What kind of value this looks like, or null, decided inside the customer's app. */
  public static String detectFormat(String v) {
    return detectFormat(v, "");
  }

  /**
   * email, jwt, ssn, card, phone; "masked" and "empty" for nothing to protect; "digits" for a long
   * number that is no card. The name of the field: a bare number is only a phone when it says so.
   */
  static String detectFormat(String v, String name) {
    if (v.isEmpty()) {
      return "empty";
    }
    if (v.length() <= 40 && RE_MASKED.matcher(v).matches()) {
      return "masked";
    }
    if (v.length() <= 320 && RE_EMAIL.matcher(v).matches() && !RE_OFFICE_MAIL.matcher(v).lookingAt()) {
      return "email";
    }
    if (RE_JWT.matcher(v).lookingAt()) {
      return "jwt";
    }
    if (RE_SSN.matcher(v).matches()) {
      return "ssn";
    }
    return isPhone(v, name) ? "phone" : longNumber(v);
  }

  private static boolean isSensitive(Object format) {
    return format != null && !Set.of("empty", "masked", "digits").contains(format);
  }

  /** A whole number as text, or null. */
  private static String digitsOf(Object value) {
    if (value instanceof Integer || value instanceof Long || value instanceof Short
        || value instanceof Byte || value instanceof BigInteger) {
      return value.toString();
    }
    if (value instanceof Number n) {
      double d = n.doubleValue();
      return d == Math.rint(d) && Math.abs(d) < Long.MAX_VALUE ? Long.toString((long) d) : null;
    }
    return null;
  }

  /** The same email or phone, also when it is written another way. */
  private static String plain(String value) {
    String text = value.trim().toLowerCase(Locale.ROOT);
    String digits = text.replaceAll("[^0-9]", "");
    return digits.length() >= 10 && RE_PLAIN.matcher(text).matches() ? digits.substring(digits.length() - 10) : text;
  }

  /**
   * Every text and long number in a request body, to recognize it in the answer. Stays in memory
   * for one request.
   */
  static Set<String> valuesIn(Object body) {
    Set<String> found = new HashSet<>();
    collect(body, found, 0);
    return found;
  }

  private static void collect(Object body, Set<String> found, int depth) {
    if (found.size() >= 200 || depth > MAX_DEPTH) {
      return;
    }
    if (body instanceof Map<?, ?> map) {
      map.values().stream().limit(MAX_KEYS).forEach(one -> collect(one, found, depth + 1));
    } else if (body instanceof List<?> list) {
      list.stream().limit(MAX_KEYS).forEach(one -> collect(one, found, depth + 1));
    } else {
      String text = body instanceof String s ? s : digitsOf(body);
      if (text != null && text.trim().length() >= 5) {
        found.add(plain(text));
      }
    }
  }

  /**
   * Describe a JSON body: field names, types and, for sensitive-looking values, a format such as
   * "email". The values themselves are never part of the result. Used alone it has no memory, so
   * every field name we don't know becomes {key}.
   */
  public static Map<String, Object> shapeBody(Object body) {
    return shapeBody(body, FieldNames.Look.NO_MEMORY, Set.of());
  }

  /**
   * sent: valuesIn(request body). What the caller sent and gets back is marked, because it tells
   * them nothing new.
   */
  static Map<String, Object> shapeBody(Object body, FieldNames.Look look, Set<String> sent) {
    return new Shaper(look, sent).describe(body, "", "", 0);
  }

  private static final class Shaper {
    private final FieldNames.Look look;
    private final Set<String> sent;
    private int left = MAX_NODES;

    Shaper(FieldNames.Look look, Set<String> sent) {
      this.look = look;
      this.sent = sent;
    }

    private Map<String, Object> scalar(String type, String value, String name) {
      Map<String, Object> out = typed(type);
      String format = detectFormat(value, name);
      if (format != null) {
        out.put("format", format);
      }
      if (!sent.isEmpty() && sent.contains(plain(value))) {
        out.put("sent", true);
      }
      return out;
    }

    Map<String, Object> describe(Object body, String name, String where, int depth) {
      left--;
      if (body == null) {
        return typed("null");
      }
      if (left < 0) {
        return typed("truncated");
      }
      if (body instanceof String s) {
        return scalar("string", s, name);
      }
      if (body instanceof Boolean) {
        return typed("boolean");
      }
      if (body instanceof Number) {
        String digits = digitsOf(body);
        return digits == null ? typed("number") : scalar("integer", digits, name);
      }
      if (!(body instanceof List<?> || body instanceof Map<?, ?>)) {
        return typed("unknown");
      }
      if (depth >= MAX_DEPTH) {
        return typed("truncated");
      }

      if (body instanceof List<?> list) {
        // Every row counts, but rows that look the same are described once.
        Set<Object> items = new LinkedHashSet<>();
        for (Object item : list) {
          if (left <= 0) {
            break;
          }
          items.add(describe(item, name, where + "[]", depth + 1));
        }
        Map<String, Object> out = typed("array");
        out.put("length", list.size());
        out.put("items", new ArrayList<>(items));
        return out;
      }

      Map<?, ?> map = (Map<?, ?>) body;
      Map<String, Object> properties = new LinkedHashMap<>();
      List<String> keys = map.keySet().stream().limit(MAX_KEYS).map(String::valueOf).toList();
      Iterator<String> names = FieldNames.toSend(keys, look.at(where)).iterator();
      for (Map.Entry<?, ?> entry : map.entrySet()) {
        if (!names.hasNext()) {
          break;
        }
        // Maps keyed by an email, a card number or a person: the key is a value too.
        String key = String.valueOf(entry.getKey());
        String shown = names.next();
        String format = detectFormat(key);
        shown = isSensitive(format) ? "{" + format + "}" : shown;
        Map<String, Object> shape = describe(entry.getValue(), key, where + "." + shown, depth + 1);
        // Several keys can become one {key}: an email among them must not get lost.
        if (!(properties.get(shown) instanceof Map<?, ?> old && isSensitive(old.get("format")))
            || isSensitive(shape.get("format"))) {
          properties.put(shown, shape);
        }
      }
      Map<String, Object> out = typed("object");
      out.put("properties", properties);
      out.put("truncatedKeys", map.size() > MAX_KEYS);
      return out;
    }
  }

  private static Map<String, Object> typed(String type) {
    Map<String, Object> m = new LinkedHashMap<>();
    m.put("type", type);
    return m;
  }
}
