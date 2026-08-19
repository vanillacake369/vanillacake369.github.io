---
description: "GIS API 배포를 이미지 레지스트리, Skaffold, Kubernetes manifest, smoke test, observability evidence 경계로 나누어 정리한다."
tags: [kubernetes, infra, spring-boot]
lang: ko
draft: true
---

# 배포 명령 하나로는 부족했던 이유

GIS API를 Kubernetes에 올릴 때 가장 먼저 보이는 문제는 컨테이너 이미지와 manifest가 서로 다른 속도로 움직인다는 점이다.

애플리케이션 jar는 새로 빌드되었는데 Deployment가 예전 태그를 바라볼 수 있다. 이미지는 registry에 push되었지만 클러스터 노드가 pull할 권한을 갖지 못할 수 있다. `kubectl apply`는 성공했지만 readiness, API smoke, Prometheus scrape, trace 전송이 실패할 수 있다.

이 문제를 “배포 명령 하나”로 묶으면 원인을 찾기 어렵다. 배포는 최소 여섯 개 경계로 나누어 확인해야 한다.

```mermaid
flowchart LR
    JAR[Spring Boot jar] --> IMG[Container image]
    IMG --> REG[Harbor registry]
    REG --> MANIFEST[Kubernetes manifests]
    MANIFEST --> ROLLOUT[Deployment rollout]
    ROLLOUT --> SMOKE[API smoke test]
    ROLLOUT --> OBS[metrics logs traces]

    REG -.pull auth.-> MANIFEST
    MANIFEST -.ConfigMap Secret.-> ROLLOUT
```

이 글에서는 이미지를 실행 파일을 운반하는 artifact로 보고, Harbor는 저장과 권한 경계로 본다. Skaffold는 이미지 태그와 Kubernetes manifest를 같은 변경 단위로 묶어주는 도구로 다룬다. Kubernetes는 Pod를 실행하지만, 실행 성공과 서비스 검증은 별도의 문제로 분리한다.

이 구조에서 중요한 질문은 하나다. “어떤 명령이 어느 경계까지만 증명하는가.” 이 질문을 기준으로 build, push, render, rollout, smoke, observability를 분리하면 배포 실패가 어느 층에서 발생했는지 좁힐 수 있다.

# 이미지, manifest, rollout을 나누어 보기

## 이미지는 실행 파일이 아니라 배포 계약이다 📦

Spring Boot 애플리케이션은 jar로 실행될 수 있지만, Kubernetes는 jar를 직접 배포하지 않는다. Kubernetes Deployment는 컨테이너 이미지를 참조하고, 노드의 container runtime은 그 이미지를 pull한 뒤 컨테이너를 시작한다.[^k8s-images]

따라서 첫 번째 경계는 “jar가 만들어졌는가”가 아니라 “Kubernetes가 pull해서 실행할 수 있는 이미지가 만들어졌는가”다.

```dockerfile
# syntax=Podman/Podmanfile:1.7

FROM eclipse-temurin:21-jdk-alpine AS build
WORKDIR /workspace

COPY gradle gradle
COPY gradlew settings.gradle.kts build.gradle.kts ./
COPY core/build.gradle.kts core/build.gradle.kts
COPY application/build.gradle.kts application/build.gradle.kts
COPY adapter-web/build.gradle.kts adapter-web/build.gradle.kts
COPY adapter-persistence/build.gradle.kts adapter-persistence/build.gradle.kts
COPY adapter-observability/build.gradle.kts adapter-observability/build.gradle.kts
COPY boot/build.gradle.kts boot/build.gradle.kts
RUN --mount=type=cache,target=/root/.gradle \
    ./gradlew --no-daemon dependencies

COPY core/src core/src
COPY application/src application/src
COPY adapter-web/src adapter-web/src
COPY adapter-persistence/src adapter-persistence/src
COPY adapter-observability/src adapter-observability/src
COPY boot/src boot/src
RUN --mount=type=cache,target=/root/.gradle \
    ./gradlew --no-daemon bootJar

FROM eclipse-temurin:21-jre-alpine
ARG APP_UID=10001
ARG APP_GID=10001
RUN addgroup -S -g "${APP_GID}" app \
    && adduser -S -D -H -u "${APP_UID}" -G app app
WORKDIR /app
COPY --from=build /workspace/boot/build/libs/*.jar /app/tonys-gis.jar
USER app:app
EXPOSE 8080
ENTRYPOINT ["sh", "-c", "exec java $JAVA_OPTS -jar /app/tonys-gis.jar"]
```

