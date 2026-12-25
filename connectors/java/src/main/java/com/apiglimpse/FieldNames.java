package com.apiglimpse;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.function.Predicate;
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

  /** For a place in a body and a name there: is this name a field? */
  interface Look {
    Look NO_MEMORY = where -> name -> false;

    Predicate<String> at(String where);
  }

  private static final class Seen {
    int count;
    long last;
  }

  private static final class Place {
    int requests;
    long last;
    final Map<String, Seen> names = new HashMap<>();
  }

  /**
   * Which unknown names keep coming back in the same place of the same endpoint: a field does, a
   * person's name used as a key mostly doesn't. Explained in packages/shared/src/fieldNames.js.
   */
  static final class Memory {
    private static final int ENOUGH = 5;
    private static final int HALVE_AT = 100;
    private static final int MAX_PLACES = 2000;
    private static final int MAX_NAMES = 50;

    private final Map<String, Place> places = new HashMap<>();
    private long requests;

    /** Call once per request or answer. */
    synchronized Look look(String endpoint) {
      long request = ++requests;
      return where -> {
        Place place = visit(endpoint + " " + where, request);
        return name -> isField(place, name, request);
      };
    }

    private synchronized Place visit(String key, long request) {
      if (!places.containsKey(key) && places.size() >= MAX_PLACES) {
        places.clear();
      }
      Place place = places.computeIfAbsent(key, k -> new Place());
      if (place.last != request) {
        place.last = request;
        place.requests++;
        if (place.requests >= HALVE_AT) {
          place.requests /= 2;
          place.names.values().forEach(seen -> seen.count /= 2);
          place.names.values().removeIf(seen -> seen.count == 0);
        }
      }
      return place;
    }

    private synchronized boolean isField(Place place, String name, long request) {
      // Too many different names for one place: this is data. Forget them and start again.
      if (!place.names.containsKey(name) && place.names.size() >= MAX_NAMES) {
        place.names.clear();
      }
      Seen seen = place.names.computeIfAbsent(name, n -> new Seen());
      if (seen.last != request) {
        seen.last = request;
        seen.count++;
      }
      return seen.count >= ENOUGH && seen.count * 2 >= place.requests;
    }
  }

  /**
   * {"jane": 1, "bob": 2} is data used as names: both become {key}. A name we don't know is only sent
   * when most of its neighbours are ordinary field names, none of them is data, and it keeps coming
   * back.
   */
  static List<String> toSend(List<String> keys, Predicate<String> isField) {
    List<Kind> kinds = keys.stream().map(FieldNames::kindOf).toList();
    long unknown = kinds.stream().filter(Kind.NEW::equals).count();
    long ordinary = kinds.stream().filter(Kind.ORDINARY::equals).count();
    boolean isMap = kinds.contains(Kind.DATA) || unknown >= ordinary;
    List<String> out = new ArrayList<>();
    for (int i = 0; i < keys.size(); i++) {
      boolean send = kinds.get(i) == Kind.ORDINARY
          || (kinds.get(i) == Kind.NEW && !isMap && isField.test(keys.get(i)));
      out.add(send ? keys.get(i) : "{key}");
    }
    return out;
  }
}
