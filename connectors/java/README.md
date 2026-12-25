# API Glimpse — Spring Boot starter (`apiglimpse-spring-boot-starter`)

Spring Boot Servlet filter (Spring Boot 3.5 and 4.x) that samples API traffic, turns bodies into field names and types inside your app, and asynchronously POSTs **envelope version 1** to the hosted API Glimpse agent.

Fail-open: sampling never blocks or fails your handlers. If the collector is down, samples are dropped and your API keeps serving traffic.

## Install (local)

Until Maven Central publish:

```bash
cd connectors/java
./mvnw install -DskipTests   # or: mvn install
```

It uses the Spring Boot your app already has and never brings its own version. Then add to your app `pom.xml`:

```xml
<dependency>
  <groupId>com.apiglimpse</groupId>
  <artifactId>apiglimpse-spring-boot-starter</artifactId>
  <version>0.1.0</version>
</dependency>
```

Gradle:

```gradle
implementation 'com.apiglimpse:apiglimpse-spring-boot-starter:0.1.0'
```

Maintainer publish (Sonatype / Maven Central): **[docs/CONNECTOR_PUBLISH.md](../../docs/CONNECTOR_PUBLISH.md)** (Nick-only).

## Usage

Auto-configuration registers an `OncePerRequestFilter` when the app is a Servlet web application. No code required beyond the dependency + env/props:

```properties
apiglimpse.api-key=ask_…
# optional
apiglimpse.sample-rate=1.0
apiglimpse.service-name=orders-api
```

Or environment variables (preferred in deploy):

| Variable | Purpose |
| --- | --- |
| `API_SENSOR_AGENT_URL` | Only for testing: another collector. Default `https://collect.apiglimpse.com` |
| `API_SENSOR_KEY` | Service API key (`X-API-Key` + envelope `apiKey`) |
| `API_SENSOR_SAMPLE_RATE` | Optional `0`–`1` (default `1`) |
| `API_SENSOR_SERVICE_NAME` | Optional topology caller label |
| `API_SENSOR_CALLERS` | Names your other services send in `X-Service-Name`, such as `web,billing-api`. A name that isn't listed is not sent |

Target: `POST {agentUrl}/v1/samples` with header `X-API-Key` → expect `202`.

Disable with `apiglimpse.enabled=false`.

## Behavior

- **Fail-open** — sampling never blocks or fails the customer request
- **Async flush** — buffer + periodic / max-batch POST
- **Circuit breaker** — backs off after consecutive collector failures
- **Types only** — No values leave the app: bodies become field names, types and, for sensitive-looking values, a format such as `email`; of the headers only `content-type` keeps its value. Tested against the shared fixture `no-values.json`.

Servlet MVP only (WebFlux is a follow-up).

## Develop / test

```bash
cd connectors/java
./mvnw test   # or: mvn test
```

The build uses Spring Boot 4; CI also runs the finished classes on 3.5:

```bash
mvn test-compile && mvn surefire:test -Dspring-boot.version=3.5.16
```

Golden fixtures under `src/test/resources/fixtures/` mirror `packages/shared/fixtures/`.

## Demo

See [`demo/spring-boot-app`](../../demo/spring-boot-app).