멀티 스테이지 이미지는 build stage와 runtime stage를 분리한다. build stage에는 Gradle, source, JDK가 필요하지만 runtime stage에는 실행 jar와 JRE만 있으면 된다. 운영 이미지에서 빌드 도구와 source를 제거하면 이미지 표면이 줄어들고, 실행 환경이 더 명확해진다.

GIS API처럼 DB와 연결되는 Spring Boot 애플리케이션은 이미지 내부에 비밀번호를 넣지 않는다. 이미지에는 실행 가능한 코드와 기본 실행 옵션만 들어가고, DB URL, username, password, tracing endpoint는 Kubernetes 환경 변수를 통해 주입한다.

> [!NOTE]
> **이미지 태그와 digest**
> 태그는 사람이 읽기 쉬운 이름이고 digest는 image manifest의 content-addressed 식별자다. 개발 속도가 중요한 환경에서는 태그 기반 배포가 단순하지만, 재현성이 중요한 환경에서는 push 후 digest로 pinning하는 편이 더 안전하다.

짧은 검증은 이미지가 실제로 readiness에 도달하고 API smoke를 통과하는지 확인해야 한다.

```bash
TAG=0.1.0 just image-build
TAG=0.1.0 just image-inspect
TONYS_GIS_DB_PASSWORD='<database-password>' TAG=0.1.0 just verify-image-runtime
```

`image-build`는 이미지 생성까지만 확인한다. `image-inspect`는 local image store에 이미지가 존재하는지만 확인한다. `verify-image-runtime`은 컨테이너를 read-only root filesystem과 `/tmp` tmpfs로 실행하고 readiness와 API smoke를 통과해야 하므로, 이미지가 실제 실행 단위로 유효한지 더 강하게 검증한다.

## Harbor는 이미지 저장소가 아니라 권한 경계다 🏷️

사설 registry를 쓰는 이유는 이미지를 한 곳에 저장하기 위해서만이 아니다. 어떤 프로젝트의 어떤 계정이 어떤 repository에 push/pull할 수 있는지 나누기 위해서다. Harbor의 project는 repository를 담는 단위이고, RBAC는 project 단위로 적용된다.[^harbor-projects]

자동화 계정도 사용자 계정과 분리한다. Harbor project robot account는 UI 로그인용 계정이 아니라 OCI client나 Harbor API 자동화를 위한 secret 기반 계정이다.[^harbor-robot]

```mermaid
flowchart TD
    DEV[builder or CI runner] -->|robot account push| HARBOR[Harbor project]
    HARBOR -->|image pull| NODE[Kubernetes node]
    POD[Pod] -->|imagePullSecrets| SECRET[kubernetes.io/dockerconfigjson Secret]
    SECRET --> NODE
```

builder는 robot account로 Harbor에 push한다. Kubernetes Pod는 직접 Harbor credential을 알지 않는다. Pod spec 또는 ServiceAccount가 `imagePullSecrets`를 참조하고, kubelet이 그 secret을 사용해 private registry 이미지를 pull한다. Kubernetes 문서도 private registry 이미지를 실행할 때 Pod에 `imagePullSecrets`를 지정하는 방식을 설명한다.[^k8s-private-registry]

예시 manifest에서 먼저 볼 부분은 ServiceAccount에 pull secret을 연결하는 지점이다.

```yaml
apiVersion: v1
kind: ServiceAccount
metadata:
    name: tonys-gis
    namespace: tonys-gis
imagePullSecrets:
    - name: harbor-tonys-gis-pull
```

Deployment는 이 ServiceAccount를 사용한다.

```yaml
spec:
    template:
        spec:
            serviceAccountName: tonys-gis
            automountServiceAccountToken: false
```

