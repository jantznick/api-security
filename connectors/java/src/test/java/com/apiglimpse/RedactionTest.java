package com.apiglimpse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertTrue;

import com.fasterxml.jackson.databind.ObjectMapper;
import java.io.InputStream;
import java.util.ArrayList;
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
    assertJsonEqual(f.get("bodyShape"), response.get("bodyShape"));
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
    assertNull(Redaction.detectFormat("4111 1111 1111 1112"));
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
    Map<String, Object> deep = Map.of("x", Map.of("y", Map.of("z", Map.of("id", Map.of("name", "too deep")))));
    Map<String, Object> shaped = Redaction.shapeBody(deep);
    @SuppressWarnings("unchecked")
    Map<String, Object> a = (Map<String, Object>) ((Map<?, ?>) shaped.get("properties")).get("x");
    @SuppressWarnings("unchecked")
    Map<String, Object> b = (Map<String, Object>) ((Map<?, ?>) a.get("properties")).get("y");
    @SuppressWarnings("unchecked")
    Map<String, Object> c = (Map<String, Object>) ((Map<?, ?>) b.get("properties")).get("z");
    @SuppressWarnings("unchecked")
    Map<String, Object> d = (Map<String, Object>) ((Map<?, ?>) c.get("properties")).get("id");
    assertEquals("truncated", d.get("type"));

    List<Integer> many = new ArrayList<>();
    for (int i = 0; i < 10; i++) {
      many.add(i);
    }
    Map<String, Object> arr = Redaction.shapeBody(many);
    assertEquals(10, arr.get("length"));
    assertEquals(5, ((List<?>) arr.get("items")).size());

    Map<String, Object> keys = new LinkedHashMap<>();
    for (int i = 0; i < 50; i++) {
      keys.put("value" + i, i);
    }
    Map<String, Object> obj = Redaction.shapeBody(keys);
    assertEquals(40, ((Map<?, ?>) obj.get("properties")).size());
    assertEquals(true, obj.get("truncatedKeys"));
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

    Map<String, Object> resBody = new LinkedHashMap<>();
    resBody.put("id", "usr_01");
    resBody.put("email", "user@example.com");
    resBody.put("token", "tok_live");

    @SuppressWarnings("unchecked")
    Map<String, Object> wantReq =
        (Map<String, Object>) ((Map<?, ?>) fixture.get("request")).get("bodyShape");
    @SuppressWarnings("unchecked")
    Map<String, Object> wantRes =
        (Map<String, Object>) ((Map<?, ?>) fixture.get("response")).get("bodyShape");

    assertJsonEqual(wantReq, Redaction.shapeBody(reqBody));
    assertJsonEqual(wantRes, Redaction.shapeBody(resBody));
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
