---
description: "Authentication 및 플랫폼 엔지니어링 시나리오에 따른 실습"
tags: ["infra", "homelab"]
lang: ko
draft: true
---

# T021. 신규 파트너사 API 연동

## Scenario

우리 회사는 외부 파트너사에게 배송 API를 제공하고 있다.

기존에는 사내 서비스만 호출했지만 이번에 외부 업체 3곳이 연동을 시작한다.

업체마다 개발 수준이 다르며 OAuth를 지원하는 곳도 있고 API Key만 가능한 곳도 있다.

향후 수십 개의 파트너사가 추가될 예정이다.

## Problem

현재는

- Backend가 직접 API Key를 검증한다.
- API마다 인증 로직이 다르다.
- Rate Limit이 없다.
- Audit Log가 없다.

운영팀이 API Gateway 기반으로 표준화하라고 요청했다.

## Functional Requirements

- Gateway에서 API Key 인증
- OAuth Client 지원
- Partner별 Rate Limit
- Partner별 접근 가능한 API 관리
- Partner API 발급/폐기

## Non Functional

- Gateway 추가 시 설정 동기화
- API Key 평문 저장 금지
- Audit Log 보존
- 장애 시 기존 Partner 영향 최소화

## Deliverables

- Gateway 구성
- Partner Registry
- API Key 관리
- ADR

# T044. 권한 모델 개편

## Scenario

서비스가 성장하면서

```
Admin
Manager
User
```

3개의 Role만으로는 운영이 불가능해졌다.

회사마다

- 다른 메뉴
- 다른 기능
- 다른 데이터

접근 정책이 필요하다.

## Problem

현재는

```java
if(role == ADMIN)
```

같은 코드가 프로젝트 전체에 흩어져 있다.

권한을 하나 추가할 때마다 수십 개 API를 수정해야 한다.

## Functional Requirements

- RBAC 설계
- Scope 설계
- Resource Ownership
- ABAC 지원
- Policy 기반 권한 확인

## Non Functional

- Permission Cache
- 5ms 이하 권한 확인
- 권한 변경 즉시 반영
- JWT 재발급 최소화

## Deliverables

- Permission Model
- Policy Engine
- ADR
- Sequence Diagram

# T063. OIDC Provider 장애

## Scenario

평일 오전 10시.

Keycloak Cluster 장애로 로그인 서버가 응답하지 않는다.

이미 로그인한 사용자는 30만 명.

새로운 로그인 요청은 계속 들어오고 있다.

CS에는 장애 문의가 폭주한다.

## Problem

현재 구조에서는

```
Client

↓

Gateway

↓

OIDC

↓

Backend
```

OIDC가 죽으면

모든 API가 401을 반환한다.

## Functional Requirements

- 로그인 장애 영향 분석
- 기존 Access Token 처리
- JWK Cache 전략
- Grace Period
- 장애 복구 절차

## Non Functional

- 기존 사용자 서비스 지속
- 신규 로그인 정책 정의
- 장애 탐지
- 운영 Dashboard 구축

## Deliverables

- Runbook
- Chaos Test
- Dashboard
- ADR