`imagePullSecrets`는 이미지 pull 권한을 해결하고, `automountServiceAccountToken: false`는 애플리케이션 컨테이너 안에 Kubernetes API token을 자동 마운트하지 않도록 한다. API server를 호출하지 않는 일반 API 서버라면 token을 넣지 않는 편이 권한 표면을 줄인다.

Harbor 경계의 검증은 세 단계로 나뉜다.

```bash
podman login <registry> --username '<robot-account>' --password-stdin
TAG=0.1.0 just image-push
kubectl -n tonys-gis get secret harbor-tonys-gis-pull
```

첫 번째 명령은 builder가 robot account로 push할 수 있는지 확인한다. 두 번째 명령은 image reference가 registry에 존재하게 만든다. 세 번째 명령은 Kubernetes namespace에 pull credential이 준비되었는지 확인한다. 셋 중 하나만 통과해도 배포가 성공했다고 볼 수 없다.

## Skaffold는 image와 manifest의 결합을 관리한다 🧩

Kubernetes manifest에는 image reference가 들어간다. 여기서 자주 생기는 문제는 그 reference가 build 결과와 동기화되어야 한다는 점이다. Skaffold는 Kubernetes 애플리케이션의 build, push, deploy workflow를 자동화하는 도구이며, artifact와 deployer를 같은 설정 파일에서 관리한다.[^skaffold]

예시 설정은 `envTemplate` tag policy, custom build command, kustomize manifest, kubectl deployer를 함께 둔다.

```yaml
apiVersion: skaffold/v4beta8
kind: Config
metadata:
    name: tonys-gis
build:
    tagPolicy:
        envTemplate:
            template: "{{.TAG}}"
    artifacts:
        - image: harbor.example.internal/tonys-gis/tonys-gis
          custom:
              buildCommand: scripts/skaffold-podman-build.sh
    local:
        push: true
manifests:
    kustomize:
        paths:
            - deploy/k8s/base
deploy:
    kubectl: {}
```

이 설정의 중심은 이미지 이름과 manifest 안의 image reference를 같은 계산 결과로 묶는 데 있다. `tagPolicy`가 태그를 정하고, artifact build가 그 태그의 이미지를 만든 뒤, render 단계가 Deployment의 image field를 같은 값으로 채운다. `local.push: true`는 그 이미지를 registry에 올리는 경로를 만들고, `deploy.kubectl`은 렌더링된 manifest를 Kubernetes API server로 전달한다.[^skaffold-kubectl]

custom build script는 Podman과 Buildah 중 하나를 선택할 수 있게 만든다.

```bash
runtime="${CONTAINER_RUNTIME:-podman}"
context="${BUILD_CONTEXT:-.}"
image="${IMAGE:?Skaffold must provide IMAGE for custom builds}"
push_image="${PUSH_IMAGE:-false}"

if [[ "${runtime}" == "buildah" ]]; then
  buildah bud --layers -t "${image}" "${context}"
  [[ "${push_image}" == "true" ]] && buildah push "${image}"
else
  podman build --layers -t "${image}" "${context}"
  [[ "${push_image}" == "true" ]] && podman push "${image}"
fi
```

이 방식의 장점은 CI 도구와 local runner가 같은 `skaffold.yaml`을 공유한다는 점이다. 단점은 Skaffold가 image reference와 manifest를 맞춰주는 도구일 뿐, DB secret, registry credential, route, CRD, runtime health를 대신 보장하지 않는다는 점이다.

Skaffold 경계에서는 render와 deploy를 분리한다.

```bash
TAG=0.1.0 just skaffold-render
TAG=0.1.0 just cd-plan
CONFIRM_DEPLOY=tonys-gis TAG=0.1.0 just cd
```

`skaffold-render`는 manifest가 어떻게 바뀔지만 확인한다. `cd-plan`은 test, build, manifest render를 묶어 배포 전 실패를 잡는다. `cd`는 명시적 확인값을 요구한 뒤 `skaffold run`을 실행한다. 이 순서를 분리하면 “렌더 실패”, “빌드 실패”, “클러스터 적용 실패”가 다른 증거로 남는다.

## Kubernetes manifest는 실행 조건을 문서화한다 ⚙️

