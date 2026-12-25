package com.apiglimpse;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/** Data used as a field name must not leave the app — mirrors packages/shared/src/fieldNames.js. */
final class FieldNames {

  private enum Kind {
    /** Made of common words. */
    ORDINARY,
    /** A field name we don't know, or a name such as "jane". */
    NEW,
    /** Can't be a field name: codes, dates, slugs, other alphabets. */
    DATA
  }

  private static final Set<String> WORDS =
      new HashSet<>(Arrays.asList((Words.PATH + " " + Words.FIELD).trim().split("\\s+")));

  /** gizmoId, gizmo_count, isGizmo: a field name, whatever a gizmo is. */
  private static final Set<String> ENDINGS = Set.of(
      ("id ids at by on code count type date time url uri key ref number no name amount total status"
          + " flag enabled index size").split(" "));
  private static final Set<String> BEGINNINGS = Set.of("is has can num min max total".split(" "));
  private static final Pattern DIGITS = Pattern.compile("[0-9]+");

  private FieldNames() {}

  private static Kind kindOf(String key) {
    String[] parts = key.replaceAll("^[$@_]+", "").replaceAll("([a-z])([A-Z])", "$1_$2")
        .toLowerCase(Locale.ROOT).split("[-_.:/ ]", -1);
    if (key.length() > 40) {
      return Kind.DATA;
    }
    if (Arrays.stream(parts)
        .allMatch(p -> WORDS.contains(p) || WORDS.contains(p.replaceAll("[0-9]{1,2}$", "")))) {
      return Kind.ORDINARY;
    }
    if (!key.matches("[$@_]*[A-Za-z][A-Za-z0-9_]*")) {
      return Kind.DATA;
    }
    int groups = 0;
    int digits = 0;
    Matcher m = DIGITS.matcher(key.replaceAll("(?i)(sha|iso|[reh]s)[0-9]{3,4}", ""));
    while (m.find()) {
      groups++;
      digits += m.end() - m.start();
    }
    if (groups > 1 || digits > 2) {
      return Kind.DATA;
    }
    boolean isField = parts.length > 1
        && (ENDINGS.contains(parts[parts.length - 1]) || BEGINNINGS.contains(parts[0]));
    return isField ? Kind.ORDINARY : Kind.NEW;
  }

  /**
   * {"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know stays only
   * when most of its neighbours are ordinary field names and none of them is data.
   */
  static List<String> toSend(List<String> keys) {
    List<Kind> kinds = keys.stream().map(FieldNames::kindOf).toList();
    long unknown = kinds.stream().filter(Kind.NEW::equals).count();
    long ordinary = kinds.stream().filter(Kind.ORDINARY::equals).count();
    boolean isMap = kinds.contains(Kind.DATA) || unknown >= ordinary;
    List<String> out = new ArrayList<>();
    for (int i = 0; i < keys.size(); i++) {
      boolean hide = kinds.get(i) == Kind.DATA || (kinds.get(i) == Kind.NEW && isMap);
      out.add(hide ? "{key}" : keys.get(i));
    }
    return out;
  }
}
