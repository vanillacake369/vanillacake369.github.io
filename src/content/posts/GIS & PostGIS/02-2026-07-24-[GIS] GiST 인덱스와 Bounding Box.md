---
description: "PostGIS 공간 predicate가 bounding box 후보 필터와 exact predicate recheck를 거쳐 결과를 만드는 과정을 MBR, false positive, planner cost 관점에서 정리한다."
tags: [database]
lang: ko
draft: false
---

# Why? 공간 인덱스가 있어도 왜 느릴 수 있는가

지도 화면에서 현재 viewport 안의 시설물을 조회한다고 가정한다. API는 왼쪽 아래 좌표와 오른쪽 위 좌표를 받고, 서버는 이 사각형과 겹치는 시설물, 도로, 행정구역을 찾는다.

```http
GET /features?minLon=127.02&minLat=37.49&maxLon=127.04&maxLat=37.51
```

처음에는 `ST_Intersects(geom, viewport)`에 GiST index만 있으면 충분해 보인다. 그러나 공간 인덱스는 실제 geometry 관계를 곧바로 확정하지 않는다. 먼저 사각형 후보를 줄이고, 남은 후보에 정확한 공간 predicate를 다시 적용한다.

```mermaid
flowchart TD
    QUERY["query geometry<br/>viewport, radius, polygon"] --> BOX["bounding box 생성"]
    BOX --> INDEX["GiST index 탐색<br/>bbox overlap"]
    INDEX --> CANDIDATE["candidate rows<br/>정답일 수 있는 row"]
    CANDIDATE --> PREDICATE["exact predicate<br/>ST_Intersects, ST_Contains, ST_DWithin"]
    PREDICATE --> RESULT["final rows"]
```

`INDEX` 단계는 "정답이다"를 말하지 않는다. "정답일 가능성이 있다"를 말한다. `PREDICATE` 단계에서 실제 geometry 관계를 계산해야 결과가 확정된다. 이 구조 때문에 같은 결과 80건을 반환하더라도 후보가 100건인 plan과 50,000건인 plan의 비용은 다르다.

> [!NOTE]
> **Predicate**
>
> predicate는 참·거짓을 반환하는 조건 함수다. 공간 쿼리에서는 `ST_Intersects`, `ST_Contains`, `ST_DWithin` 같은 함수가 predicate 역할을 한다. bounding box overlap은 후보 조건이고, exact predicate는 업무 결과를 확정하는 조건이다.

# What? GiST는 어떤 순서로 후보를 줄이는가

## MBR은 geometry를 감싸는 최소 사각형이다 📦

모든 polygon과 line을 직접 비교하면 비용이 크다. 후보를 먼저 줄이려면 geometry보다 싼 요약 값이 필요하다. 그 요약 값이 bounding box 또는 MBR이다.

PostGIS의 `ST_Envelope`는 geometry의 bounding box를 geometry로 반환한다.[^postgis-envelope] bounding box는 `minX`, `minY`, `maxX`, `maxY` 네 경계로 표현할 수 있다.

> [!NOTE]
> **MBR**
>
> MBR은 Minimum Bounding Rectangle이다. geometry를 완전히 포함하는 축 정렬 사각형이다. 실제 geometry 자체가 아니라 빠른 후보 판정을 위한 요약 값이다.

L자 polygon을 보면 MBR의 장점과 한계가 동시에 보인다.

```text
L-shaped polygon A

y
8  +---------+  <- MBR(A)
7  | ####    |
6  | ####    |
5  | ####    |
4  | ####    |
3  | ####    |
2  | ########|
1  | ########|
0  +---------+
   0 1 2 3 4 5 6 7 8 x

# = 실제 polygon
사각형 = polygon을 완전히 포함하는 MBR
```

MBR은 실제 polygon보다 단순하다. 하지만 실제 polygon의 빈 공간까지 포함한다. 위 그림에서 오른쪽 위 빈 영역은 실제 polygon이 아니지만 MBR 안에 들어간다.

## bbox overlap에서 no가 나오면 후보에서 제외된다 🧮