Kubernetes Deployment는 컨테이너를 실행하는 선언이다. 그러나 배포 가능한 API의 조건은 Deployment 하나로 끝나지 않는다. ConfigMap, Secret, Service, route, NetworkPolicy, probes, resources가 함께 맞아야 한다.

```mermaid
flowchart TB
    CM[ConfigMap<br/>non-secret config] --> DEP[Deployment]
    SEC[Secret<br/>password] --> DEP
    SA[ServiceAccount<br/>imagePullSecrets] --> DEP
    DEP --> POD[Pod]
    POD --> SVC[Service]
    ROUTE[HTTPRoute] --> SVC
    NP[CiliumNetworkPolicy] --> POD
```

이 그림은 실행 조건을 세 묶음으로 나눈다. ConfigMap과 Secret은 컨테이너가 시작될 때 필요한 설정을 공급한다. Service와 HTTPRoute는 Pod가 교체되어도 request가 들어오는 경로를 유지한다.[^gateway-api] NetworkPolicy는 API가 DB, DNS, Prometheus, OTLP endpoint와 통신할 수 있는 범위를 제한한다. Deployment만 맞고 이 주변 조건이 어긋나면 Pod는 떠 있어도 API는 동작하지 않는다.

예시 ConfigMap과 Secret 참조는 다음처럼 나뉜다.

```yaml
env:
    - name: TONYS_GIS_DB_URL
      valueFrom:
          configMapKeyRef:
              name: tonys-gis-config
              key: TONYS_GIS_DB_URL
    - name: TONYS_GIS_DB_PASSWORD
      valueFrom:
          secretKeyRef:
              name: tonys-gis-db
              key: password
```

이 분리는 운영 편의보다 사고 범위 때문에 중요하다. DB URL과 username은 manifest review에서 확인되어야 하지만, password는 Git repository에 들어가면 안 된다. 따라서 manifest audit은 `kind: Secret` 파일이 commit되지 않았는지, ConfigMap에 password key가 없는지 검사해야 한다.

probe도 구분해서 둔다. Kubernetes의 liveness, readiness, startup probe는 컨테이너 상태를 판단하는 서로 다른 신호다.[^k8s-probes]

```yaml
startupProbe:
    httpGet:
        path: /tonys-gis/actuator/health/readiness
        port: http
readinessProbe:
    httpGet:
        path: /tonys-gis/actuator/health/readiness
        port: http
livenessProbe:
    httpGet:
        path: /tonys-gis/actuator/health/liveness
        port: http
```

startup probe는 시작 시간이 긴 애플리케이션을 liveness 실패로 오판하지 않게 한다. readiness probe는 Service endpoint에 들어갈 수 있는지 결정한다. liveness probe는 재시작이 필요한 멈춤 상태를 판단한다. 이 셋을 같은 의미로 취급하면 rollout은 성공했는데 트래픽은 실패하는 상태를 놓치기 쉽다.

manifest 단계의 작은 검증은 정적 audit이다.

```bash
just k8s-render
just observability-render
just verify-manifests
```

정적 audit은 Deployment, Service, ServiceAccount, HTTPRoute, ConfigMap, image pull secret 참조, probe, graceful shutdown, NetworkPolicy, observability resource가 렌더링 결과에 존재하는지 확인한다. 다만 이 단계는 “manifest 구조가 의도와 맞다”만 보여준다. 실제 cluster에서 Pod가 뜨고 request를 처리한다는 증거는 아니다.

## rollout은 적용이 아니라 수렴 확인이다 🚦

`kubectl apply`가 성공했다는 말은 API server가 manifest를 받아들였다는 뜻이다. Deployment controller가 새 ReplicaSet을 만들고, kubelet이 Pod를 실행하고, readiness probe가 통과하고, Service endpoint가 붙는 과정은 별도다.

```mermaid
sequenceDiagram
    participant User as operator
    participant API as kube-apiserver
    participant Deploy as deployment controller
    participant Node as kubelet
    participant App as GIS API

    User->>API: apply rendered manifests
    API->>Deploy: desired state updated
    Deploy->>API: create ReplicaSet and Pod
    Node->>API: watch assigned Pod
    Node->>App: start container
    App-->>Node: readiness endpoint OK
    Node->>API: Pod Ready
```

