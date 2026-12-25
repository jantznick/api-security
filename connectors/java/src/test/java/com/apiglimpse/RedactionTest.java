package com.apiglimpse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

class RedactionTest {

  private final ObjectMapper mapper = Envelope.mapper();

  @Test
  void envelopeVersionIsOne() {
    assertEquals(1, Redaction.ENVELOPE_VERSION);
  }

  @Test
  void sensitiveHeadersSet() {
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("authorization"));
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("cookie"));
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("set-cookie"));
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("x-api-key"));
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("x-auth-token"));
    assertTrue(Redaction.SENSITIVE_HEADER_NAMES.contains("proxy-authorization"));
  }

  @Test
  void noValueIsEverInASample() throws Exception {
    Map<String, Object> f = loadFixture("no-values.json");
    Envelope.SampleInput in = new Envelope.SampleInput();
    in.method = "POST";
    in.path = "/x";
    in.statusCode = 200;
    in.timestamp = "now";
    in.requestHeaders = headers(f, "requestHeaders");
    in.responseHeaders = headers(f, "responseHeaders");
    in.requestBody = f.get("body");
    in.responseBody = f.get("body");
    in.hasRequestBody = true;
    in.hasResponseBody = true;
    Map<String, Object> sample = Envelope.createSample(in);

    Map<?, ?> request = (Map<?, ?>) sample.get("request");
    Map<?, ?> response = (Map<?, ?>) sample.get("response");
    assertJsonEqual(f.get("sentRequestHeaders"), request.get("headers"));
    assertJsonEqual(f.get("sentResponseHeaders"), response.get("headers"));
    assertJsonEqual(f.get("bodyShape"), request.get("bodyShape"));
    // The same values came back: each is marked, and otherwise the shape is the same.
    String marked = mapper.writeValueAsString(response.get("bodyShape"));
    assertTrue(marked.contains(",\"sent\":true"));
    assertJsonEqual(f.get("bodyShape"), mapper.readValue(marked.replace(",\"sent\":true", ""), Object.class));
    String sent = mapper.writeValueAsString(sample);
    for (Object v : (List<?>) f.get("neverSent")) {
      assertFalse(sent.contains((String) v), v + " leaked");
    }
    assertTrue(((List<?>) request.get("headerNames")).contains("referer"));
  }

  @SuppressWarnings("unchecked")
  private static Map<String, String> headers(Map<String, Object> fixture, String name) {
    return (Map<String, String>) fixture.get(name);
  }

  @Test
  void detectFormat() {
    assertEquals("email", Redaction.detectFormat("ada@example.com"));
    assertNull(Redaction.detectFormat("ada@example.com\n"));
    assertEquals("jwt", Redaction.detectFormat("eyJhbGciOiJIUzI1NiJ9.payload.signature"));
    assertEquals("ssn", Redaction.detectFormat("123-45-6789"));
    assertEquals("card", Redaction.detectFormat("4111-1111-1111-1111"));
    assertEquals("digits", Redaction.detectFormat("4111 1111 1111 1112"));
    assertEquals("card", Redaction.detectFormat("5555555555554444"));
    assertEquals("card", Redaction.detectFormat("30569309025904"));
    assertEquals("digits", Redaction.detectFormat("555555555555444"));
    assertNull(Redaction.detectFormat("5901234123457"));
    assertNull(Redaction.detectFormat("192.168.100.200"));
    assertNull(Redaction.detectFormat("support@example.com"));
    assertNull(Redaction.detectFormat("000-12-3456"));
    assertEquals("masked", Redaction.detectFormat("***-**-1234"));
    assertEquals("empty", Redaction.detectFormat(""));
    assertEquals("phone", Redaction.detectFormat("+1 (555) 010-4477"));
    assertNull(Redaction.detectFormat("2026-12-24"));
    assertNull(Redaction.detectFormat("hello"));
  }

  @Test
  void shapeBodyPrimitives() {
    assertEquals(Map.of("type", "null"), Redaction.shapeBody(null));
    assertEquals(Map.of("type", "string"), Redaction.shapeBody("hi"));
    assertEquals(Map.of("type", "boolean"), Redaction.shapeBody(true));
    assertEquals(Map.of("type", "integer"), Redaction.shapeBody(1735689600));
    assertEquals(Map.of("type", "integer"), Redaction.shapeBody(2.0));
    assertEquals(Map.of("type", "integer", "format", "card"), Redaction.shapeBody(4111111111111111L));
    assertEquals(Map.of("type", "number"), Redaction.shapeBody(3.14));
    assertEquals(Map.of("type", "number"), Redaction.shapeBody(Double.NaN));
  }

  @Test
  void shapeBodyCaps() {
    Object deep = "too deep";
    for (int i = 0; i < 13; i++) {
      deep = Map.of("data", deep);
    }
    Map<?, ?> shaped = Redaction.shapeBody(deep);
    for (int i = 0; i < 12; i++) {
      shaped = (Map<?, ?>) ((Map<?, ?>) shaped.get("properties")).get("data");
    }
    assertEquals("truncated", shaped.get("type"));

    // Every row counts, rows that look the same are described once.
    List<Object> rows = new ArrayList<>(Collections.nCopies(40, Map.of("id", 1)));
    rows.add(Map.of("id", 1, "email", "ada@example.com"));
    Map<String, Object> arr = Redaction.shapeBody(rows);
    assertEquals(41, arr.get("length"));
    assertEquals(2, ((List<?>) arr.get("items")).size());

    Map<String, Object> keys = new LinkedHashMap<>();
    for (int i = 0; i < 250; i++) {
      keys.put("value" + i, i);
    }
    assertEquals(true, Redaction.shapeBody(keys).get("truncatedKeys"));
  }

  @Test
  void shapeBodyMatchesFixture() throws Exception {
    Map<String, Object> fixture = loadFixture("sample-shaped.json");
    Map<String, Object> reqBody = new LinkedHashMap<>();
    reqBody.put("email", "user@example.com");
    reqBody.put("password", "s3cret");
    Map<String, Object> profile = new LinkedHashMap<>();
    profile.put("name", "Ada");
    profile.put("age", 36);
    reqBody.put("profile", profile);

    @SuppressWarnings("unchecked")
    Map<String, Object> wantReq =
        (Map<String, Object>) ((Map<?, ?>) fixture.get("request")).get("bodyShape");
    assertJsonEqual(wantReq, Redaction.shapeBody(reqBody));
  }

  @SuppressWarnings("unchecked")
  private Map<String, Object> loadFixture(String name) throws Exception {
    try (InputStream in = getClass().getResourceAsStream("/fixtures/" + name)) {
      assertTrue(in != null, "missing fixture " + name);
      return mapper.readValue(in, Map.class);
    }
  }

  private void assertJsonEqual(Object want, Object got) throws Exception {
    Object wn = mapper.readValue(mapper.writeValueAsBytes(want), Object.class);
    Object gn = mapper.readValue(mapper.writeValueAsBytes(got), Object.class);
    assertEquals(wn, gn);
  }
}
