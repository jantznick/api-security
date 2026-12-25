package com.apiglimpse;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** The shared rule for the address and the key: packages/shared/fixtures/connection.json. */
class ConnectionTest {

  @Test
  void sendsToTheRightAddressOrStaysQuiet() throws Exception {
    JsonNode rule = new ObjectMapper().readTree(
        Files.readString(Path.of("src/test/resources/fixtures/connection.json")));
    assertEquals(rule.get("noKeyMessage").asText(), ApiGlimpseClient.NO_KEY_MESSAGE);
    assertEquals(rule.get("defaultAgentUrl").asText(), ApiGlimpseProperties.DEFAULT_AGENT_URL);

    for (JsonNode c : rule.get("cases")) {
      String name = c.get("name").asText();
      JsonNode env = c.get("env");
      Map<String, String> fields = Map.of("API_SENSOR_AGENT_URL", "agentUrl", "API_SENSOR_KEY", "apiKey");
      ApiGlimpseProperties props = new ApiGlimpseProperties(
          v -> fields.containsKey(v) && env.has(fields.get(v)) ? env.get(fields.get(v)).asText() : null);
      if (c.get("options").has("agentUrl")) {
        props.setAgentUrl(c.get("options").get("agentUrl").asText());
      }
      if (c.get("options").has("apiKey")) {
        props.setApiKey(c.get("options").get("apiKey").asText());
      }

      List<Map<String, Object>> posted = new ArrayList<>();
      try (ApiGlimpseClient client = new ApiGlimpseClient(props, envelope -> {
        posted.add(envelope);
        return 202;
      })) {
        Envelope.SampleInput in = new Envelope.SampleInput();
        in.method = "GET";
        in.path = "/x";
        in.statusCode = 200;
        client.enqueue(Envelope.createSample(in));
        client.flush();
      }

      if (c.get("sendsTo").isNull()) {
        assertEquals(0, posted.size(), name);
        assertFalse(props.hasApiKey(), name);
      } else {
        assertEquals(1, posted.size(), name);
        assertEquals("ask_test", posted.get(0).get("apiKey"), name);
        assertEquals(c.get("sendsTo").asText(),
            new ApiGlimpseClient.HttpSampleTransport(props).samplesUrl(), name);
      }
    }
  }
}
