---
description: "성능 모델 관점에서 Big-O 시간·공간 복잡도가 CPU 실행, 메모리 계층, 컴파일러·런타임, 온라인 저지 제한과 어떻게 연결되는지 정리한다."
tags: [algorithm]
lang: ko
draft: false
---

> [!IMPORTANT]
> 내용도 좋고 설명하는 것도 좋고
> 좀 다듬으면 으리으리한 글이 되겠으나
> 결국 내 머릿 속에 남은 것은 아무것도 없다
> 프로세서와 스레드 레벨, CPU / MEM 구조와
> 각 언어에서의 변수 선언에 따른 메모리 할당과
> 빅오에 따라 실제로 얼마나 CPU, 프로세서와 스레드가 쓰였는지 실습하는
> 과정도 없다
> 개념들을 익히고 Rust 실습까지 **_"직접"_** 한다면
> 이 글은 내 것이 될 것이고
> 블로그 링크를 펼치지 않고도 설명할 수 있을 것이다 !!!!

# Big-O에서 하드웨어까지

## 왜 `10^10` 작업은 대개 실패하는가

### 요약

`10^10` 규모의 작업은 프로그래밍 대회나 LeetCode 계열 환경에서 대개 위험 신호다. 그러나 이 숫자는 고정된 경계값이 아니다. 시간 제한, 명령 처리량, 상수 계수, 캐시 미스, 분기, 할당, 런타임 비용, 입력 파싱을 함께 놓고 보는 규모 추정치다.

복잡도 분석과 실제 실행은 하나의 **성능 모델 (Performance Model)** 로 연결할 수 있다. 이 모델의 출발점은 단순하다. 추상 연산, 소스 문장, 컴파일러 중간 표현 (Compiler IR), 기계어 명령, μOps, CPU 사이클, 메모리 대기, 경과 시간은 서로 같은 단위가 아니다.

Big-O는 작업 수가 어떻게 증가하는지를 설명한다. **비용 모델 (Cost Model)** 은 작업 하나가 얼마나 비싼지를 가정한다. 컴파일러, 런타임, CPU, 메모리, 운영체제, 저지 제한은 그 가정이 실제 실행에서 얼마나 유지되는지를 결정한다.

> [!IMPORTANT]
> 안정적인 원칙은 증가율, 데이터 배치, 지역성, 생성 코드, 런타임 오버헤드가 함께 성능을 결정한다는 점이다. `10^8/s`, 캐시 지연 시간, DRAM 지연 시간, 해시 테이블 처리량 같은 숫자는 모두 설명용 근사치이며 하드웨어에 따라 달라진다.

### 1. 문제는 무엇인가

"1초에 `10^8` 연산"은 대회에서 유용한 1차 점검 기준이다. 그러나 물리 법칙은 아니다. 여기서 말하는 연산은 알고리즘 단계, 소스 수준 문장, 반복문 한 바퀴, 산술 연산을 느슨하게 섞어 부르는 말이다.

실제 실행은 소스 코드가 아니라 기계어 명령과 μOps가 CPU에서 처리되는 과정이다. 그 과정은 캐시, 분기 예측, 런타임, 운영체제 스케줄링의 영향을 받는다.[^intel-opt]

성능 모델은 다음 근사식으로 시작한다. 이후 각 절은 이 식의 한 항목만 설명한다.

```text
elapsed time
≈ work
  × cost per unit of work
  ÷ effective parallel throughput
  + memory stalls
  + runtime overhead
  + OS scheduling overhead
```

이 식은 정확한 예측기가 아니다. `work`는 추상 알고리즘의 단계 수다. `cost per unit`은 단위 작업의 종류에 따라 달라진다.

`effective parallel throughput`은 단일 코어 슈퍼스칼라 실행, SIMD, 명령 수준 병렬성을 포함한다. 다만 대회 풀이가 자동으로 모든 코어를 쓰는 것은 아니다.

`memory stalls`는 캐시, TLB, 페이지 폴트에 따라 달라진다.

`runtime overhead`는 JIT 준비 시간, GC, 할당, 경계 검사 비용을 포함한다. `OS scheduling overhead`는 스케줄러 지연, 문맥 교환, I/O 대기를 포함한다.

| 절          | 성능 모델 항목                     |
| ----------- | ---------------------------------- |
| 비용 모델   | `cost per unit of work`            |
| Big-O       | `work` growth                      |
| 컴파일러    | 소스가 IR로 바뀌는 방식            |
| 생성된 명령 | 명령/μOps 생성                     |
| CPU 실행    | `effective parallel throughput`    |
| 메모리 계층 | `memory stalls`                    |
| 런타임      | `runtime overhead`                 |
| 운영체제    | `OS scheduling overhead`, I/O wait |
| 온라인 저지 | 제한과 측정 노이즈                 |
| 성능 추정   | 위 항목의 보수적 결합              |

| 단위        | 의미                   | 흔한 오해                            |
| ----------- | ---------------------- | ------------------------------------ |
| 추상 연산   | 알고리즘 분석의 단계   | 기계어 명령과 같지 않다              |
| 소스 문장   | 사람이 쓴 코드 한 문장 | 컴파일러가 제거·병합·분해할 수 있다  |
| 컴파일러 IR | 최적화용 중간 표현     | 언어 문법과 기계어 사이의 계층이다   |
| 명령        | ISA 수준 명령          | 사이클과 1:1이 아니다                |
| μOps        | CPU 내부 실행 단위     | 명령이 여러 μOps로 분해될 수 있다    |
| 사이클      | 클록 틱                | 여러 명령이 겹쳐 처리될 수 있다      |
| 경과 시간   | 사용자가 보는 시간     | CPU 외에도 OS와 런타임 영향을 받는다 |

**핵심 정리:** `10^10`의 위험성을 판단하려면 먼저 작업을 무엇으로 세는지 정해야 한다. 그 정의가 다음 비용 모델의 입력이 된다.

### 2. 어떤 비용 모델을 써야 하는가

성능 모델에서 `cost per unit of work`는 단위 작업 하나의 실제 비용이다. 같은 Big-O 작업이라도 단위 작업의 종류가 다르면 실행 비용은 달라진다.

