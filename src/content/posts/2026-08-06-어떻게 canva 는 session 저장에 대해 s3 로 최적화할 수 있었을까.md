---
description: "수억건 트래픽을 처리하는 Canva 는 왜 Session 및 Cookie 에 대한 Cache Layer 에 S3 를 썼을까?"
tags: ["infra", "system-design"]
lang: ko
draft: false
---

# Introduction

Geeknews 를 탐색하다가 [Canva는 어떻게 수억 건의 사용자 세션을 빠르고 안전하게 유지할까?](https://news.hada.io/topic?id=32156) 의 글을 보게되었다.
시스템 디자인의 기술 기고글이였는데 기존에 내가 가지고 있던 편견을 깨부셨다.
흥미롭기도 하고 어떤 내용을 다루고 있었으며 왜 이렇게 해야만 했었는지 궁금했다.
이와 더불어 왜 Canva 만이 적용가능한 솔루션인지도 정리해보았다.
본 포스트에서는 해당 내용들을 다뤄보려고 한다.

> [!NOTE]
>
> 원문에서 인증인가가 아닌 revocation 에 집중하여 다뤘으므로
> 본 포스트 또한 해당 부분에 대해서만 정리하였다

> [!IMPORTANT]
>
> 내가 정리한 내용이라 틀릴 수 있다.
> 따라서 자세한 내용은 [원문 링크](https://www.canva.dev/blog/engineering/session-revocations-at-scale/) 를 참고하자.
> 읽을 때 immersive translation 도움을 받으면 쉽게 읽을 수 있다.

# About Handling Session & Cookie

사용자의 인증인가 정보를 처리할 때는 다음과 같은 순서로 처리한다

1. Client 에서 Browser 나 App 에서 사용자 메타데이터와 인증정보를 Session 및 Cookie 에 데이터를 저장하여 서버에 넘긴다.
2. Server 는 넘겨받은 Session 및 Cookie 에 대해 인증인가를 처리한다

이와 같이 Session 및 Cookie 를 다룰 때 내부에 어떤 데이터를 저장하게 할 것이며 어느 위치에서 권한 체킹을 해야하는지를 설계해야한다.
또한 주의해야할 점은 권한이 변경되었다거나 탈퇴하는 경우(revocation) 에 대한 처리이다. Server 는 이미 revocated request 에 대해 정상처리하지 않아야한다.

보통은 이러한 validation 및 revocation 처리를 위해 별도의 gateway 를 앞단에 두어 판별하는 편이다.
이 때 MySQL 만을 가지고 state machine 처리를 하게 된다면 connection 및 bottleneck 의 지점이 될 수 있다.
따라서 보통은 in-memory 를 활용하는 편이고, 이 때 redis 를 활용하곤 한다.

다만 **Canva 의 경우는 다르다.** Canva 는 이러한 핸들링이 1초에 수천 수백만건이라고 한다.
그렇다면 그들은 어떻게 해결하였을까?
요컨데 **Canva 는 이를 해결하기 위해 Leader 선출에 따른 Gateway Cluster 와 S3 Chunk 를 활용하였다고 한다.**
어떤 구조로 Gateway 를 설계하였으며 S3 Chunk 를 디자인했는지 살펴보자

# System Degisn

## Components

우선 Top-Down 관점으로 전체 아키텍처 구조부터 살펴본 뒤 S3 Chunk 디자인을 살펴보자
각 Component 는 아래 구성과 같으며 역할은 다음과 같다

- **Gateway**는 Request를 처리하며 Revocation Chunk를 메모리에 적재하여 조회한다.
- **Revocation Worker**는 MySQL의 Revocation을 S3 Chunk로 동기화한다.
- **ZooKeeper**는 여러 Worker 중 하나를 Leader로 선출하여 불필요한 충돌을 줄인다.

```mermaid
flowchart LR
    C[Client]
    G[Gateway Cluster]
    W[Revocation Worker Cluster]
    Z[ZooKeeper Cluster]
    M[(MySQL)]
    S[(S3 Chunks)]

    C -->|TLS| G

    G --> M
    G --> S

    W --> M
    W --> S
    Z --> W

    %% G -->|TLS + DB Auth| M
    %% G -->|TLS + AWS IAM| S

    %% W -->|TLS + DB Auth| M
    %% W -->|TLS + AWS IAM| S
    %% W -->|TLS / SASL / ACL| Z
```

## Revocation Scenario

이런 구성에 따라 어떤 순서대로 어떻게 호출할까?
다음 mermaid 구조도는 이에 대한 overview 이다.
권한 수정이나 세션 정보 변경에도 아래와 같은 흐름으로 처리된다고 보면 된다. -- ~~사실 동일하다고는 원문에 명세되어있지 않지만 동일할 것이다~~

- Revocation은 **MySQL(Source of Truth)** 에 먼저 저장된다.
- Leader Worker가 Batch 단위로 MySQL → S3를 동기화한다.
- Gateway는 Startup 또는 주기적으로 최신 Chunk를 내려받아 메모리에 유지한다.
- Request마다 Binary Search만 수행하므로 DB 조회가 발생하지 않는다.

```mermaid
sequenceDiagram
    participant C as Client / Admin
    participant G as Gateway
    participant M as MySQL
    participant Z as ZooKeeper
    participant W as Leader Worker
    participant S as S3

    C->>G: Revoke Session
    G->>M: Insert Revocation

    W->>Z: Leader Election
    Z-->>W: Leader

    loop Periodic Sync
        W->>M: Fetch New Revocations
        W->>S: GET Latest Chunk
        W->>W: Merge + Sort
        W->>S: Conditional PUT
        W->>M: Advance Checkpoint
    end

    G->>S: Download Recent Chunks
    G->>G: Binary Search per Request
```

이를 Client 요청부터 Gateway, Memory, MySQL 까지 거치는 구조도로 보자면 다음과 같을 것이다

- 대부분의 Request는 **Gateway 메모리 조회만 수행**한다.
- Cookie Refresh가 필요한 경우에만 MySQL을 조회한다.
- 따라서 MySQL은 Request Path의 병목이 되지 않는다.

```mermaid
flowchart LR
    Client
        -->|Cookie| Gateway

    Gateway
        -->|Binary Search| Memory[(In-Memory Chunks)]

    Memory
        -->|Hit| Allow[Allow]

    Memory
        -->|Revoked| Reject[Reject]

    Gateway
        -. Cookie Refresh .->
        MySQL[(MySQL)]
```

## Why S3 ?

그렇다면 in-memory dbms 인 redis 나 dragonfly 를 사용하면 될텐데 왜 S3 를 사용하는 것을 고려했을까?

> [링크](https://www.canva.dev/blog/engineering/session-revocations-at-scale/#:~:text=The%20main%20problem%20is%20that%20Redis%20isn%E2%80%99t%20typically%20deployed%20in%20a%20fully%20durable%20configuration%2C%20and%20we%20would%20still%20need%20to%20manage%20the%20Redis%20cluster%20itself.%20We%20would%20just%20be%20moving%20our%20problems%20from%20one%20datastore%20to%20another%2C%20while%20adding%20significant%20complexity%20to%20keep%20the%20cache%20consistent.)
>
> The main problem is that Redis isn’t typically deployed in a fully durable configuration, and we would still need to manage the Redis cluster itself.
> We would just be moving our problems from one datastore to another, while adding significant complexity to keep the cache consistent.

요컨데, 수억 개 세션의 revocation 정보를 Managed Redis 에 오래 보관하면 RAM 비용이 매우 크다.
또한 Redis 는 Fully Durable 하지 못 하므로 Cluster 를 형성해야하는데 이에 대한 관리비용도 만만치 않다
따라서 각 요청마다 blob 형태로 변환하여 S3 Chunk 로 올려서 이를 merge 하여 in memory 에 들고 있게끔 하는 구조를 채택하였다한다
그렇다면 각각의 데이터는 어떤 형태로 저장될까? 어떻게 다루기에 S3 Chunk 로 사용할 수 있었을까?

# Internal Data & Sync

## Format of Chunk

> [링크](https://www.canva.dev/blog/engineering/session-revocations-at-scale/#:~:text=Each%20revocation%20contains,our%20S3%20bucket)
>
> revocation chunks just being a flat array of these 16-byte elements. By sorting this array, we can efficiently binary search each chunk to find revocations that apply to a specific principal.

![canva s3 chunk format 이미지](https://www.canva.dev/_next/static/media/bucket-format.f5087069.png)

하나의 Revocation은 `Principal`과 `Timestamp`를 포함하며 이를 16 Byte의 Binary Format으로 압축하여 저장한다.

S3에는 30분 단위의 Revocation Chunk가 저장되며, 각 Chunk는 **16 Byte Binary Element가 정렬된 Flat Array**이다.

```text
Chunk

[
  {principal=1, ts=...},
  {principal=1, ts=...},
  {principal=2, ts=...},
  ...
]
```

따라서 Gateway는 별도의 Deserialize 없이 다운로드한 Byte Array를 그대로 사용할 수 있으며, 이전 Java Object 기반 구현 대비 메모리 사용량도 크게 감소하였다.

## Why Binary Search?

Gateway는 모든 Request마다 해당 Cookie가 이미 Revocation 되었는지를 확인해야 한다.
이를 위해 메모리에 적재된 Revocation Chunk에서 해당 `Principal`을 탐색한다.
Chunk는 Principal 기준으로 정렬되어 있으므로, 아래 처리만으로 Revocation 여부를 빠르게 판단할 수 있다.
즉, HashMap이나 여러 Java Object를 유지하는 대신 **Dense Binary Array + Binary Search**를 선택하여 메모리 사용량과 Cache Locality를 함께 확보한 것이다.

```text
Principal
↓
Binary Search (Lower/Upper Bound)
↓
해당 Principal의 Revocation Range
↓
Timestamp 비교
```

즉, HashMap이나 여러 Java Object를 유지하는 대신 **Dense Binary Array + Binary Search**를 선택하여 메모리 사용량과 Cache Locality를 함께 확보한 것이다.

## How to Store, Sync with MySQL?

> [링크](https://www.canva.dev/blog/engineering/session-revocations-at-scale/#:~:text=The%20worker%20continually%20scans)
>
> The worker continually scans our database and fetches large batches of revocations which haven’t yet been uploaded to S3. The worker then fetches the latest chunk (or creates a new one if sufficient time has passed), inserts the new revocations into the sorted array, and then re-uploads the chunk.

Revocation은 먼저 **MySQL(Source of Truth)** 에 기록된다.
이후 Background Worker는 아직 S3에 반영되지 않은 Revocation을 Batch 단위로 조회한다.

```text
MySQL
↓
Fetch Unprocessed Revocations
↓
Download Latest Chunk
↓
Merge into Sorted Array
↓
Conditional PUT
↓
S3 Chunk
```

S3는 Object Storage이므로 **Partial Update를 지원하지 않는다.**
따라서 Worker는 Chunk를 다운로드한 뒤 메모리에서 Merge를 수행하고, **Chunk 전체를 다시 업로드**한다.
또한 여러 Worker가 동시에 실행되더라도 Lost Update가 발생하지 않도록 Conditional PUT을 이용한 Optimistic Concurrency Control을 사용한다.
Leader Election은 충돌을 줄이는 최적화일 뿐이며, 정합성은 Conditional PUT이 보장한다.

# No More Optimization Space? Why Not LSM Tree?

LSM Tree는 Immutable Segment를 계속 Append한 뒤, Background에서 Compaction을 수행하는 구조이다.

```text
Append
↓
Immutable Segment
↓
Compaction
↓
Merged Segment
```

이 방식을 적용하면 기존 Chunk를 계속 Rewrite하지 않아도 되므로 쓰기 비용을 줄일 수 있다.
하지만 조회 시에는 다음과 같은 이슈가 있다.

- 여러 Segment를 동시에 탐색해야 하며
- Binary Search를 여러 번 수행해야 하고
- Compaction에 따른 CPU 사용량이 증가하며
- Gateway의 조회 로직도 복잡해진다.

```text
Chunk 1
Chunk 2
Chunk 3
...
```

반면 Session Revocation은 **읽기는 매우 빈번하지만 쓰기는 상대적으로 드문** 워크로드이다.
따라서 **"읽기를 단순하게 만들고 쓰기를 조금 더 비싸게 만든다."** 는 선택이 전체 시스템에서는 더 합리적일 수 있다.

물론 Canva 내부에서 이러한 트레이드오프를 실제로 고려했는지는 공개되지 않았다.
진실은 저 너머 canva 에 ,,,
