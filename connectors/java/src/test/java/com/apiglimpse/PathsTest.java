package com.apiglimpse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.Filter;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.io.PrintWriter;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.autoconfigure.condition.ConditionalOnProperty;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;
import org.springframework.context.annotation.Import;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

/** What is sent for a path: packages/shared/fixtures/paths.json. */
class PathsTest {

  private static final ObjectMapper JSON = new ObjectMapper();

  private static JsonNode fixture() throws IOException {
    return JSON.readTree(Files.readString(Path.of("src/test/resources/fixtures/paths.json")));
  }

  private static void check(JsonNode sample, JsonNode expected) throws IOException {
    String path = expected.get("path").asText();
    assertEquals(expected.get("sent").asText(), sample.get("path").asText(), path);
    for (JsonNode value : fixture().get("neverSent")) {
      assertFalse(sample.toString().contains(value.asText()), value + " was sent for " + path);
    }
  }

  @Test
  void cleansAPathDownToOrdinaryWords() throws Exception {
    assertEquals(fixture().get("words").asText(), String.join(" ", Words.PATH.trim().split("\\s+")));
    for (JsonNode c : fixture().get("clean")) {
      Envelope.SampleInput in = new Envelope.SampleInput();
      in.path = c.get("path").asText();
      check(JSON.valueToTree(Envelope.createSample(in)), c);
    }
  }

  @Test
  void dataUsedAsAFieldNameNeverLeaves() throws Exception {
    JsonNode names = JSON.readTree(Files.readString(Path.of("src/test/resources/fixtures/field-names.json")));
    assertEquals(names.get("words").asText(), String.join(" ", Words.FIELD.trim().split("\\s+")));
    for (JsonNode c : names.get("cases")) {
      Map<String, Object> body = new HashMap<>();
      c.get("object").forEach(key -> body.put(key.asText(), 1));
      Set<String> sent = new HashSet<>();
      c.get("sent").forEach(name -> sent.add(name.asText()));
      assertEquals(sent, ((Map<?, ?>) Redaction.shapeBody(body).get("properties")).keySet(), c.toString());
    }
  }

  private static JsonNode shared(String name) throws Exception {
    return JSON.readTree(Files.readString(Path.of("src/test/resources/fixtures/" + name)));
  }

  @Test
  void aNameWeDoNotKnowIsSentOnceItKeepsComingBack() throws Exception {
    for (JsonNode step : shared("field-names.json").get("requests")) {
      JsonNode shape = null;
      for (int i = 0; i < step.get("times").asInt(); i++) {
        Envelope.SampleInput in = new Envelope.SampleInput();
        in.route = Optional.of(step.get("endpoint").asText());
        in.statusCode = 200;
        in.responseBody = JSON.convertValue(step.get("body"), Object.class);
        in.hasResponseBody = true;
        shape = JSON.valueToTree(Envelope.createSample(in)).at("/response/bodyShape");
      }
      JsonNode properties = (shape.has("items") ? shape.get("items").get(0) : shape).get("properties");
      Set<String> names = new HashSet<>();
      properties.fieldNames().forEachRemaining(names::add);
      Set<String> sent = new HashSet<>();
      step.get("sent").forEach(name -> sent.add(name.asText()));
      assertEquals(sent, names, step.get("why").asText());
      if (step.has("format")) {
        assertEquals(step.get("format"), properties.get("{key}").get("format"), step.get("why").asText());
      }
    }
  }