비용 모델은 추상 작업 하나가 실제로 어느 정도 비싼지 가정한다. Big-O가 `n^2`처럼 작업 수의 증가를 말한다면, 비용 모델은 그 `n^2`번의 본문이 정수 덧셈인지, 임의 메모리 읽기인지, 해시 조회인지, 할당인지 구분한다.

단위 비용은 소스 코드만 보고 확정할 수 없다. 같은 `a[i] += 1`도 경계 검사가 제거되는지, 데이터가 L1 캐시에 있는지, 컴파일러가 벡터화하는지에 따라 달라진다.

따라서 비용 모델은 단일 숫자가 아니다. 연산 종류, 데이터 배치, 지역성, 분기 예측 가능성, 할당 패턴을 함께 기록해야 한다.

| 작업 종류          | 보수적 비용 감각 | 주된 원인                                        |
| ------------------ | ---------------- | ------------------------------------------------ |
| 단순 산술 반복문   | 낮음             | 레지스터와 캐시에 우호적이면 처리량이 높다       |
| 순차 배열 스캔     | 낮음-중간        | 캐시 라인, 프리페치, 대역폭이 중요하다           |
| 분기가 많은 반복문 | 중간             | 분기 예측 실패가 파이프라인을 비운다             |
| 임의 메모리 접근   | 높음             | DRAM 지연 시간과 TLB 미스가 누적된다             |
| 해시 테이블 연산   | 중간-높음        | 해싱, 버킷 조회, 충돌, 임의 읽기가 섞인다        |
| 객체 할당          | 높음             | 할당자 메타데이터, 초기화, GC/free 경로가 붙는다 |
| 가상 dispatch/재귀 | 중간-높음        | 간접 분기, 스택 프레임, 인라이닝 제한이 생긴다   |

이 표의 요지는 병목이 작업의 모양에 따라 달라진다는 점이다. 연산량 대비 메모리 이동량이 크면 메모리 병목이 되고, 충분한 산술 작업이 있으면 계산 병목이 된다. 같은 `O(n)`이라도 배열 기반 수치 반복문은 CPU 산술 유닛을 쓰는 쪽에 가깝고, 연결 리스트 순회는 DRAM 지연 시간을 기다리는 쪽에 가깝다.

**핵심 정리:** 비용 모델은 작업 수와 작업 하나의 가격을 분리한다. 이 분리가 없으면 Big-O의 증가율과 실제 단위 비용을 혼동하게 된다.

### 3. Big-O는 실제로 무엇을 설명하는가

성능 모델에서 `work`는 입력 크기에 따라 늘어나는 추상 작업 수다. Big-O는 이 작업 수의 증가율을 다루지만, 작업 하나의 비용은 다루지 않는다.

Big-O는 입력 크기가 커질 때 작업 수의 점근적 상한을 표현한다. `O(n^2)`는 대략 `c × n^2 + lower_terms` 꼴에서 지배항이 `n^2`임을 말한다. `c`와 낮은 차수 항은 표기에서 사라진다. 그러나 저지에서는 그 값이 통과 여부를 바꾼다.

복잡도 분석은 측정된 실행 시간과 분리해야 한다.

| 구분      | 의미                         | 성능 추정과의 연결                        |
| --------- | ---------------------------- | ----------------------------------------- |
| 최악 시간 | 가능한 입력 중 가장 큰 비용  | 숨은 테스트가 악의적이면 이 값이 중요하다 |
| 평균 시간 | 입력 분포를 가정한 평균 비용 | 분포 가정이 틀리면 예측도 틀린다          |
| 상각 비용 | 여러 연산을 묶은 평균 비용   | 동적 배열, DSU, 힙 분석에 쓰인다          |
| 상수 계수 | Big-O에서 사라지는 계수      | 같은 복잡도 안에서 실행 시간을 결정한다   |

`O(n)`은 빠르다는 뜻이 아니다. `n = 10^8`인 연결 리스트 순회는 캐시 미스가 많아 느릴 수 있다. 반대로 `n = 10^6`인 배열 스캔은 빠를 수 있다.

잘 구현된 `O(n log n)` 정렬이 할당이 많은 `O(n)` 순회보다 빠른 경우도 있다. 같은 `O(n^2)`라도 내부 본문이 정수 덧셈인지, 해시 조회인지, 할당인지에 따라 실행 시간은 크게 달라진다.

입력 제한 휴리스틱은 다음과 같다. 모든 행은 보장값이 아니라 대략적인 설계 필터다.

|        입력 제한 | 보통 고려할 복잡도                     | 주의점                               |
| ---------------: | -------------------------------------- | ------------------------------------ |
|        `n <= 20` | `O(2^n)`, `O(n 2^n)`, 백트래킹         | 가지치기와 상수 계수가 중요하다      |
|       `n <= 100` | `O(n^3)`, 일부 `O(n^4)`                | DP 테이블과 Floyd-Warshall 범위      |
|     `n <= 1,000` | `O(n^2)`, 가벼운 `O(n^2 log n)`        | 1e6 단위라 연산 종류가 중요하다      |
|   `n <= 100,000` | `O(n log n)`, `O(n)`, `O((n+q) log n)` | `O(n^2)`는 대개 탈락이다             |
| `n <= 1,000,000` | `O(n)`, 가벼운 `O(n log n)`            | 메모리 사용량과 입력 파싱이 중요하다 |

**핵심 정리:** Big-O는 작업 수의 증가율을 정한다. 그 작업이 어떤 코드로 생성되는지는 컴파일러 단계에서 결정된다.

### 4. 컴파일러는 소스를 어떻게 바꾸는가

`work × cost per unit`은 소스 코드 그대로 결정되지 않는다. 컴파일러는 소스 문장을 IR로 바꾸고, IR 위에서 제거·병합·분해·재배치 가능한 작업을 다시 만든다.

CPU는 소스 코드를 직접 실행하지 않는다. 일반적인 변환 경로는 다음이다.

```text
Source statement
→ frontend
→ IR
→ optimization
→ instruction
→ μOps
→ execution
```

Java 계열의 대표 경로는 `source → javac → bytecode → JVM interpreter/JIT → machine code`다. 소스는 바이트코드로 내려가고, JVM 구현체는 이를 인터프리터나 JIT 컴파일러로 실행한다. JVM은 바이트코드와 런타임 데이터 영역의 의미를 정의한다.[^jvms][^hotspot]