적용은 첫 번째 단계에서 끝난다. rollout 검증은 마지막 단계까지 확인해야 한다. 특히 Service endpoint가 비어 있으면 Pod가 Running이어도 트래픽은 전달되지 않는다.

검증 스크립트는 rollout 이후 다음 항목을 확인해야 한다.

| 검증 항목          | 확인하는 실패                               |
| ------------------ | ------------------------------------------- |
| namespace label    | Pod Security 수준 누락                      |
| ConfigMap, Secret  | 실행 설정 또는 password 누락                |
| image pull secret  | private registry pull 실패                  |
| rollout status     | Deployment가 원하는 replica로 수렴하지 못함 |
| Service endpoint   | readiness 통과 Pod가 없음                   |
| route backend      | 외부 path가 Service로 연결되지 않음         |
| NetworkPolicy      | DB, DNS, Prometheus, OTLP 경로 차단         |
| actuator endpoints | 애플리케이션 health/metrics 미노출          |
| API smoke          | 실제 CRUD/search/validation 동작 실패       |

```bash
kubectl -n tonys-gis rollout status deployment/tonys-gis
kubectl -n tonys-gis get pods,svc,endpoints,httproute
just verify-k8s-rollout 'https://api.example.internal/tonys-gis'
```

`verify-k8s-rollout` 같은 명령은 deployment 상태와 HTTP API를 함께 확인해야 한다. GIS API라면 단순 `/health`만 호출해서는 부족하다. Facility와 ConstructionZone의 생성, 조회, 검색, nearby 검색, GeoJSON 좌표 순서, validation error, 삭제 후 404까지 확인해야 애플리케이션이 DB와 spatial query 경로를 실제로 사용했다는 증거가 된다.

## observability는 dashboard가 아니라 질의 가능한 증거다 📈

운영 가능한 배포는 장애가 났을 때 무엇이 느려졌는지, 어떤 요청이 실패했는지, 같은 요청의 log와 trace를 연결할 수 있어야 한다. dashboard JSON이 렌더링된 것만으로는 부족하다. Prometheus, Loki, Tempo, Grafana가 실제 데이터를 조회할 수 있어야 한다.

GIS API에서 최소한 봐야 하는 신호는 다음 네 가지다.

| 신호              | 예시 metric 또는 query                              | 판단                            |
| ----------------- | --------------------------------------------------- | ------------------------------- |
| HTTP 실패율       | `http_server_requests_seconds_count{status=~"5.."}` | API 5xx 증가                    |
| 공간 검색 latency | `gis_spatial_search_duration_seconds_bucket`        | nearby 검색 p95                 |
| 공간 검색 거절    | `gis_spatial_search_rejected_total`                 | 잘못된 radius/좌표 요청 증가    |
| 처리된 API error  | `gis_api_errors_total`                              | exception handler를 통과한 오류 |

Prometheus scrape는 ServiceMonitor 또는 annotation으로 구성할 수 있다. Prometheus Operator 환경에서는 ServiceMonitor가 Service selector와 endpoint path를 통해 scrape 대상을 선언한다.[^prometheus-operator-servicemonitor]

```yaml
apiVersion: monitoring.coreos.com/v1
kind: ServiceMonitor
spec:
    selector:
        matchLabels:
            app.kubernetes.io/name: tonys-gis
    endpoints:
        - port: http
          path: /tonys-gis/actuator/prometheus
```

metric label은 낮은 cardinality를 유지해야 한다. `target`, `outcome`, `sort`, `origin`처럼 값의 종류가 제한된 label은 집계에 적합하다. `facilityId`, `latitude`, `longitude`, exception message처럼 값이 계속 늘어나는 label은 시계열 수를 폭증시킨다.

관측 검증은 endpoint가 열리는지와 데이터가 실제로 들어오는지를 모두 확인한다.

```bash
PROMETHEUS_URL='<prometheus-url>' \
LOKI_URL='<loki-url>' \
TEMPO_URL='<tempo-url>' \
GRAFANA_URL='<grafana-url>' \
just verify-observability 'https://api.example.internal/tonys-gis'
```

