package com.apiglimpse;

import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Labels a caller can fill in freely, only sent in a safe format — mirrors
 * packages/shared/src/labels.js.
 */
final class Labels {

  private static final Pattern SERVICE_NAME = Pattern.compile("[A-Za-z][A-Za-z0-9._/-]{0,63}");
  private static final Pattern CONTENT_TYPE = Pattern.compile(
      "(application|audio|font|image|message|model|multipart|text|video)/[a-z][a-z0-9.+_-]{0,79}");
  private static final Pattern HEADER_NAME = Pattern.compile("[a-z][a-z0-9_-]{0,63}");
  private static final int MAX_HEADER_NAMES = 60;

  private Labels() {}

  /** More than four digits is an ID, a phone number or a code, not a version. */
  private static boolean fits(Pattern pattern, String text) {
    return pattern.matcher(text).matches() && text.replaceAll("[^0-9]", "").length() <= 4;
  }

  static String serviceName(String value) {
    String name = value == null ? "" : value.trim();
    return fits(SERVICE_NAME, name) ? name : null;
  }

  static String contentType(String value) {
    String type = value == null ? "" : value.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
    return fits(CONTENT_TYPE, type) ? type : null;
  }

  static List<String> headerNames(Collection<String> names) {
    return names.stream()
        .map(name -> name == null ? "" : name.toLowerCase(Locale.ROOT))
        .filter(name -> fits(HEADER_NAME, name))
        .limit(MAX_HEADER_NAMES)
        .toList();
  }
}