Rust 계열의 대표 경로는 `source → rustc → HIR/MIR → LLVM IR → optimization → native machine code`다. rustc는 MIR를 borrow checking, 최적화, 코드 생성의 중간 표현으로 사용한다. LLVM IR은 SSA 기반 IR이다.[^rustc-mir][^llvm-langref]

최적화는 소스 문장과 명령의 대응을 깨뜨린다.

| 최적화           | 효과                                 | 비용 모델 영향                           |
| ---------------- | ------------------------------------ | ---------------------------------------- |
| 인라이닝         | 호출 오버헤드 제거, 추가 최적화 노출 | 작은 helper 비용이 사라질 수 있다        |
| 경계 검사 제거   | 반복 경계 검사 제거                  | 배열 반복문의 단위 비용이 낮아진다       |
| 죽은 코드 제거   | 사용되지 않는 계산 제거              | 벤치마크가 잘못되면 작업 자체가 사라진다 |
| 반복문 최적화    | unrolling, invariant hoisting        | 반복문 본문 비용이 바뀐다                |
| 벡터화           | SIMD 명령 사용                       | 여러 원소를 한 명령 스트림으로 처리한다  |
| escape analysis  | 힙 할당을 스택/레지스터로 대체       | 객체가 많은 코드의 비용이 줄 수 있다     |
| devirtualization | 가상 호출을 직접 호출로 변경         | 간접 분기와 인라이닝 제한이 줄어든다     |

Compiler Explorer는 작은 예제를 소스, IR, assembly 수준에서 비교할 때 유용하다.[^compiler-explorer] 경계 검사가 남은 반복문과 제거된 반복문, 가상 호출이 직접 호출로 바뀐 경우, 자동 벡터화가 적용된 경우를 직접 확인할 수 있다.

다만 작은 예제의 assembly가 저지 작업 전체를 대표하지는 않는다. 컴파일러 단계에서 확인할 수 있는 것은 "소스 문장이 그대로 실행되지 않는다"는 사실과 그 변환의 방향이다.

**핵심 정리:** 컴파일러는 소스 수준 작업을 IR에서 다시 구성한다. 다음 질문은 그 결과가 어떤 명령과 μOps로 실행되는가이다.

### 5. 실제로 생성되는 작업은 무엇인가

`cost per unit`을 추정하려면 실행 단위를 구분해야 한다. 소스 문장, IR 연산, assembly 명령, μOps, 실행 사이클은 서로 1:1로 대응하지 않는다.

```text
Source statement
→ IR operation
→ Assembly instruction
→ μOps
→ Execution on CPU resources
```

하나의 소스 문장은 여러 IR 연산이 될 수 있고, 컴파일러 최적화로 사라질 수도 있다. 하나의 assembly 명령은 CPU 내부에서 하나 또는 여러 μOps로 분해될 수 있다.

단순한 정수 `ADD`는 대개 적은 μOps로 실행된다. 반대로 복잡한 메모리 주소 지정이나 복합 명령은 여러 μOps와 load/store 경로를 사용할 수 있다. 여기서 중요한 점은 특정 마이크로아키텍처의 숫자가 아니라 계층 구분이다.

ABI와 호출 규약도 비용에 영향을 준다. 함수 인자를 레지스터로 전달할지 스택으로 전달할지, caller/callee 중 누가 레지스터를 보존할지, 반환값을 어디에 둘지 같은 규칙은 호출 오버헤드와 인라이닝 실패 비용의 하한을 만든다.

재귀 호출이나 함수 dispatch가 많은 알고리즘에서는 이 비용이 상수 계수로 드러난다.

**핵심 정리:** 생성된 명령 스트림은 CPU가 처리할 실제 작업이다. 이 스트림이 다음 절의 처리량과 대기 시간 계산의 입력이 된다.

### 6. CPU는 무엇을 실행하는가

성능 모델의 `effective parallel throughput`은 CPU가 실제로 얼마나 많은 명령 스트림을 처리할 수 있는지를 뜻한다. 이 값은 클록 주파수 하나로 결정되지 않는다. 명령 의존성, μOps, 분기, 파이프라인 상태에 따라 바뀐다.

CPU 클록 주파수는 초당 사이클 수다. 3 GHz는 초당 약 30억 사이클을 뜻하지만, 초당 30억 알고리즘 연산을 뜻하지 않는다.

명령은 사이클 안에서 실행된다. 현대 CPU는 파이프라이닝, 슈퍼스칼라 실행, 비순차 실행으로 여러 명령을 겹쳐 처리한다.[^hennessy-patterson]

| 개념        | 의미                           | 성능 추정 의미                          |
| ----------- | ------------------------------ | --------------------------------------- |
| 사이클      | CPU 클록 틱                    | 명령 하나와 1:1이 아니다                |
| 명령        | ISA 수준 명령                  | 소스 연산과 다르다                      |
| μOps        | CPU 내부 실행 단위             | 한 명령이 여러 μOps로 나뉠 수 있다      |
| IPC         | 사이클당 명령 수               | 의존성과 대기가 낮을수록 올라간다       |
| 파이프라인  | 명령 단계를 겹침               | 지연 시간과 처리량을 분리한다           |
| 슈퍼스칼라  | 사이클당 여러 명령 발행        | 독립적인 작업이 많을수록 유리하다       |
| 비순차 실행 | 의존성 없는 명령을 앞당김      | 메모리 대기 일부를 숨긴다               |
| 분기 예측   | 분기 방향 예측                 | 실패하면 파이프라인 flush 비용이 생긴다 |
| SIMD        | 한 명령으로 여러 데이터를 처리 | 연속된 수치 배열에 유리하다             |

간단한 숫자 예시는 다음과 같다. 모두 설명을 위한 예시이며, 실제 값은 하드웨어에 따라 달라진다.

```text
3 GHz CPU, single thread
case A: effective 1 instruction/cycle  → 3e9 instructions/s
case B: effective 3 instructions/cycle → 9e9 instructions/s
case C: cache miss와 branch miss로 effective 0.2 IPC → 6e8 instructions/s
```

이 값은 알고리즘 연산 처리량이 아니다. 반복문 한 바퀴가 명령 3개라면 case A에서 최대 `1e9` iterations/s처럼 보일 수 있다. 그러나 경계 검사, 분기, 임의 메모리 접근, 함수 dispatch, 할당이 들어가면 처리량은 훨씬 낮아진다.