MBR로 가장 싸게 할 수 있는 판단은 부정 판정이다. 두 MBR이 겹치지 않으면 실제 geometry도 겹칠 수 없다.

```text
case 1: MBR이 겹치지 않음

feature MBR             query MBR
+---------+             +-----+
| polygon |             |  Q  |
+---------+             +-----+

결론: 실제 geometry도 교차할 수 없음
```

실제 geometry가 query region과 교차한다면 그 geometry를 완전히 감싸는 MBR도 query region 또는 query MBR과 겹쳐야 한다. 그래서 정상 데이터와 정상 operator에서 bounding box 후보 필터는 정답을 후보 단계에서 제거하지 않는 방향으로 동작한다.

> [!IMPORTANT]
> **False negative**
>
> false negative는 실제 정답인데 후보 단계에서 제외되는 경우다. MBR이 geometry를 완전히 포함한다는 전제가 맞으면 bbox overlap 필터는 이런 정답 제거를 피한다. 좌표계 오류, 잘못 만든 query geometry, invalid geometry는 인덱스 구조가 아니라 데이터 품질 문제로 분리해서 봐야 한다.

## bbox overlap에서 yes가 나와도 정답은 아니다 🔎

MBR이 겹친다는 사실은 실제 geometry가 겹친다는 뜻이 아니다. PostGIS의 `&&` operator는 두 geometry의 2D bounding box가 겹치면 `TRUE`를 반환한다.[^postgis-overlaps] 이 operator는 index 조건으로 유용하지만 exact predicate가 아니다.

```text
case 2: MBR은 겹치지만 실제 geometry는 겹치지 않음

L-shaped polygon A with MBR       query polygon Q

y
8  +---------+
7  | ####    |
6  | ####  Q |
5  | #### QQQ|
4  | ####  Q |
3  | ####    |
2  | ########|
1  | ########|
0  +---------+
   0 1 2 3 4 5 6 7 8 x

결론:
- A의 MBR과 Q는 겹침
- A의 실제 polygon과 Q는 겹치지 않음
- bbox 단계에서는 candidate
- exact predicate 단계에서는 제거
```

이 row가 false positive다. 후보에는 들어왔지만 최종 결과는 아니다. PostGIS 워크숍도 spatial index가 geometry 자체가 아니라 feature의 bounding box를 index하고, 먼저 box 교차 후보를 찾은 뒤 실제 geometry 교차를 계산한다고 설명한다.[^postgis-workshop-indexing]

> [!NOTE]
> **False positive**
>
> false positive는 후보 단계에서는 남았지만 exact predicate 단계에서 제거되는 row다. 빈 공간이 큰 polygon, 길게 휘어진 line, 서로 떨어진 multi geometry에서 늘어나기 쉽다. false positive가 많으면 heap fetch와 predicate recheck 비용이 커진다.

## union region은 큰 MBR을 만들 수 있다 🧩

떨어진 여러 polygon을 하나의 `MultiPolygon`이나 union geometry로 묶으면 업무 객체는 단순해질 수 있다. 그러나 인덱스 관점에서는 MBR이 커질 수 있다. 실제 geometry 사이의 빈 공간까지 하나의 큰 사각형 안에 들어가기 때문이다.

```text
case 3: 떨어진 두 polygon을 하나의 geometry로 묶은 경우

y
8  +-------------------+  <- MBR(union region)
7  | ####              |
6  | ####      Q       |
5  | ####     QQQ      |
4  | ####      Q       |
3  |                   |
2  |              #### |
1  |              #### |
0  +-------------------+
   0 1 2 3 4 5 6 7 8 9 x

결론:
- 실제 면은 왼쪽 위와 오른쪽 아래에만 있음
- Q는 실제 면 사이의 빈 공간에 있음
- MBR은 Q와 겹치므로 candidate가 됨
- ST_Intersects(union_region, Q)는 false가 됨
```

