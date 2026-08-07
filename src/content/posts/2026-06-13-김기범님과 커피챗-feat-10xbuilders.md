---
description: google tensorflow, terminal x 를 거쳐 새로운 스타트업 런칭 준비 중이신 분과 채용제안 관련된 커피챗하며 나눈 이야기를 정리한다
tags: [journal]
lang: ko
draft: true
---

# Why? 왜 배움?

---

아내와 러시아를 여행하던 도중 (06.02~06.10) 이메일로 내 벨로그 블로그글을 보고 감명깊게 읽었다고 커피챗 요청 이메일이 날라왔다

요청하신 분은 김기범 CTO 님으로 이전 Google - Terminal X 를 다니시고 나오셔서

본인만의 스타트업을 시작하시려고 하시는 것 같다

이에 11일 오후 9시 30분에 커피챗 일정을 잡고 다음과 같은 인터뷰를 진행했다.

# What? 뭘 배움?

---

## 안녕 그리고 나는 누구야

서로 반갑게 인사를 나눈 뒤 어떻게 벨로그 글을 읽었고 어떤 점을 흥미롭게 생각하셨는지 말씀을 나눴다

어떤 개발자가 되고 싶냐, 왜 서버 엔지니어이냐, 최종 꿈은 무엇이냐 등등을 이야기하고

지훈님은 바닥까지 훑고 모든 게 이해되어야 비로소 만족하는 스타일인 것 같고

그냥 트렌드가 아니라 본인 기조에 만족하지 않는 게 있다면 무조건 고치거나 기조대로 하시는 스타일인 것 같다고 말씀주셨다

~~Nix 를 애용하는 것을 미루어보아 이는 지명한 사실인 것 같다,,,~~

그리고 회사 소개와 함께 무엇을 이루고자 하는지 소개를 하셨다

## About 10x builders

다음 링크를 공유주시며 본인이 구상하고 계시는 프로덕트 비전을 공유해주셨다

https://10x.builders/ko/

https://10x.builders/idea_maze/

## SSD based DBMS

개요는 `SSD based DBMS 를 만들고 싶다` 였다

이유와 논리적인 접근순서는 다음과 같다

1. SSD 성능이 좋아졌고 싸졌다, 그로 인해 굳이 DRAM 혹은 HDD 계열의 DBMS 쓸 필요없다
2. 다만 SSD 의 write amplification 과 random write 로 인해서 사용이 어려렵다
3. 이에 대한 해결책 - Kangaroo, FairyWREN, Nemo, `io_uring` 등등을 참고할 수 있다
4. 그래서 CacheKit 라는 제품을 만들고 있다, 프로토타입으로 했을 때는 redis 보다 성능적인 부분이 좋게 나왔다, 100% 설계 구상이 전부 다 나오진 않았다

로 귀결된다

이에 관련하여 참고하신 논문은 다음과 같다고 하셨다
(비전 공유해주신 사이트에도 올라와있으나 아래는 개인적으로 받은 인사이트 문서들까지 종합하였다)

- Linux io_uring update
- 2019 KVell
- 2019 Flashield
- 2021 Kangaroo
- 2024 FairyWREN
- [Nemo: A Low-Write-Amplification Cache for Tiny Objects on Log-Structured Flash Devices](https://arxiv.org/abs/2603.09605)
- [Efficient Python Binding](https://drive.google.com/file/d/1VTE1N2lgDVRirI1l7BhWUpKyiC2VbVGx/view)

고민하고 있는 부분에 대해서 다음과 같다고 하셨다

- SSD 에 대해서 I/O 핸들링하는 부분
- atomic handling 하지 않고 그냥 core 마다 handling 하는 게 더 빠른데 네트워크 핸들링하는 게 문제임
- 네트워크 핸들링을 하는 부분
- 클러스터 프로토콜에 대해서는 카산드라 accord 라는 프로토콜을 채택해보고 싶음
- key-value 밸런싱에 대한 부분
    - The power of two random choices 라는 paper 를 보면 로드밸런싱 알고리즘 중에 랜덤 두 개를 골라섯 부하가 적은 걸 선택하는 건데 이 구조가 성능이 좋다라는 paper
    - Nemo 도 이런 알고리즘을 기반으로 하고 있음
    - 다만 key-value 들을 hash table 에 저장 시 밸런싱을 해야하는데 Nemo 에서는 밸런싱이 안 됨
- Nemo 를 바탕으로 할 것 같은데 Nemo 는 btree 가 아니라 일반적인 lookup 이라 range call 이 안 되서 이건 해결해야하는 숙제

## About Architecture of CacheKit

이후 내가 궁금한 것들을 마구마구 여쭤봤다

내가 물어본 것들은 다음과 같다

- 다른 SSD 기반의 DBMS 도 존재하는 걸로 아는데 시장성 입증은 어떻게 하실 계획인가 ??
- Cluster 구조는 ??
- Client-Server 구조 ??
- 이미 CacheKit 는 구현을 진행 중인지 ??
- 언어는 ??
- 일하는 방식은 ?? 1) 직접 full human written 2) specific scoped ai generated 로 3) full ai generated 로 갈건지

