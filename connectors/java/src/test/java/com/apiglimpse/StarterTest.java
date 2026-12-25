package com.apiglimpse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import jakarta.servlet.http.HttpServlet;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletResponse;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.jupiter.api.Test;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.EnableAutoConfiguration;
import org.springframework.boot.web.servlet.ServletRegistrationBean;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.context.annotation.Bean;
import org.springframework.context.annotation.Configuration;

/** A real Spring Boot app with only the starter added: the app is unchanged, the sample has no values. */
class StarterTest {

  @Configuration(proxyBeanMethods = false)
  @EnableAutoConfiguration
  static class App {
    @Bean
    ServletRegistrationBean<HttpServlet> echo() {
      return new ServletRegistrationBean<>(new HttpServlet() {
        @Override
        protected void doPost(HttpServletRequest req, HttpServletResponse res) throws IOException {
          res.setContentType("application/json");
          req.getInputStream().transferTo(res.getOutputStream());
        }
      }, "/api/echo");
    }
  }

  @Test
  void samplesARealAppWithoutValues() throws Exception {
    ObjectMapper json = new ObjectMapper();
    JsonNode fixture = json.readTree(
        Files.readString(Path.of("src/test/resources/fixtures/no-values.json")));
    String body = json.writeValueAsString(fixture.get("body"));

    LinkedBlockingQueue<String> received = new LinkedBlockingQueue<>();
    HttpServer collector = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
    collector.createContext("/v1/samples", exchange -> {
      received.add(new String(exchange.getRequestBody().readAllBytes()));
      exchange.sendResponseHeaders(202, -1);
      exchange.close();
    });
    collector.start();

    try (ConfigurableApplicationContext app = SpringApplication.run(App.class,
        "--server.port=0",
        "--apiglimpse.api-key=ask_test",
        "--apiglimpse.flush-interval-ms=50",
        "--apiglimpse.agent-url=http://127.0.0.1:" + collector.getAddress().getPort())) {
      String url = "http://127.0.0.1:" + app.getEnvironment().getProperty("local.server.port");
      HttpResponse<String> answer = HttpClient.newHttpClient().send(
          HttpRequest.newBuilder(URI.create(url + "/api/echo?owner=grace@example.com"))
              .header("Content-Type", "application/json")
              .header("Authorization", "Bearer abc.def")
              .POST(HttpRequest.BodyPublishers.ofString(body))
              .build(),
          HttpResponse.BodyHandlers.ofString());
      assertEquals(200, answer.statusCode());
      assertEquals(body, answer.body());

      String envelope = received.poll(5, TimeUnit.SECONDS);
      assertNotNull(envelope, "no sample arrived");
      JsonNode sample = json.readTree(envelope).get("samples").get(0);
      assertEquals("/api/echo", sample.get("path").asText());
      assertEquals(fixture.get("bodyShape"), sample.get("request").get("bodyShape"));
      // The app gives back what it was sent: each value is marked, and otherwise the shape is the same.
      String marked = sample.get("response").get("bodyShape").toString();
      assertTrue(marked.contains(",\"sent\":true"));
      assertEquals(fixture.get("bodyShape"), json.readTree(marked.replace(",\"sent\":true", "")));
      for (String side : new String[] {"request", "response"}) {
        for (JsonNode value : fixture.get("neverSent")) {
          assertFalse(sample.get(side).toString().contains(value.asText()), "sent: " + value);
        }
      }
    } finally {
      collector.stop(0);
    }
  }
}