union geometry가 항상 잘못된 모델은 아니다. 하나의 정책 권역이나 하나의 행정 객체를 하나의 geometry로 다뤄야 하는 요구사항도 있다. 판단 기준은 후보 수다. 큰 MBR이 넓은 빈 공간을 덮으면 index hit가 늘고, exact predicate에서 제거되는 row도 늘어난다.

## GiST는 R-Tree 자체가 아니라 index framework다 🌳

MBR 후보 필터가 이해되면 GiST가 어디에 있는지 구분할 수 있다. GiST는 PostgreSQL의 index access method다. PostgreSQL 문서는 GiST를 balanced tree-structured access method이며 B-tree, R-tree 같은 indexing scheme을 구현할 수 있는 framework로 설명한다.[^postgres-gist]

PostGIS spatial index를 "R-Tree처럼 bounding rectangle을 계층화한다"라고 설명할 수는 있다. 하지만 GiST를 R-Tree 자체라고 쓰면 부정확하다. GiST는 일반화된 index framework이고, PostGIS geometry operator class가 geometry에 맞는 key와 operator 동작을 연결한다.

```mermaid
flowchart TD
    PG["PostgreSQL<br/>index access method"] --> GIST["GiST<br/>generalized search tree"]
    GIST --> OPCLASS["PostGIS geometry operator class"]
    OPCLASS --> KEY["bbox key"]
    OPCLASS --> OPS["spatial operators<br/>&&, ST_Intersects, ST_DWithin"]
    OPCLASS --> IDX["CREATE INDEX ... USING gist (geom)"]
```

`GiST`는 tree의 공통 골격이다. `operator class`는 특정 데이터 타입에서 어떤 operator를 index 조건으로 처리할지 정한다. 따라서 "PostGIS 함수가 GiST가 제공한다"가 아니라 "PostGIS 함수와 operator가 GiST index를 사용할 수 있게 정의되어 있다"가 정확하다.

> [!NOTE]
> **Operator class**
>
> PostgreSQL index는 access method만으로 동작하지 않는다. 데이터 타입별 operator class가 있어야 어떤 operator를 index 조건으로 사용할 수 있는지 알 수 있다. GiST가 framework라면 operator class는 타입별 비교 규칙과 tree 동작을 연결하는 계약이다.

# How? plan에서 후보 비용을 확인한다

## 작은 fixture로 후보와 결과를 분리한다 🧪

`&&`와 `ST_Intersects`의 차이를 직접 확인하면 후보 필터와 exact predicate가 분리된다.

```sql
CREATE EXTENSION IF NOT EXISTS postgis;

CREATE TABLE regions (
    id BIGSERIAL PRIMARY KEY,
    name TEXT NOT NULL,
    geom geometry(Polygon, 4326) NOT NULL
);

INSERT INTO regions (name, geom)
VALUES (
    'l-shaped-region',
    ST_GeomFromEWKT(
        'SRID=4326;POLYGON((
            0 0, 8 0, 8 2, 2 2, 2 8, 0 8, 0 0
        ))'
    )
);

CREATE INDEX regions_geom_gix ON regions USING gist (geom);
```

빈 공간에 query polygon을 둔다.

```sql
WITH q AS (
    SELECT ST_GeomFromEWKT('SRID=4326;POLYGON((5 4, 7 4, 7 6, 5 6, 5 4))') AS geom
)
SELECT
    r.name,
    r.geom && q.geom AS bbox_overlaps,
    ST_Intersects(r.geom, q.geom) AS exact_intersects
FROM regions AS r, q;
```

기대 결과는 `bbox_overlaps = true`, `exact_intersects = false`다. 이 차이가 false positive다. 후보 필터는 빠르지만 업무 정답을 확정하지 않는다.

## EXPLAIN은 rows와 recheck를 함께 읽는다 📊