대부분의 대회 풀이는 단일 스레드로 평가된다. 멀티코어 CPU가 있어도 반복문이 자동으로 여러 코어에 나뉘어 실행되지는 않는다.

**핵심 정리:** CPU는 많은 명령을 빠르게 처리할 수 있다. 그러나 명령 스트림이 메모리를 기다리기 시작하면 메모리 계층이 지배적인 비용이 된다.

### 7. 왜 메모리가 성능을 지배하는가

성능 모델의 `memory stalls`는 CPU가 데이터를 기다리는 시간이다. CPU가 처리할 명령을 가지고 있어도 데이터가 캐시에 없으면 실행 시간은 메모리 계층이 결정한다.

CPU는 모든 데이터를 같은 속도로 읽지 않는다. 레지스터와 캐시는 빠르지만 작고, DRAM은 크지만 느리다. 가상 메모리는 프로세스마다 독립적인 주소 공간을 제공한다. 페이지와 TLB는 가상 주소를 물리 주소로 변환하는 비용을 만든다.[^ostep]

아래 수치는 설명을 위한 예시이며, 실제 값은 하드웨어에 따라 달라진다.

| 계층     | 대략적 지연 시간 감각 | 특징                             |
| -------- | --------------------: | -------------------------------- |
| register |              ~1 cycle | 명령 피연산자에 가깝다           |
| L1 cache |      ~1 ns, 몇 cycles | 작고 매우 빠르다                 |
| L2 cache |                 수 ns | 코어 지역적인 경우가 많다        |
| L3 cache |               수십 ns | 여러 코어가 공유할 수 있다       |
| DRAM     |            ~50-150 ns | 캐시 미스가 누적되면 치명적이다  |
| SSD      |          수십 us 이상 | 일반 내부 반복문의 대상이 아니다 |

Cache Line은 캐시가 메모리에서 가져오는 최소 단위에 가까운 블록이다. 64-byte cache line을 가정하면 4-byte 정수 16개가 한 번에 들어온다.

배열 스캔에서는 캐시 미스 한 번이 유용한 값 여러 개를 가져온다. 연결 리스트 순회에서는 포인터 추적 때문에 캐시 미스 한 번이 노드 하나만 가져오는 경우가 많다.

```text
64-byte cache line
→ 16 consecutive 4-byte integers
→ one cache miss
→ many useful values

linked list
→ pointer chasing
→ one cache miss
→ often one useful node
```

공간 지역성은 가까운 주소를 곧 다시 쓰는 성질이다. 시간 지역성은 같은 데이터를 시간적으로 다시 쓰는 성질이다.

순차 배열 스캔은 캐시 라인과 프리페치를 잘 사용한다. 임의 포인터 추적은 다음 주소를 이전 load 결과로 알아내므로 CPU가 미리 가져오기 어렵다.

데이터 배치는 같은 Big-O의 성능을 바꾼다.

| 구조               | 지역성              | 성능상 특징                           |
| ------------------ | ------------------- | ------------------------------------- |
| 배열               | 공간 지역성 높음    | 스캔, 정렬, DP에 유리하다             |
| 연결 리스트        | 지역성 낮음         | `O(n)`이어도 캐시 미스가 많다         |
| 해시 테이블        | 버킷 접근이 임의적  | 평균 `O(1)`이어도 메모리 병목이 쉽다  |
| 트리               | 포인터 추적         | 분기와 캐시 미스가 누적된다           |
| 그래프 인접 리스트 | 간선 수에 비례      | 간선 저장 방식에 따라 지역성이 갈린다 |
| 그래프 인접 행렬   | 연속 배치 가능      | 메모리는 `O(V^2)`라 빠르게 커진다     |
| DP 테이블          | 연속 배치 설계 가능 | row-major 순회가 캐시에 유리하다      |

배열이 연결 리스트보다 빠른 이유는 `O(n)` 표기만으로 설명되지 않는다. 배열 순회는 캐시 미스 한 번으로 인접 원소 여러 개를 사용한다. 연결 리스트는 노드마다 다음 주소를 따라가야 하므로 미스 하나가 노드 하나로 끝나는 경우가 많다.

이 차이는 점근 복잡도가 아니라 비용 모델의 지역성 항목이다.

**핵심 정리:** 메모리 계층은 단위 작업의 실제 비용을 크게 바꾼다. 이 비용은 런타임 시스템과 할당 방식에서 다시 증폭될 수 있다.

### 8. 런타임과 언어 모델은 비용을 어떻게 바꾸는가

성능 모델의 `runtime overhead`는 생성된 명령 스트림 바깥에서 붙는 실행 비용이다. 같은 알고리즘도 런타임 모델에 따라 시작 비용, 준비 시간, 할당, 안전성 검사, 메모리 회수 비용이 달라진다.

언어 이름보다 실행 모델이 중요하다. 같은 알고리즘도 언제 기계어가 만들어지는지, 메모리를 누가 회수하는지, 객체가 어떤 형태로 표현되는지에 따라 비용이 달라진다.

그 차이는 다음 표처럼 시작 비용, 준비 시간, 할당 비용, 중단 시간으로 나타난다.

| 모델                                      | 대표 특성                               | 성능 영향                                        |
| ----------------------------------------- | --------------------------------------- | ------------------------------------------------ |
| AOT 컴파일                                | 실행 전 native code 생성                | 준비 시간 없음, compile-time 정보에 의존         |
| JIT 컴파일                                | 실행 중 hot path native code 생성       | 준비 시간 비용, profile-guided optimization 가능 |
| 인터프리터 실행                           | bytecode/source를 interpreter가 실행    | 시작은 단순하지만 연산당 오버헤드가 크다         |
| 가비지 컬렉션                             | reachability 기반 memory reclamation    | 할당 패턴에 따라 pause/throughput 영향           |
| ownership/manual/deterministic management | 명시적 lifetime 또는 deterministic drop | GC pause는 없지만 할당 자체는 비용이다           |

경계 검사는 안전성을 제공하지만 컴파일러가 제거하지 못하면 반복문 비용이 된다. 예외와 panic 경로는 정상 경로에서는 거의 비용이 없도록 설계될 수 있다. 그러나 실제 throw/unwind는 비싸다.

가상 dispatch는 간접 분기를 만들고 인라이닝을 막을 수 있다. 객체가 많은 표현 방식은 object header, pointer, alignment, allocator metadata, fragmentation을 추가한다.