이에 대해 답변은 다음과 같았다

Dragonfly 라는 예시가 있기 때문에 시장성을 입증했으며 우리의 경쟁 제품이 될 것 같다고 하셨고, 이를 위해 더 매력적인 성능 즉 최대의 성능을 뽑되

dragonfly, eloqdata 등등 경쟁사도 있어서 경쟁성이 치열할 수 있다고 하셨다.

따라서 가격이 비교적 저렵해야한다고 하셨고, 홍보를 위해 reddit , hacker news 를 활용하거나 완제품을 먼저 만들고 회사들에 납품할 수 있으며

만약 후자인 경우에는 프로덕션 레디 준비까지 완료되어야 한다는 것까지 고려 중이라고 하셨다

언어에 대해서는 Non gc language 보다는 rust 를 쓸 것 같다고 하셨다

또한 팀 구성에 대해서는 1~2명으로 팀을 구성할 것이라고 하셨다

Cluster, Client-Server 구조는 아직 설계가 되어있지 않으며 이건 팀원이 뽑히고 나서 대대적으로 팀원과 토론해가며 맞춰나갈 계획이라고 하셨다

특히 위에서 풀어야하는 고민과 숙제에 대해서 진지하게 고민 중이라고 하셨다.

일하는 방식에 대해서는 ai 를 사용한 방법론보다는 sw 가 robust, 즉 성능 최적하며 수정 및 운영이 용이하면 된다고 하셨다

따라서 이것만 충족한다면 ai 를 fully 로 사용하던 partially 사용하던 그건 맘대로 헤도 된다고 하셨다

다만 본인 경험 상으로는 idea 토론 및 탐색은 ai 와 할 수 있으나 code 에 관해서는 어느 정도 human intergrate 가 있어야되는 것 같다고, 아직 완벽하게는 못 하는 것 같다고 느끼신다고 하셨다

## About Joining

그래서 어느 정도 커피챗이 무르익어 마무리 할 때가 되어서 '오 그럼 어떻게 Join 하면 되는걸까요, 절차가 있을까요' 여줘봤다

기다렸다는듯이 바로 다음과 같이 답변 주셨다

- rust 손코딩 1시간 하는 걸 봄
- 테크니컬 면접 있을 수 있음
- full time 전환에 대한 intern offer(3months)
- full time 6000
- 점심,주거 지원 생각(주거지원은 결혼해서 애매함,,,)
- 엄청 일 많이 할 수 있음 하루에 10시간은 일
- 주말에는 쉬어야하고 ㅇㅅㅇ,,

이후 이메일이나 링크드인으로 연락주시겠다하고 커피챗을 종료하였다

# Remark

뜻 깊은 커피챗이였다
Nix 에 대해서는 별 다른 말씀을 나누지 못 했으나

여러 논문을 살펴보시며 아이디어를 구상하신 점,

그리고 마지막으로 본인도 Google 첫 입사하기 전까지는 진짜 삽질의 삽질을 했고

몇 천번 떨어져서 얼마나 구직이 힘든지 알고 있다고 그냥 계속해보는 수밖에 없다고 말씀주셨다

요즘은 두 명 뽑으려해도 페이퍼가 몇 천장씩 와서 다 못 보기도 해서 더욱 힘든 것 같다고 하셨다
