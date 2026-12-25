package com.apiglimpse;

import java.util.Arrays;
import java.util.Collection;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;

/**
 * Labels a caller can fill in freely, only sent when they are on a list — mirrors
 * packages/shared/src/labels.js.
 */
final class Labels {

  private static final Set<String> METHODS = setOf(Words.METHODS);
  private static final Set<String> CONTENT_TYPES = setOf(Words.CONTENT_TYPES);
  private static final Set<String> HEADER_WORDS = setOf(Words.PATH + " " + Words.FIELD + " " + Words.HEADER);
  private static final int MAX_HEADER_NAMES = 60;

  private Labels() {}

  private static Set<String> setOf(String words) {
    return new HashSet<>(Arrays.asList(words.trim().split("\\s+")));
  }

  static String method(String value) {
    String method = value == null || value.isBlank() ? "GET" : value.toUpperCase(Locale.ROOT);
    return METHODS.contains(method) ? method : "OTHER";
  }

  /** Null for none, "other" for one we don't know. */
  static String contentType(String value) {
    String type = value == null ? "" : value.split(";", 2)[0].trim().toLowerCase(Locale.ROOT);
    if (type.isEmpty()) {
      return null;
    }
    return CONTENT_TYPES.contains(type) ? type : "other";
  }

  /** Those made of words we know. */
  static List<String> headerNames(Collection<String> names) {
    return names.stream()
        .map(name -> name == null ? "" : name.toLowerCase(Locale.ROOT))
        .filter(name -> HEADER_WORDS.containsAll(Arrays.asList(name.split("[-_]", -1))))
        .limit(MAX_HEADER_NAMES)
        .toList();
  }

  /** The name as the customer wrote it in API_SENSOR_CALLERS, null when it isn't there. */
  static String callerName(String value, String callers) {
    if (value == null || value.isBlank() || callers == null) {
      return null;
    }
    return Arrays.stream(callers.split(",")).map(String::trim)
        .filter(value.trim()::equalsIgnoreCase).findFirst().orElse(null);
  }
}