메모리 추정은 다음 근사식으로 계산한다.

```text
memory ≈ element_count × element_size
       + metadata
       + alignment
       + padding
       + allocator overhead
```

| 표현 방식                         |               대략적 메모리 | 주의점                              |
| --------------------------------- | --------------------------: | ----------------------------------- |
| `int[1_000_000]`                  |                       ~4 MB | 32-bit integer 기준                 |
| `i64[1_000_000]`                  |                       ~8 MB | 64-bit integer 기준                 |
| `boolean[1_000_000]`              |       ~1 MB 또는 bit-packed | 언어/라이브러리 표현에 따라 다름    |
| object node 1개                   | header + fields + alignment | pointer 2개만 있어도 수십 byte 가능 |
| adjacency matrix `V=10_000`, byte |                     ~100 MB | boolean 표현이면 더 커질 수 있음    |
| DP `10_000 × 10_000` int          |                     ~400 MB | metadata와 alignment 제외           |

알고리즘 복잡도는 규모가 커질수록 대개 지배적이다. 그러나 같은 복잡도 안에서는 컴파일러, 런타임, 데이터 배치가 상수 계수를 결정한다. 따라서 "Rust는 항상 Java보다 빠르다" 또는 "Java는 항상 느리다" 같은 문장은 성립하지 않는다.

**핵심 정리:** 런타임 모델은 생성된 작업과 메모리 사용량의 상수 계수를 정한다. 사용자가 보는 경과 시간에는 여기에 운영체제 스케줄링 비용이 더해진다.

### 9. 경과 시간은 왜 CPU 작업과 다른가

성능 모델의 `OS scheduling overhead`와 I/O wait은 CPU 실행 밖의 경과 시간을 설명한다. 사용자가 보는 경과 시간은 CPU가 실제로 명령을 실행한 시간보다 넓은 값이다.

```text
elapsed time
≈ CPU work
  + memory stall
  + runtime overhead
  + scheduler delay
  + context switch
  + I/O wait
```

프로세스는 운영체제가 자원과 주소 공간을 관리하는 실행 단위다. 스레드는 CPU에 스케줄되는 실행 흐름이다. 스케줄러는 실행 가능한 스레드에 CPU time slice를 배정한다. 문맥 교환은 CPU가 실행 중인 스레드 상태를 저장하고 다른 스레드 상태를 복원하는 작업이다.

이 비용은 보통 내부 반복문의 주된 병목은 아니다. 그러나 경과 시간 측정에는 시스템 부하, 샌드박스, I/O 대기와 함께 들어간다.

프로그래밍 대회 풀이는 거의 항상 단일 스레드 프로그램으로 평가된다. 따라서 멀티코어 CPU가 있어도 알고리즘의 반복문이 자동으로 여러 코어에 분산되지 않는다.

여러 프로세스가 같은 저지 머신을 공유하면 스케줄러 지연과 노이즈가 생길 수 있다. 그래도 참가자가 통제할 수 있는 주된 변수는 여전히 복잡도, 지역성, 할당, I/O다.

**핵심 정리:** 경과 시간은 CPU 작업 시간보다 크다. 알고리즘 설계는 저지가 측정하는 경과 시간 안에서 모든 오버헤드를 흡수해야 한다.

### 10. 성능 모델 아래에서 알고리즘은 어떻게 설계해야 하는가

앞선 계층은 결국 알고리즘 설계 선택으로 돌아온다. 좋은 설계는 작업 수와 단위 작업 비용을 동시에 줄인다.

성능 모델 아래에서 알고리즘 설계는 복잡도 선택과 데이터 배치 선택을 함께 다룬다. `O(n)` 순차 배열 스캔, `O(n)` 연결 리스트 순회, `O(n log n)` 정렬, `O(n^2)` 중첩 반복문은 모두 다른 병목을 가진다.

| 예시                         | 복잡도         | 실제 병목                         |
| ---------------------------- | -------------- | --------------------------------- |
| 순차 배열 스캔               | `O(n)`         | 대역폭, 프리페치, 벡터화          |
| 연결 리스트 순회             | `O(n)`         | 캐시 미스, 포인터 추적            |
| 비교 정렬                    | `O(n log n)`   | 분기, 메모리 이동, 비교 함수 비용 |
| 중첩 반복문                  | `O(n^2)`       | 내부 연산 종류                    |
| 조기 종료가 있는 중첩 반복문 | worst `O(n^2)` | 입력 분포에 따라 빨라짐           |
| 해시 테이블 조회             | average `O(1)` | 해시, 임의 접근, 충돌             |
| 그래프 인접 리스트 순회      | `O(V+E)`       | 간선 배치와 할당                  |
| 그래프 인접 행렬 순회        | `O(V^2)`       | 메모리 사용량과 순차 스캔         |

프로그램 상태는 병목에 따라 다르게 분류된다.

| 병목 종류   | 증상                       | 알고리즘 측면 처방                          |
| ----------- | -------------------------- | ------------------------------------------- |
| 계산 병목   | 산술 유닛 사용률이 높다    | 복잡도, 벡터화, 반복 수를 줄인다            |
| 메모리 병목 | 캐시 미스/DRAM 대기가 크다 | 연속 배치, 압축, 지역성 개선                |
| 분기 병목   | 예측 실패가 많다           | 분기 없는 로직, 정렬, 예측 가능한 제어 흐름 |
| 할당 병목   | 할당자/GC 시간이 크다      | 객체 재사용, 원시 타입/연속 배치 표현       |
| I/O 병목    | 파싱/출력 시간이 크다      | 빠른 입력, 묶어서 처리, 불필요한 출력 제거  |

`10^10` 작업의 위험성은 이 분류로 설명된다.

| 시나리오           |          유효 가정 | `10^10` 추정 | 해석                     |
| ------------------ | -----------------: | -----------: | ------------------------ |
| 매우 싼 반복문     |   `3 × 10^8 ops/s` |      `~33 s` | 1-5초 제한에서 위험      |
| 보수적 단순 반복문 |   `1 × 10^8 ops/s` |      `100 s` | 대회 휴리스틱의 경고선   |
| 의존적인 임의 로드 | `1 × 10^7 loads/s` |     `1000 s` | 지연 시간 장벽에 가깝다  |
| 할당이 많은 작업   |   `1 × 10^6 ops/s` |    `10000 s` | 런타임/할당자가 지배한다 |