  @Test
  void ofWhatACallerCanWriteOnlyLabelsOnAListAreSent() throws Exception {
    JsonNode labels = shared("labels.json");
    Map.of("methods", Words.METHODS, "contentTypeList", Words.CONTENT_TYPES, "headerWords", Words.HEADER)
        .forEach((list, ours) -> assertEquals(labels.get(list).asText(), String.join(" ", ours.trim().split("\\s+")), list));
    for (JsonNode c : labels.get("methodCases")) {
      Envelope.SampleInput in = new Envelope.SampleInput();
      in.method = c.get("value").asText();
      assertEquals(c.get("sent").asText(), Envelope.createSample(in).get("method"), c.toString());
    }
    for (JsonNode c : labels.get("serviceNames")) {
      Map<String, String> headers = Map.of("X-Service-Name", c.get("value").asText(), "X-Client-Name", "checkout");
      assertNull(Envelope.resolveCaller(headers, null, "").get("serviceName"), c.toString());
      Object name = Envelope.resolveCaller(headers, null, labels.get("callers").asText()).get("serviceName");
      assertEquals(c.get("sent"), JSON.valueToTree(name), c.toString());
    }
    for (JsonNode c : labels.get("contentTypes")) {
      JsonNode request = requestWith("Content-Type", c.get("value").asText());
      assertEquals(c.get("sent"), request.get("contentType"), c.toString());
      assertEquals(!c.get("sent").isNull(), request.get("headers").has("content-type"), c.toString());
    }
    for (JsonNode c : labels.get("headerNames")) {
      JsonNode names = requestWith(c.get("value").asText(), "1").get("headerNames");
      assertEquals(c.get("sent").asText(), names.path(0).asText("null"), c.toString());
    }
  }

  private static JsonNode requestWith(String header, String value) {
    Envelope.SampleInput in = new Envelope.SampleInput();
    in.requestHeaders = Map.of(header, value);
    return JSON.valueToTree(Envelope.createSample(in)).get("request");
  }

  @Test
  void writesEveryKindOfRouteTheSameWay() {
    assertEquals("/users/{id}", Paths.template("/users/{id:[0-9]{4}}/"));
    assertEquals("/files/{rest}", Paths.template("/files/**"));
    assertEquals("/files/{rest}", Paths.template("/files/{*path}"));
    assertEquals("/", Paths.template("/"));
  }

  @RestController
  static class Routes {
    @GetMapping({"/users/{id}", "/reset/{email}/{code}", "/health"})
    Map<String, Object> ok() {
      return Map.of("ok", true);
    }
  }

  @RestController
  @RequestMapping("/shops/{shop}")
  static class Shop {
    @GetMapping("/orders/{order:\\d+}")
    Map<String, Object> ok() {
      return Map.of("ok", true);
    }
  }

  @Configuration(proxyBeanMethods = false)
  @EnableAutoConfiguration
  @Import({Routes.class, Shop.class})
  static class App {
    @Bean
    @ConditionalOnProperty("refuse")
    Filter refuse() {
      return (request, response, chain) -> ((HttpServletResponse) response).sendError(401);
    }
  }

  @ParameterizedTest
  @CsvSource({"answers,''", "refuses,''", "answers,/shop"})
  void sendsTheRoute(String mode, String contextPath) throws Exception {
    LinkedBlockingQueue<String> bodies = new LinkedBlockingQueue<>();
    HttpServer collector = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    collector.createContext("/", exchange -> {
      bodies.add(new String(exchange.getRequestBody().readAllBytes()));
      exchange.sendResponseHeaders(202, -1);
      exchange.close();
    });
    collector.start();
    try (ConfigurableApplicationContext app = new SpringApplication(App.class).run(
        "--server.port=0", "--server.servlet.context-path=" + contextPath, "--apiglimpse.api-key=ask_test",
        "--apiglimpse.flush-interval-ms=50",
        "--apiglimpse.agent-url=http://127.0.0.1:" + collector.getAddress().getPort(),
        mode.equals("refuses") ? "--refuse=true" : "--unused")) {
      int port = Integer.parseInt(app.getEnvironment().getProperty("local.server.port"));
      for (JsonNode c : fixture().get("routed")) {
        // By hand: a client would refuse to send some of these paths, or clean them up.
        try (Socket socket = new Socket("127.0.0.1", port)) {
          PrintWriter out = new PrintWriter(socket.getOutputStream());
          out.print("GET " + contextPath + c.get("path").asText() + " HTTP/1.1\r\nHost: a\r\nConnection: close\r\n\r\n");
          out.flush();
          socket.getInputStream().readAllBytes();
        }
        String body = bodies.poll(5, TimeUnit.SECONDS);
        assertNotNull(body, c.toString());
        String sent = c.get("sent").asText();
        check(JSON.readTree(body).get("samples").get(0),
            JSON.createObjectNode().put("path", c.get("path").asText())
                .put("sent", sent.equals("unmatched") ? sent : contextPath + sent));
      }
    } finally {
      collector.stop(0);
    }
  }
}