성능을 보려면 최종 결과 수만 보면 부족하다. PostgreSQL `EXPLAIN`의 `ANALYZE`는 실제 실행 통계를 붙이고, `BUFFERS`는 buffer 사용량을 보여준다.[^postgres-explain]

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, name
FROM regions
WHERE ST_Intersects(
    geom,
    ST_MakeEnvelope(5, 4, 7, 6, 4326)
);
```

공간 plan에서는 아래 값을 함께 본다.

| plan 항목                       | 보는 이유                                             |
| ------------------------------- | ----------------------------------------------------- |
| `Index Cond`                    | bbox 후보 필터가 index 조건으로 들어갔는지 확인       |
| `Filter` 또는 `Recheck Cond`    | exact predicate 또는 recheck가 어디서 수행되는지 확인 |
| `Rows Removed by Index Recheck` | 후보였지만 제거된 row 비용 확인                       |
| `actual rows`                   | 최종 row와 중간 row 차이 확인                         |
| `Buffers`                       | heap/index page 접근 비용 확인                        |

후보가 100개이고 결과가 80개인 plan과 후보가 50,000개이고 결과가 80개인 plan은 같은 결과를 반환해도 비용이 다르다. 후자는 GiST 탐색 뒤 heap fetch와 exact predicate 계산이 커진다. planner는 이 비용과 통계, 테이블 크기, 선택도를 바탕으로 index scan과 sequential scan을 비교한다.

## 큰 geometry는 쪼갤 수 있는지 검토한다 🧱

false positive가 큰 MBR에서 온다면 geometry를 더 작은 단위로 나눌 수 있는지 확인한다. PostGIS `ST_Subdivide`는 geometry를 rectilinear subdivision으로 나누고, 각 조각이 지정한 vertex 수를 넘지 않게 한다.[^postgis-subdivide]

```sql
CREATE TABLE region_parts AS
SELECT
    id AS region_id,
    name,
    (ST_Dump(ST_Subdivide(geom, 256))).geom AS geom
FROM regions;

CREATE INDEX region_parts_geom_gix
    ON region_parts
    USING gist (geom);
```

subdivide는 결과 의미를 바꾸지 않는 튜닝 버튼이 아니다. row 수가 늘고, join 또는 grouping 비용이 생기며, 원본 업무 객체와 part 사이의 매핑도 관리해야 한다. 큰 MBR 때문에 recheck 비용이 지배적일 때만 실험 대상으로 둔다.

# Remark

| 주제           | 핵심                                                         |
| -------------- | ------------------------------------------------------------ |
| MBR            | 실제 geometry를 완전히 포함하는 후보 판정용 사각형이다       |
| false negative | 정상 bbox 후보 필터는 정답 제거를 피하는 방향으로 동작한다   |
| false positive | MBR은 겹치지만 실제 geometry는 겹치지 않는 후보다            |
| union region   | 떨어진 geometry를 묶으면 MBR이 커져 후보가 늘 수 있다        |
| GiST           | R-Tree 자체가 아니라 PostgreSQL의 일반화된 index framework다 |
| plan 확인      | 결과 수보다 후보 수, recheck, buffers를 함께 봐야 한다       |

GiST index를 만들었다는 사실은 공간 쿼리의 시작점이다. 최종 판단은 bbox 후보 필터와 exact predicate 사이에서 몇 row가 이동했는지로 해야 한다. MBR, false positive, recheck 비용을 분리해서 읽으면 planner가 GiST를 선택하지 않는 상황도 더 구체적으로 설명할 수 있다.

[^postgis-envelope]: PostGIS Manual, ST_Envelope. <https://postgis.net/docs/ST_Envelope.html>

[^postgis-overlaps]: PostGIS Manual, `&&` operator. <https://postgis.net/docs/geometry_overlaps.html>

[^postgis-workshop-indexing]: PostGIS Workshop, Spatial Indexing. <https://postgis.net/workshops/postgis-intro/indexing.html>

[^postgres-gist]: PostgreSQL Documentation, GiST Indexes. <https://www.postgresql.org/docs/current/gist.html>

[^postgres-explain]: PostgreSQL Documentation, Using EXPLAIN. <https://www.postgresql.org/docs/current/using-explain.html>

[^postgis-subdivide]: PostGIS Manual, ST_Subdivide. <https://postgis.net/docs/ST_Subdivide.html>