`10^10 / (3 × 10^8) ≈ 33`초라는 계산은 모든 `10^10` 알고리즘이 정확히 33초라는 뜻이 아니다. 컴파일러 벡터화, 캐시 지역성, 분기 예측 가능성, JIT 준비 시간, GC, 입력 파싱, 샌드박스 오버헤드, 숨은 상수가 결과를 흔든다.

그래도 1초, 2초, 5초 제한에서 `10^10`은 더 낮은 복잡도를 찾아야 한다는 충분한 경고다.

**핵심 정리:** 알고리즘 설계는 작업 수를 줄이고 단위 작업을 싸게 만드는 선택이다. 그 선택은 온라인 저지 제한 안에서 검증된다.

### 11. 온라인 저지에서는 무엇을 알 수 없는가

온라인 저지는 성능 모델의 외부 조건이다. 저지는 시간 제한, 메모리 제한, 언어 런타임, 숨은 테스트를 제공하지만, 완전한 사이클 단위 실행 모델을 제공하지 않는다.

온라인 저지의 정확한 실행 모델은 대체로 완전히 공개되지 않는다. LeetCode는 언어별 컴파일러와 런타임 환경을 공개한다. 그러나 모든 문제에 대한 보편 CPU 모델, 메모리 사양, 정확한 시간 제한을 사이클 단위로 예측할 만큼의 정보는 공개하지 않는다.[^leetcode-env]

또한 LeetCode의 TLE와 Timeout은 구분된다. 공식 support 문서는 Timeout이 server queue 상태와 관련될 수 있다고 설명한다.[^leetcode-tle]

| 항목            | 상태                                     |
| --------------- | ---------------------------------------- |
| 시간 제한       | 문제와 언어에 따라 달라질 수 있다        |
| 메모리 제한     | 문제와 플랫폼 정책에 따라 달라질 수 있다 |
| 저지 하드웨어   | 완전히 공개되지 않는 경우가 많다         |
| 실행 결과       | 시스템 부하와 측정 노이즈가 있다         |
| 언어 multiplier | 플랫폼별로 존재할 수 있다                |
| 숨은 테스트     | 실제 성능을 결정한다                     |
| 로컬 벤치마크   | 저지 동작을 정확히 재현하지 못한다       |

벤치마크는 복잡도 분석을 대체하지 않는다. 잘못된 `O(n^2)` 설계를 작은 입력에서 빠르게 측정해도 큰 입력의 실패를 막지 못한다. 벤치마크는 점근 모델상 통과 가능한 후보 안에서 상수 계수와 병목을 확인하는 도구다.

| 기준                       | 이유                                         |
| -------------------------- | -------------------------------------------- |
| 릴리스/최적화 빌드         | debug build는 runtime 특성이 다르다          |
| 워밍업                     | JIT, cache, branch predictor 상태가 달라진다 |
| 반복 실행                  | 단일 실행은 noise가 크다                     |
| 중앙값/백분위              | 평균만 보면 이상값을 놓친다                  |
| 계산 제거 방지             | compiler가 계산을 제거하지 못하게 한다       |
| 실제적인 입력              | sorted/random/adversarial 차이가 크다        |
| I/O contamination 분리     | 알고리즘 비용과 파싱 비용을 구분한다         |
| profiler/hardware counters | cache miss, branch miss, cycles를 직접 본다  |

대표 도구로는 Linux `perf`, flame graphs, Java profilers와 JMH, Rust Criterion, Compiler Explorer, disassembler가 있다.[^perf][^flamegraph][^jmh][^criterion][^compiler-explorer]

**핵심 정리:** 저지 환경은 불완전하게 공개된다. 마지막 단계는 정확한 예측이 아니라 안전한 여유를 둔 성능 추정이다.

### 12. 코딩 전에 성능을 어떻게 추정해야 하는가

성능 추정은 앞선 모든 항목을 보수적으로 결합하는 단계다. 목표는 정확한 초 단위 예측이 아니다. 실패 가능성이 큰 설계를 구현 전에 제거하는 것이다.

실전 추정은 의존성 그래프를 그대로 따른다.

1. 문제 제한을 읽는다.
2. 비용 모델을 세워 연산 종류를 분류한다.
3. Big-O로 증가율을 계산한다.
4. 컴파일러가 제거·인라인·벡터화할 수 있는 부분을 확인한다.
5. CPU 처리량과 분기 동작을 보수적으로 잡는다.
6. 메모리 사용량과 지역성을 바이트와 cache line 관점에서 본다.
7. 런타임 오버헤드, 할당, 재귀, 파싱, 출력을 포함한다.
8. 온라인 저지 제한에 안전 여유를 둔다.
9. 벤치마크는 후보가 점근적으로 가능할 때만 수행한다.

예시는 다음과 같다.

| 경우                          | 추정                        | 판단                                                          |
| ----------------------------- | --------------------------- | ------------------------------------------------------------- |
| `n = 100,000`, `O(n^2)`       | `1e10` 쌍 검사              | 단순 반복문도 위험하고, 임의 접근이나 해시가 섞이면 거의 실패 |
| `n = 1,000,000`, `O(n log n)` | `~2e7` 비교 (`log2 n ≈ 20`) | 비교 함수와 메모리 배치가 괜찮으면 가능                       |
| DP `10,000 × 10,000` int      | `1e8` 칸, ~400 MB           | 시간보다 메모리 제한이 먼저 문제일 수 있다                    |
| graph `V, E` adjacency list   | `O(V+E)`                    | 간선 저장이 연속적이면 유리                                   |
| loop 안 binary search         | `O(n log n)`                | `n=1e5`면 ~1.7e6 단계라 보통 가능                             |
| DSU                           | `O((n+q) α(n))`             | 거의 선형이고, 배열 메모리가 핵심                             |
| segment tree                  | `O((n+q) log n)`            | `4n` 노드 메모리와 재귀 오버헤드 확인                         |
| grid BFS `R×C`                | `O(RC)`                     | 큐 메모리, 방문 배열 표현, 이웃 순회 비용                     |

흔한 오해는 성능 모델의 어느 계층을 혼동했는지로 정리된다.

