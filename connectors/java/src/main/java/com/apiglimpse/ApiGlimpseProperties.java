package com.apiglimpse;

import java.util.function.UnaryOperator;
import org.springframework.boot.context.properties.ConfigurationProperties;

/**
 * Configuration for the API Glimpse Spring Boot starter.
 *
 * <p>Only {@code API_SENSOR_KEY} is needed; without it nothing is sent. Optional:
 * {@code API_SENSOR_SAMPLE_RATE}, {@code API_SENSOR_SERVICE_NAME}, {@code API_SENSOR_CALLERS},
 * and for testing {@code API_SENSOR_AGENT_URL}.
 *
 * <p>Also bindable via {@code apiglimpse.*} properties.
 */
@ConfigurationProperties(prefix = "apiglimpse")
public class ApiGlimpseProperties {

  static final String DEFAULT_AGENT_URL = "https://collect.apiglimpse.com";

  /** Master switch. */
  private boolean enabled = true;

  /** Collector base URL, only for testing. Default {@value #DEFAULT_AGENT_URL}. */
  private String agentUrl;

  /** Service API key ({@code ask_…}). */
  private String apiKey;

  /** 0–1 sample rate. */
  private double sampleRate = envDouble("API_SENSOR_SAMPLE_RATE", 1.0);

  /** Optional topology service name. */
  private String serviceName = envOr("API_SENSOR_SERVICE_NAME", "");

  /** Names your other services send in X-Service-Name, "web,billing-api". Others are not sent. */
  private String callers = envOr("API_SENSOR_CALLERS", "");

  private long flushIntervalMs = 1000L;
  private int maxBatchSize = 50;
  private int maxBufferSize = 500;
  private long requestTimeoutMs = 2000L;
  private int circuitFailureThreshold = 3;
  private long circuitOpenMs = 15000L;

  private final UnaryOperator<String> env;

  public ApiGlimpseProperties() {
    this(System::getenv);
  }

  ApiGlimpseProperties(UnaryOperator<String> env) { // tests can't set real environment variables
    this.env = env;
  }

  public boolean isEnabled() {
    return enabled;
  }

  public void setEnabled(boolean enabled) {
    this.enabled = enabled;
  }

  public String getAgentUrl() {
    return firstSet(agentUrl, env.apply("API_SENSOR_AGENT_URL"), DEFAULT_AGENT_URL);
  }

  public void setAgentUrl(String agentUrl) {
    this.agentUrl = agentUrl;
  }

  public String getApiKey() {
    return firstSet(apiKey, env.apply("API_SENSOR_KEY"), "");
  }

  public void setApiKey(String apiKey) {
    this.apiKey = apiKey;
  }

  public double getSampleRate() {
    return sampleRate;
  }

  public void setSampleRate(double sampleRate) {
    this.sampleRate = sampleRate;
  }

  public String getServiceName() {
    return serviceName;
  }

  public void setServiceName(String serviceName) {
    this.serviceName = serviceName;
  }

  public String getCallers() {
    return callers;
  }

  public void setCallers(String callers) {
    this.callers = callers;
  }

  public long getFlushIntervalMs() {
    return flushIntervalMs;
  }

  public void setFlushIntervalMs(long flushIntervalMs) {
    this.flushIntervalMs = flushIntervalMs;
  }

  public int getMaxBatchSize() {
    return maxBatchSize;
  }

  public void setMaxBatchSize(int maxBatchSize) {
    this.maxBatchSize = maxBatchSize;
  }

  public int getMaxBufferSize() {
    return maxBufferSize;
  }

  public void setMaxBufferSize(int maxBufferSize) {
    this.maxBufferSize = maxBufferSize;
  }

  public long getRequestTimeoutMs() {
    return requestTimeoutMs;
  }

  public void setRequestTimeoutMs(long requestTimeoutMs) {
    this.requestTimeoutMs = requestTimeoutMs;
  }

  public int getCircuitFailureThreshold() {
    return circuitFailureThreshold;
  }

  public void setCircuitFailureThreshold(int circuitFailureThreshold) {
    this.circuitFailureThreshold = circuitFailureThreshold;
  }

  public long getCircuitOpenMs() {
    return circuitOpenMs;
  }

  public void setCircuitOpenMs(long circuitOpenMs) {
    this.circuitOpenMs = circuitOpenMs;
  }

  /** Without a key nothing is captured or sent. */
  boolean hasApiKey() {
    return !getApiKey().isEmpty();
  }

  /** Empty values count as not set. */
  private static String firstSet(String... values) {
    for (String v : values) {
      if (v != null && !v.isBlank()) {
        return v.trim();
      }
    }
    return "";
  }

  private static String envOr(String name, String fallback) {
    String v = System.getenv(name);
    return v == null || v.isBlank() ? fallback : v;
  }

  private static double envDouble(String name, double fallback) {
    String v = System.getenv(name);
    if (v == null || v.isBlank()) {
      return fallback;
    }
    try {
      return Double.parseDouble(v);
    } catch (NumberFormatException e) {
      return fallback;
    }
  }
}
