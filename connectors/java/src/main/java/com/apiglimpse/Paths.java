package com.apiglimpse;

import jakarta.servlet.http.HttpServletRequest;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.springframework.beans.factory.BeanFactoryUtils;
import org.springframework.context.ApplicationContext;
import org.springframework.core.annotation.AnnotationAwareOrderComparator;
import org.springframework.web.context.support.WebApplicationContextUtils;
import org.springframework.web.servlet.HandlerMapping;
import org.springframework.web.util.ServletRequestPathUtils;

/** What leaves the app for a path — mirrors packages/shared/src/paths.js. Never the path itself. */
final class Paths {

  /** Sent instead of a path when the app has no route for it. */
  static final String UNMATCHED = "unmatched";

  private static final Set<String> WORDS = Set.of(Words.PATH.trim().split("\\s+"));
  private static final Pattern UUID = Pattern.compile("(?i)[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}");

  private Paths() {}

  private static String cleanSegment(String raw, String previous) {
    String segment = raw.split(";", 2)[0]; // servers may put a session ID there: /cart;jsessionid=1A2B
    try {
      segment = URLDecoder.decode(segment.replace("+", "%2B"), StandardCharsets.UTF_8);
    } catch (IllegalArgumentException ignored) {
      // a broken escape: not a word, so it is replaced below
    }
    if (segment.isEmpty()) {
      return "";
    }
    if (segment.matches("[0-9]+")) {
      return "{id}";
    }
    if (UUID.matcher(segment).matches()) {
      return "{uuid}";
    }
    if (segment.contains("@")) {
      return "{email}";
    }
    String[] parts =
        segment.replaceAll("([a-z])([A-Z])", "$1-$2").toLowerCase(Locale.ROOT).split("[-_.]", -1);
    for (String part : parts) {
      if (!part.isEmpty() && !WORDS.contains(part) && !part.matches("v[0-9]{1,3}")) {
        return "{value}";
      }
    }
    // After a collection comes one of its items: in /shops/city-store the second part is a name.
    boolean isName = parts.length > 1 && previous.toLowerCase(Locale.ROOT).endsWith("s");
    return isName || !segment.matches(".*[A-Za-z].*") ? "{value}" : segment;
  }

  /** Only ordinary words stay: /reset/jane@example.com/tok_1 becomes /reset/{email}/{value}. */
  static String clean(String path) {
    List<String> out = new ArrayList<>();
    for (String segment : String.valueOf(path == null ? "" : path).split("[?#]", 2)[0].split("/")) {
      String cleaned = cleanSegment(segment, out.isEmpty() ? "" : out.get(out.size() - 1));
      if (!cleaned.isEmpty()) {
        out.add(cleaned);
      }
    }
    return "/" + String.join("/", out);
  }

  /** Spring's /users/{id:\d+}, /files/** and /files/{*path} become /users/{id} and /files/{rest}. */
  static String template(String route) {
    StringBuilder out = new StringBuilder();
    for (int i = 0; i < route.length(); i++) {
      char c = route.charAt(i);
      if (c == '{') {
        int start = i;
        for (int depth = 0; i < route.length(); i++) {
          depth += route.charAt(i) == '{' ? 1 : route.charAt(i) == '}' ? -1 : 0;
          if (depth == 0) {
            break;
          }
        }
        Matcher name = Pattern.compile("\\{(\\w+)").matcher(route.substring(start));
        out.append(name.lookingAt() ? name.group() + "}" : "{rest}");
      } else if (c == '*') {
        while (i + 1 < route.length() && route.charAt(i + 1) == '*') {
          i++;
        }
        out.append("{rest}");
      } else {
        out.append(c);
      }
    }
    return ("/" + out).replaceAll("/+", "/").replaceAll("(.)/$", "$1");
  }

  /**
   * The app's own route for a request, such as /users/{id}; empty if it has none, null if we can't
   * know. A request refused before it reached its route, by Spring Security for example, still lands
   * on the right one: then we ask Spring where it would have gone.
   */
  static Optional<String> routeOf(HttpServletRequest request) {
    try {
      String servlet = request.getHttpServletMapping().getPattern();
      Object route = request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
      if (route == null && servlet != null && !servlet.isEmpty() && !servlet.equals("/")) {
        route = servlet; // a servlet of its own, not a Spring controller
      }
      if (route == null) {
        ApplicationContext app =
            WebApplicationContextUtils.getWebApplicationContext(request.getServletContext());
        if (app == null) {
          return null;
        }
        route = ask(app, request);
      }
      if (route == null) {
        return Optional.empty();
      }
      String own = template(route.toString());
      return Optional.of(own.equals("/{rest}") ? own : template(request.getContextPath() + own));
    } catch (Exception e) {
      return null;
    }
  }

  private static Object ask(ApplicationContext app, HttpServletRequest request) {
    List<HandlerMapping> mappings =
        new ArrayList<>(
            BeanFactoryUtils.beansOfTypeIncludingAncestors(app, HandlerMapping.class, true, false)
                .values());
    AnnotationAwareOrderComparator.sort(mappings);
    ServletRequestPathUtils.parseAndCache(request);
    for (HandlerMapping mapping : mappings) {
      try {
        if (mapping.getHandler(request) != null) {
          return request.getAttribute(HandlerMapping.BEST_MATCHING_PATTERN_ATTRIBUTE);
        }
      } catch (Exception e) {
        return null; // the path exists, but not for this method
      }
    }
    return null;
  }

  /** The one place that decides what leaves the app for a path. */
  static String toSend(Optional<String> route, String path, int status) {
    boolean refused = status >= 400;
    // A route for everything (Spring's static files) says nothing about a path that failed.
    if (route != null && route.isPresent() && !(refused && route.get().equals("/{rest}"))) {
      return route.get();
    }
    return route != null && refused ? UNMATCHED : clean(path);
  }
}