| 오해                                      | 보정                                                             |
| ----------------------------------------- | ---------------------------------------------------------------- |
| `10^8` 연산은 항상 1초 안에 끝난다        | 연산 종류와 환경에 따라 다르다                                   |
| 3 GHz는 초당 30억 반복을 뜻한다           | GHz는 cycles/s이지 loop iterations/s가 아니다                    |
| Big-O가 정확한 실행 시간을 예측한다       | Big-O는 증가율을 설명하고 실행 시간은 상수와 하드웨어가 결정한다 |
| `O(1)`은 항상 빠르다                      | hash, allocation, lock, I/O가 들어가면 느릴 수 있다              |
| HashMap 접근은 항상 상수 시간이다         | 평균 가정이며 collision과 hashing 비용이 있다                    |
| RAM이 많으면 CPU 계산이 빨라진다          | 용량은 제한을 늘리지만 CPU 처리량을 직접 높이지 않는다           |
| 컴파일러가 모든 것을 최적화한다           | aliasing, dynamic dispatch, side effects 때문에 제한된다         |
| 재귀와 반복문은 항상 비용이 같다          | stack frame, call overhead, optimization 가능성이 다르다         |
| 모든 `O(n)` 알고리즘은 동등하다           | locality, branch, allocation이 다르다                            |
| 메모리 복잡도는 배열 원소 바이트만 뜻한다 | header, metadata, alignment, allocator overhead가 포함된다       |

간단한 판단표는 다음과 같다.

|         입력 크기 | 후보 복잡도    |  추정 작업 | 예상 병목            | 위험도    |
| ----------------: | -------------- | ---------: | -------------------- | --------- |
|              `20` | `O(2^n)`       |     `~1e6` | 재귀/분기            | 낮음-중간 |
|             `100` | `O(n^3)`       |      `1e6` | 내부 연산            | 낮음      |
|           `1,000` | `O(n^2)`       |      `1e6` | 메모리 접근 패턴     | 낮음-중간 |
|          `10,000` | `O(n^2)`       |      `1e8` | 캐시/시간            | 중간-높음 |
|         `100,000` | `O(n log n)`   |   `~1.7e6` | 정렬/비교 함수/I/O   | 낮음      |
|         `100,000` | `O(n^2)`       |     `1e10` | 시간                 | 매우 높음 |
|       `1,000,000` | `O(n log n)`   |     `~2e7` | 메모리 대역폭/I/O    | 중간      |
| `10,000 × 10,000` | DP table       |   `1e8` 칸 | 메모리               | 높음      |
|    `V=1e5, E=2e5` | graph `O(V+E)` | `3e5` 방문 | 인접 리스트 배치/I/O | 낮음-중간 |

증가율은 Big-O가, 단위 비용은 비용 모델이 잡는다. 컴파일러와 런타임은 실제 작업을 바꾼다. CPU와 메모리 계층은 처리량과 대기 시간을 결정한다. 마지막으로 저지 제한이 성공 여부를 가른다.

따라서 `10^10`은 임계값이 아니다. 현재 성능 모델이 실행 제한에 맞지 않을 가능성이 크다는 경고다.

**핵심 정리:** 성능 추정은 계층적 근사다. 실용적 가치는 구현 전에 실패할 설계를 제거하는 데 있다.

### 13. 성능 엔지니어처럼 어떻게 사고해야 하는가

마지막 단계는 성능 모델을 사고 순서로 바꾸는 것이다. 구현 전에 다음 의존성 그래프를 따라가면 Big-O와 실제 실행 시간을 같은 단위로 혼동하지 않는다.

```text
Problem
→ Constraints
→ Cost Model
→ Big-O
→ Compiler
→ Generated Instructions
→ CPU
→ Memory
→ Runtime
→ Operating System
→ Judge
→ Implementation
```

문제의 입력 제한은 가능한 작업의 상한을 정한다. 비용 모델은 그 작업이 산술 연산, 메모리 접근, 분기, 할당, I/O 중 무엇인지 분류한다. Big-O는 증가율을 정하고, 컴파일러와 생성된 명령 단계는 소스 문장이 실제 작업으로 어떻게 바뀌는지 확인한다.

CPU와 메모리 단계는 계산 병목인지 메모리 병목인지 구분한다. 런타임과 운영체제 단계는 준비 시간, GC, 할당, 스케줄러 지연, I/O 대기를 더한다. 저지 단계에서는 공개되지 않은 하드웨어와 측정 노이즈를 감안해 여유를 둔다.

**핵심 정리:** 성능 엔지니어의 사고 순서는 "얼마나 많은가"에서 시작해 "한 번이 얼마나 비싼가"를 거쳐 "제한 안에 여유가 있는가"로 끝난다.

### 부록 A. 빠른 참조

| 값      |                         근사 |
| ------- | ---------------------------: |
| `10^3`  |                           천 |
| `10^6`  |                         백만 |
| `10^8`  |     대회에서 이미 큰 반복 수 |
| `10^9`  | 매우 싼 반복문이 아니면 위험 |
| `10^10` |      일반적으로 시간 제한 밖 |

|             `n` | `log2 n` 근사 |
| --------------: | ------------: |
|         `1,000` |          `10` |
|       `100,000` |          `17` |
|     `1,000,000` |          `20` |
| `1,000,000,000` |          `30` |

| 복잡도        | `n=1e5` 작업 수 감각 |
| ------------- | -------------------: |
| `O(n)`        |                `1e5` |
| `O(n log n)`  |             `~1.7e6` |
| `O(n sqrt n)` |             `~3.2e7` |
| `O(n^2)`      |               `1e10` |

| 바이트 계산                   |  근사값 |
| ----------------------------- | ------: |
| `int × 1e6`                   |   ~4 MB |
| `long/i64 × 1e6`              |   ~8 MB |
| `int DP 1e8` 칸               | ~400 MB |
| adjacency matrix byte `V=1e4` | ~100 MB |

안전한 대회 휴리스틱:

- `1e8` 단순 연산은 보장값이 아니지만 경고선으로 유용하다.
- `n=1e5`에서 `1e10` 쌍 검사는 거의 항상 다른 알고리즘이 필요하다.
- 해시 테이블, 트리, 그래프 객체 노드는 단순 정수 반복문보다 훨씬 비싸게 잡는다.
- 메모리는 Big-O보다 바이트 수로 다시 계산한다.
- 로컬 벤치마크는 저지를 설명하지 않고 후보 구현을 비교한다.