여기서는 readiness와 Prometheus endpoint를 호출한 뒤, 성공 요청과 실패 요청을 발생시킨다. 그 다음 Prometheus에서 metric sample을 조회하고, Loki에서 trace ID가 포함된 log를 찾고, Tempo에서 같은 trace를 조회하고, Grafana dashboard가 기대 panel과 query를 갖는지 확인한다. dashboard를 만들었다는 사실이 아니라 질의 가능한 데이터가 있다는 사실을 증거로 삼는다.

# 배포 파이프라인을 작은 증거로 쪼개기

## 배포 파이프라인을 단계별 증거로 만든다 🧪

아래 순서는 하나의 deploy 명령으로 모든 것을 끝내지 않는다. 각 단계가 증명하는 범위를 좁게 유지한다.

| 사전 조건                      | 필요한 이유                                       |
| ------------------------------ | ------------------------------------------------- |
| `kubectl` current context      | manifest를 적용할 cluster를 잘못 고르지 않기 위함 |
| Harbor robot account           | builder가 image를 push하기 위함                   |
| `harbor-tonys-gis-pull` Secret | kubelet이 private image를 pull하기 위함           |
| DB 접근 정보                   | runtime smoke가 실제 persistence 경로를 쓰기 위함 |
| Gateway API와 HTTPRoute        | 외부 HTTP path가 Service로 연결되기 위함          |
| Cilium NetworkPolicy           | 선언한 ingress/egress 정책이 실제로 해석되기 위함 |
| Prometheus/Loki/Tempo/Grafana  | observability 검증이 live query를 수행하기 위함   |
| `podman`, `skaffold`, `just`   | local build, render, verification recipe 실행용   |

사전 조건은 배포 명령의 일부가 아니라 배포 명령이 의존하는 실행 환경이다. 이 표가 비어 있으면 실패 원인이 애플리케이션인지, registry 권한인지, cluster 기능인지 구분하기 어렵다.

### 1. 애플리케이션과 manifest를 먼저 정적으로 검증한다

```bash
./gradlew --no-daemon test
./gradlew --no-daemon :boot:bootJar
just k8s-render
just observability-render
just verify-manifests
just skaffold-render
```

이 단계에서는 코드, jar, Kubernetes YAML, observability YAML, Skaffold render가 서로 깨지지 않았는지 확인한다. cluster 접근이 없어도 실행할 수 있으므로 가장 먼저 실패해야 한다.

### 2. 이미지를 실제 실행 단위로 검증한다

```bash
TAG=0.1.0 just image-build
TAG=0.1.0 just image-inspect
TONYS_GIS_DB_PASSWORD='<database-password>' TAG=0.1.0 just verify-image-runtime
```

`verify-image-runtime`은 DB 접근이 가능한 환경에서만 의미가 있다. 컨테이너가 readiness에 도달하고 smoke test를 통과해야 이미지가 실행 가능한 artifact라고 말할 수 있다.

### 3. registry와 pull credential을 분리해서 확인한다

```bash
podman login <registry> --username '<robot-account>' --password-stdin
TAG=0.1.0 just image-push
kubectl -n tonys-gis get secret harbor-tonys-gis-pull
kubectl -n tonys-gis get serviceaccount tonys-gis -o yaml
```

push 권한과 pull 권한은 같은 문제가 아니다. builder가 Harbor에 push할 수 있어도 Kubernetes namespace에 pull secret이 없으면 Pod는 이미지를 가져오지 못한다.

### 4. 배포 전 plan과 실제 deploy를 분리한다

```bash
TAG=0.1.0 just cd-plan
CONFIRM_DEPLOY=tonys-gis TAG=0.1.0 just cd
```

`cd-plan`은 배포 전 검증과 render 결과를 확인한다. `cd`는 명시적 확인값이 있을 때만 실행된다. 이 구분은 실수로 cluster state를 바꾸는 일을 줄이고, 실패 로그도 plan 단계와 deploy 단계로 나뉘게 한다.

### 5. rollout과 API smoke를 통합 검증한다

```bash
just verify-k8s-rollout 'https://api.example.internal/tonys-gis'
```