### 부록 B. 공식 모음

```text
operation estimate:
  total_work ≈ outer_count × inner_count × cost_per_inner

runtime estimate:
  elapsed ≈ work × cost_per_unit / effective_throughput
            + memory_stalls
            + runtime_overhead
            + OS_scheduling_overhead

memory estimate:
  memory ≈ element_count × element_size
           + metadata
           + alignment
           + allocator_overhead

adjacency matrix:
  memory ≈ V × V × cell_size

adjacency list:
  memory ≈ V × list_metadata + E × edge_record_size

DP table:
  memory ≈ rows × cols × cell_size
  time   ≈ rows × cols × transition_cost

sorting:
  comparisons ≈ n × log2(n)
  time depends on comparator + moves + locality

nested loops:
  for i in 0..n:
    for j in 0..n:
      work += body_cost
  total ≈ n^2 × body_cost
```

### 부록 C. 학습 경로

1. Algorithms and Big-O: CLRS 또는 Algorithm Design류 교재로 asymptotic analysis, amortized analysis, graph/DP를 정리한다.[^clrs]
2. C or Rust memory representation basics: primitive size, pointer, alignment, stack/heap, ownership 또는 manual memory management를 확인한다.[^rust-layout]
3. Computer architecture: pipeline, cache, branch prediction, SIMD, memory hierarchy를 배운다.[^hennessy-patterson]
4. Operating systems: virtual memory, page, TLB, scheduling, file I/O를 배운다.[^ostep]
5. Compiler fundamentals: frontend, IR, optimization, code generation을 LLVM과 rustc/JVM 문서로 연결한다.[^llvm-langref][^rustc-mir][^jvms]
6. Profiling and benchmarking: JMH, Criterion, perf, flame graphs로 측정 오차와 병목을 확인한다.[^jmh][^criterion][^perf][^flamegraph]
7. Performance engineering: vendor optimization manuals와 Systems Performance류 자료로 CPU counter와 workload 분석을 익힌다.[^intel-opt][^amd-opt][^gregg-systems]

### 참고문헌

[^intel-opt]: Intel, [Intel 64 and IA-32 Architectures Optimization Reference Manual](https://www.intel.com/content/www/us/en/content-details/671488/intel-64-and-ia-32-architectures-optimization-reference-manual-volume-1.html). CPU optimization, pipeline, cache, memory access 특성을 다루는 공식 문서다.

[^amd-opt]: AMD, [Software Optimization Guide for the AMD Zen5 Microarchitecture](https://docs.amd.com/v/u/en-US/58455_1.00). AMD Zen 계열 microarchitecture 최적화 공식 문서다.

[^jvms]: Oracle, [Java SE Specifications](https://docs.oracle.com/javase/specs/). Java Language Specification과 Java Virtual Machine Specification의 공식 entry point다.

[^hotspot]: OpenJDK, [HotSpot Runtime Overview](https://openjdk.org/groups/hotspot/docs/RuntimeOverview.html). HotSpot VM의 runtime 구조를 설명하는 OpenJDK 문서다.

[^llvm-langref]: LLVM Project, [LLVM Language Reference Manual](https://llvm.org/docs/LangRef.html). LLVM IR이 SSA 기반 중간 표현이라는 점과 IR semantics를 설명한다.

[^rustc-mir]: Rust Compiler Development Guide, [The MIR](https://rustc-dev-guide.rust-lang.org/mir/index.html). rustc의 Mid-level IR과 borrow checking, optimization, code generation 연결을 설명한다.

[^rust-layout]: The Rust Reference, [Type layout](https://doc.rust-lang.org/reference/type-layout.html). Rust type layout, alignment, padding을 이해할 때 공식 기준으로 사용할 수 있다.

[^leetcode-env]: LeetCode Support, [What are the environments for the programming languages?](https://support.leetcode.com/hc/en-us/articles/360011833974-What-are-the-environments-for-the-programming-languages). LeetCode가 공개하는 언어별 compiler/runtime environment 문서다.

[^leetcode-tle]: LeetCode Support, [What is the difference between Time Limit Exceeded (TLE) and Timeout](https://support.leetcode.com/hc/en-us/articles/360011883714-What-is-the-difference-between-Time-Limit-Exceeded-TLE-and-Timeout). TLE와 server-side Timeout의 차이를 설명한다.

[^perf]: Linux kernel perf wiki, [perf: Linux profiling with performance counters](https://perf.wiki.kernel.org/index.php/Main_Page). Linux performance counter와 profiling 도구의 entry point다.

[^flamegraph]: Brendan Gregg, [Flame Graphs](https://www.brendangregg.com/flamegraphs.html). Stack trace 기반 performance visualization의 canonical reference다.

[^jmh]: OpenJDK, [Code Tools: jmh](https://openjdk.org/projects/code-tools/jmh/). JVM microbenchmark를 위한 공식 OpenJDK tool page다.

[^criterion]: Criterion.rs, [Criterion.rs Documentation](https://bheisler.github.io/criterion.rs/book/). Rust에서 statistical microbenchmarking을 수행하는 대표 도구 문서다.

[^compiler-explorer]: Compiler Explorer, [Compiler Explorer](https://godbolt.org/). Source code가 compiler output으로 어떻게 바뀌는지 확인하는 interactive tool이다.

[^hennessy-patterson]: John L. Hennessy and David A. Patterson, _Computer Architecture: A Quantitative Approach_. Modern CPU performance model을 공부할 때 canonical textbook으로 쓰인다.

[^ostep]: Remzi H. Arpaci-Dusseau and Andrea C. Arpaci-Dusseau, [Operating Systems: Three Easy Pieces](https://pages.cs.wisc.edu/~remzi/OSTEP/). Virtual memory, paging, TLB, scheduling을 공부할 때 널리 쓰이는 공개 교재다.

[^clrs]: Thomas H. Cormen, Charles E. Leiserson, Ronald L. Rivest, Clifford Stein, _Introduction to Algorithms_. Algorithm analysis와 common data structure의 canonical textbook이다.

[^gregg-systems]: Brendan Gregg, _Systems Performance: Enterprise and the Cloud_. Hardware counters, latency, throughput, profiling methodology를 잇는 performance engineering reference다.