rollout 검증은 `kubectl rollout status`에서 멈추면 안 된다. Service endpoint, route backend, NetworkPolicy, readiness, Prometheus endpoint, API smoke를 함께 확인해야 한다.

### 6. observability를 live query로 검증한다

```bash
PROMETHEUS_URL='<prometheus-url>' \
LOKI_URL='<loki-url>' \
TEMPO_URL='<tempo-url>' \
GRAFANA_URL='<grafana-url>' \
just verify-observability 'https://api.example.internal/tonys-gis'
```

metrics, logs, traces, dashboard가 모두 실제 질의로 확인되어야 한다. manifest render와 dashboard JSON parse는 필요한 검증이지만 충분한 검증은 아니다.

# 정리

GIS API 배포에서 피해야 할 판단은 “명령이 성공했으니 배포가 됐다”이다. `bootJar` 성공은 jar를 증명한다. image build 성공은 local image를 증명한다. image push 성공은 registry 저장을 증명한다. manifest render 성공은 YAML 생성을 증명한다. `kubectl apply` 성공은 API server가 요청을 받았음을 증명한다.

운영 가능한 배포는 그 뒤에 남아 있다. Pod가 image를 pull하고, readiness에 도달하고, Service endpoint에 붙고, route로 접근되고, DB-backed API smoke가 통과하고, Prometheus/Loki/Tempo/Grafana에서 증거가 조회되어야 한다.

| 단계                   | 통과가 증명하는 것 | 증명하지 못하는 것       |
| ---------------------- | ------------------ | ------------------------ |
| `bootJar`              | jar 생성           | 컨테이너 실행            |
| `image-build`          | 이미지 생성        | registry pull 권한       |
| `image-push`           | registry 저장      | Pod readiness            |
| `skaffold-render`      | manifest 렌더링    | cluster 적용             |
| `kubectl apply`        | desired state 접수 | rollout 수렴             |
| `rollout status`       | Deployment 수렴    | API 기능 정상            |
| `verify-k8s-rollout`   | 주요 HTTP 기능     | metrics/logs/traces 조회 |
| `verify-observability` | 관측 데이터 조회   | 장기 부하와 장애 복구    |

내가 원하는 배포 파이프라인은 빠른 명령 하나가 아니라, 각 경계에서 멈출 수 있는 증거의 체인이다. Harbor는 artifact와 권한 경계를 만들고, Skaffold는 image와 manifest의 결합을 관리하며, Kubernetes 검증은 실제 실행과 트래픽 경로를 확인한다. GIS API처럼 DB와 공간 쿼리에 의존하는 서비스에서는 smoke test와 observability query가 배포 판단의 마지막 경계가 된다.

[^k8s-images]: [Kubernetes Documentation — Images](https://kubernetes.io/docs/concepts/containers/images/)

[^harbor-projects]: [Harbor Documentation — Create Projects](https://goharbor.io/docs/2.14.0/working-with-projects/create-projects/)

[^harbor-robot]: [Harbor Documentation — Create Project Robot Accounts](https://goharbor.io/docs/2.14.0/working-with-projects/project-configuration/create-robot-accounts/)

[^k8s-private-registry]: [Kubernetes Documentation — Pull an Image from a Private Registry](https://kubernetes.io/docs/tasks/configure-pod-container/pull-image-private-registry/)

[^skaffold]: [Skaffold Documentation — Concepts](https://skaffold.dev/docs/design/)

[^skaffold-kubectl]: [Skaffold Documentation — Kubectl Deployer](https://skaffold.dev/docs/deployers/kubectl/)

[^gateway-api]: [Kubernetes Documentation — Gateway API](https://kubernetes.io/docs/concepts/services-networking/gateway/)

[^k8s-probes]: [Kubernetes Documentation — Liveness, Readiness, and Startup Probes](https://kubernetes.io/docs/concepts/configuration/liveness-readiness-startup-probes/)

[^prometheus-operator-servicemonitor]: [Prometheus Operator Documentation — ServiceMonitor](https://prometheus-operator.dev/docs/api-reference/api/#monitoring.coreos.com/v1.ServiceMonitor)
