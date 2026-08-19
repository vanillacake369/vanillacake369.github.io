---
description: "Java 프로그램이 Linux process로 실행될 때 CPU와 Memory가 어떤 계층에서 관리되는지 보고, 그 위에서 JVM과 Spring Thread를 어떻게 튜닝해야 하는지 정리한다."
tags: [java, spring-boot, linux]
lang: ko
draft: true
---

# Spring 설정 아래의 Linux 자원

Spring Boot 애플리케이션을 실행하는 명령은 단순하다.

```bash
java -Xms512m -Xmx1024m -jar app.jar
```

이 명령은 Java application을 실행하지만, Linux 입장에서는 하나의 program을 process로 올리는 일이다. Process가 실행되려면 instruction과 data가 memory address로 접근되어야 한다. 그래서 Java를 깊게 이해하려면 JVM option보다 먼저 process가 memory를 어떤 주소 체계로 사용하는지 알아야 한다.

그 주소 체계가 virtual memory다. Java object가 heap에 있다는 말은 JVM 내부 설명이지만, 그 heap도 Linux process의 virtual address space 안에 놓인다. CPU는 virtual address를 physical address로 변환해서 RAM에 접근하고, Linux는 page 단위로 이 mapping을 관리한다.

튜닝이 어려워지는 지점은 이 계층이 섞일 때다. `-Xmx`는 process memory limit이 아니다. Tomcat thread 수는 CPU core 수가 아니다. HikariCP pool size는 DB 처리량이 아니다. Virtual Thread도 Linux의 CPU와 memory 제한을 없애지 않는다.

> [!NOTE]
> **전제**
>
> Java code가 실행되더라도 OS가 관리하는 기본 단위는 process, thread, virtual memory area, page다. JVM은 이 단위 위에 heap, stack, class metadata, Java thread를 만든다. 이 배경을 알고 있으면 Spring 설정이 어느 계층의 자원을 바꾸는지 분리해서 읽을 수 있다.

이 글에서 붙잡고 싶은 질문은 하나다. Spring에서 thread와 memory를 조정할 때, 실제로 어느 Linux/JVM 자원을 움직이고 있는가.

# process, memory, thread를 차례로 보기

## Spring 설정 아래에는 process 문제가 있다 🗺️

Spring 설정을 바꾸는 순간 실제로 움직이는 대상은 Spring 객체만이 아니다. Thread 수를 늘리면 Linux가 배정해야 할 실행 단위가 늘고, heap을 키우면 process가 사용할 수 있는 memory 예산이 바뀌며, connection pool을 키우면 DB 앞에서 동시에 대기할 수 있는 요청 수가 달라진다.

그래서 먼저 질문을 바꿔야 한다. "Spring thread를 몇 개로 둘까?"가 아니라 "Java process가 CPU와 memory를 어떤 구조로 받고, Spring은 그 위에서 무엇을 점유하는가?"를 봐야 한다.

전체 흐름은 아래와 같다.

```mermaid
flowchart TD
    VM["virtual memory<br/>address, page, mapping"] --> PROC["Linux process<br/>PID, VMA, RSS"]
    PROC --> CPU["Linux scheduler<br/>task, core, run queue"]
    PROC --> CG["cgroup<br/>CPU and memory budget"]
    CPU --> JVM["JVM runtime<br/>heap, stack, native memory"]
    CG --> JVM
    JVM --> SPRING["Spring runtime<br/>worker, connection, queue"]
    SPRING --> VT["Virtual Thread<br/>carrier, heap stack chunk"]
```

이 그림은 기술 키워드를 나열하려는 것이 아니라, 운영 중 어디서부터 의심할지 정리하려는 것이다. Memory 문제는 process의 주소 공간에서 시작하고, CPU 문제는 scheduler가 다루는 task에서 시작한다. JVM은 이 조건 위에 heap, stack, metaspace, GC를 만들고, Spring은 그 자원을 요청 처리 시간 동안 점유한다.

## Virtual Memory는 process memory 문제를 해결한다 🧠

Java도 결국 process다. Process가 실행되려면 code와 data를 memory에서 읽어야 한다. 그런데 여러 process가 동시에 실행되는 환경에서 program이 RAM의 실제 주소를 직접 쓰면 세 가지 문제가 생긴다.

첫째, process끼리 서로의 memory를 침범할 수 있다. 둘째, RAM에 빈 공간이 흩어져 있으면 큰 연속 memory를 배치하기 어렵다. 셋째, program이 필요로 할 가능성이 있는 모든 memory를 시작 시점에 RAM에 올려야 한다.

Virtual memory는 이 문제를 한 번에 푸는 구조다. Process에는 자기만의 연속된 주소 공간을 보여주고, 실제 RAM 위치는 kernel과 hardware가 page 단위로 연결한다. Program은 virtual address를 사용하고, CPU는 실행 중에 그 주소를 physical address로 바꿔 RAM에 접근한다.

> [!NOTE]
> **virtual address와 physical address**
>
> Program은 virtual address를 사용한다. CPU와 MMU는 이 주소를 physical memory address로 변환한다. Linux kernel 문서는 virtual memory가 application에서 물리 memory의 복잡성을 분리하고, 필요한 정보만 physical memory에 둘 수 있게 한다고 설명한다.[^linux-mm-concepts]

이 방식에서는 같은 `0x00007f...` 형태의 주소라도 process가 다르면 다른 RAM page를 가리킬 수 있다. Java process 하나의 heap 주소를 다른 process가 직접 읽을 수 없는 이유도 이 경계에서 나온다.

Linux는 이 주소 공간을 page 단위로 관리한다. Page는 주소 변환과 memory 관리의 기본 단위다. Virtual address는 `어느 virtual page인가`를 나타내는 부분과 `그 page 안에서 몇 byte 떨어진 위치인가`를 나타내는 offset으로 나뉜다. Linux 문서는 lowest bits가 실제 page 안의 offset을 정의한다고 설명한다.[^linux-mm-concepts]

주소 변환은 이 분해에서 시작한다.

```mermaid
flowchart LR
    LOAD["CPU executes load/store"] --> VA["virtual address"]
    VA --> PAGE["virtual page number"]
    VA --> OFF["offset inside page"]
    PAGE --> TLB{"TLB hit?"}
    TLB -->|yes| PFN["physical page frame"]
    TLB -->|no| PT["page table walk"]
    PT --> FOUND{"mapping present?"}
    FOUND -->|yes| PFN
    FOUND -->|no| FAULT["page fault handler"]
    FAULT --> PFN
    PFN --> PA["physical address"]
    OFF --> PA
```

CPU가 load/store instruction을 실행하면 virtual address가 들어온다. MMU는 page 번호로 page table을 찾고, 해당 virtual page가 어느 physical page frame에 연결되는지 확인한다. 최근 변환 결과가 TLB에 있으면 page table을 다시 걷지 않고 바로 physical page frame을 얻는다.

Mapping이 없거나 아직 RAM에 올라오지 않은 page라면 page fault가 발생한다. 이때 kernel은 접근 권한을 확인하고, 필요한 page를 준비하거나 잘못된 접근이면 process에 signal을 보낸다. Offset은 page 안의 위치이므로 physical page frame을 찾은 뒤 그대로 붙는다.

![Virtual memory address translation](/images/posts/java-virtual-memory-address-translation.svg)

이미지는 Java process의 virtual address range가 page table을 거쳐 서로 떨어진 physical page frame으로 연결되는 구조를 보여준다. JVM heap, thread stack, direct buffer는 process 안에서는 구분된 연속 range처럼 보인다. 하지만 실제 RAM에서는 서로 떨어진 page frame에 놓일 수 있다.

> [!NOTE]
> **MMU, TLB, page fault**
>
> MMU는 virtual address를 physical address로 변환하는 hardware다. TLB는 최근 주소 변환 결과를 저장하는 작은 cache다. Page fault는 필요한 mapping이나 physical page가 아직 준비되지 않았을 때 kernel이 개입하는 예외 경로다.[^linux-page-tables]

이 구조를 알고 나면 성능 지표도 다르게 보인다. Working set이 커져 TLB hit 비율이 낮아지면 page table walk가 늘어난다. 필요한 page가 RAM에 없거나 lazy allocation이 처음 실제 접근을 만났다면 page fault 경로가 실행된다. 그래서 memory 문제는 heap 사용량 하나가 아니라 RSS, page fault, TLB miss, allocation pattern을 함께 봐야 한다.

Memory fragmentation도 같은 이유로 다시 읽힌다. Virtual memory는 흩어진 physical page를 연속된 virtual range처럼 보여줄 수 있으므로 일반적인 application allocation은 물리적으로 연속될 필요가 적다. 하지만 device DMA buffer나 huge page처럼 큰 physical contiguous range가 필요하면 fragmentation이 문제가 되고, Linux는 compaction으로 이를 완화한다.[^linux-mm-concepts]

운영에서 이 구조는 아래처럼 나타난다.

| 관측                        | 내부에서 벌어진 일                        | Java/Spring 판단                         |
| --------------------------- | ----------------------------------------- | ---------------------------------------- |
| heap dump는 작은데 RSS가 큼 | heap 밖 mapping이 resident page를 차지함  | direct buffer, metaspace, stack 확인     |
| 첫 요청이나 warm-up이 느림  | lazy allocation 또는 code/data page fault | 초기화 구간과 steady state를 분리        |
| 큰 working set에서 CPU가 샘 | TLB miss와 page table walk 가능성 증가    | cache locality, object churn 확인        |
| huge page 할당이 실패함     | 큰 연속 physical range 확보 실패          | fragmentation, compaction 상태 확인      |
| container OOM kill 발생     | process RSS가 cgroup memory 예산을 초과함 | `-Xmx`가 아니라 process 전체 memory 확인 |

`/proc/<pid>/maps`는 process의 virtual memory area를 보여준다.[^proc-maps] `/proc/<pid>/smaps`와 `smaps_rollup`은 mapping별 또는 process 전체 memory consumption을 보여주므로 RSS가 어디에서 증가했는지 확인할 때 사용한다.[^proc-smaps] 이 파일들이 먼저 등장하는 이유는 JVM heap dump만으로 process memory 전체를 설명할 수 없기 때문이다.

### 작은 실습: virtual memory와 RSS 확인

Process memory는 heap dump보다 먼저 `/proc`에서 본다.

```bash
PID=$(pgrep -f 'java.*app.jar')

head -n 30 /proc/$PID/maps
grep -E 'Size|Rss|Pss|Private' /proc/$PID/smaps_rollup
```

`maps`는 주소 공간의 구조를 보여주고, `smaps_rollup`은 resident memory를 요약한다. Heap dump가 작아도 RSS가 크다면 heap 밖 memory를 의심해야 한다.

## Java 프로그램은 Linux process로 안착된다 🧩

Virtual memory가 process마다 독립된 주소 공간을 만든다면, 그 주소 공간을 실제로 누가 갖는지 확인해야 한다. Linux에서 그 주체가 process다. `java -jar app.jar`는 JVM이라는 native program을 실행하는 일이고, 실행 결과는 PID와 virtual address space를 가진 Java process다.

> [!NOTE]
> **execve**
>
> `execve(2)`는 현재 process image를 새 program으로 교체하는 Linux system call이다. shell에서 program을 실행할 때 사용되는 기본 실행 경로 중 하나다.[^execve]

`java -jar app.jar`를 입력하면 shell은 보통 child process를 만들고, 그 안에서 `execve`로 `java` 실행 파일을 올린다. 이때 `execve` 이후의 process image는 shell이 아니라 Java launcher가 된다.

Linux는 이 process에 PID, file descriptor table, signal 처리 상태, virtual memory area를 붙인다. JVM은 이 process image 안에서 classpath와 option을 읽고 runtime을 시작한다. 즉 JVM은 OS 바깥의 추상 기계가 아니라 Linux process 안에 올라간 runtime이다.

이 구분은 관측 순서를 정한다. Spring Boot 애플리케이션을 찾을 때는 application name이 아니라 PID를 기준으로 `ps`, `/proc/<pid>`, `jcmd`를 사용한다. JVM 내부 문제를 보기 전에도 먼저 이 PID가 어떤 command line, parent process, cgroup, file descriptor를 갖는지 확인해야 한다.

```mermaid
flowchart TD
    CMD["java -jar app.jar"] --> EXEC["execve<br/>load java launcher"]
    EXEC --> PROC["Linux process<br/>PID, fd, signal"]
    PROC --> VAS["virtual memory areas<br/>maps and permissions"]
    VAS --> JVM["HotSpot JVM<br/>runtime areas"]
    JVM --> SPRING["Spring Boot<br/>Tomcat and beans"]
```

그림의 `Linux process` 노드가 운영 관측의 출발점이다. OS는 Java object가 아니라 PID, thread 수, RSS, file descriptor, CPU 사용률을 본다. JVM은 그 process 안에서 Java bytecode를 읽고, class를 load하고, heap과 thread를 만든다. Spring Boot는 그 위에서 servlet container와 application context를 시작한다.

![Java process memory layout](/images/posts/java-linux-memory-layout.svg)

이미지는 process 하나 안에 Linux memory mapping, JVM runtime area, Spring request resource가 함께 놓이는 구조를 단순화한 것이다. `-Xmx`가 가리키는 영역은 Java heap뿐이며, stack, metaspace, code cache, direct buffer는 같은 process address space 안의 다른 memory 영역이다.

| 계층   | 관리 단위                          | 대표 지표                                  |
| ------ | ---------------------------------- | ------------------------------------------ |
| Linux  | process, task, virtual memory area | PID, RSS, Threads, CPU%, cgroup usage      |
| JVM    | heap, stack, metaspace, GC, thread | heap used, GC pause, NMT, thread dump      |
| Spring | request, worker, connection, queue | latency, active thread, pending connection |

이 표는 장애 원인을 위아래로 나누는 기준이다. Spring metric만 보면 process가 왜 OOM kill 되었는지 놓칠 수 있고, OS metric만 보면 어떤 endpoint가 connection을 오래 점유하는지 알기 어렵다.

### 작은 실습: process 단위 확인

실행 중인 Java process가 Linux에서 어떤 PID와 thread 수를 갖는지 먼저 본다.

```bash
PID=$(pgrep -f 'java.*app.jar')

ps -o pid,ppid,comm,pcpu,pmem,nlwp,rss,vsz -p "$PID"
grep -E 'Name|State|Threads|VmRSS|VmSize' /proc/$PID/status
```

`nlwp`와 `Threads`는 process 안의 OS thread 수를 보여준다. 이 값은 Spring worker뿐 아니라 GC thread, JIT compiler thread, scheduler thread까지 포함한다.

## Linux CPU 관리는 runnable task를 core에 배정한다 🧮

Process가 memory 주소 공간을 얻었다고 해서 code가 바로 실행되는 것은 아니다. CPU core를 실제로 받아야 instruction이 진행된다. Java code는 thread에서 실행되고, Linux scheduler는 실행 가능한 thread를 CPU core에 배정한다.

> [!NOTE]
> **scheduler와 task**
>
> scheduler는 실행 가능한 task 중 어떤 task가 어느 CPU에서 얼마나 실행될지 결정하는 커널 구성요소다. Linux 문서에서 task는 process나 thread처럼 CPU 실행 단위로 다뤄지는 대상을 가리킨다.[^linux-sched]

Java의 platform thread는 OS thread와 연결된다. Spring MVC 요청이 Tomcat worker에서 실행될 때, 그 worker는 JVM 내부 객체인 동시에 Linux scheduler가 CPU에 배정해야 하는 task가 된다. `sched(7)`이 설명하는 일반 time-sharing policy인 `SCHED_OTHER`에서는 여러 runnable task가 CPU 시간을 나눠 가진다.[^linux-sched]

이 지점에서 thread 설정의 한계가 나온다. Tomcat worker 수를 늘리면 동시에 대기하거나 실행될 수 있는 Java thread 수는 늘지만, CPU core 수가 늘지는 않는다. runnable task가 core 수보다 많아지면 일부 task는 run queue에서 기다리고, context switch 비용이 증가한다.

```mermaid
flowchart LR
    JT1["Java platform thread A<br/>RUNNABLE"] --> T1["Linux task A"]
    JT2["Java platform thread B<br/>RUNNABLE"] --> T2["Linux task B"]
    JT3["Java platform thread C<br/>RUNNABLE"] --> T3["Linux task C"]
    T1 --> CPU1["CPU core 1"]
    T2 --> CPU2["CPU core 2"]
    T3 --> RQ["run queue"]
    RQ --> SCHED["scheduler<br/>time slice"]
    SCHED --> CPU1
```

`RUNNABLE`은 CPU에서 실행 중이라는 뜻만은 아니다. 실행 가능한 상태지만 CPU core를 기다리는 thread도 Java thread dump에서 `RUNNABLE`로 보일 수 있다. CPU core 수보다 runnable task가 많으면 run queue와 context switch가 늘고, 처리량보다 tail latency가 먼저 나빠질 수 있다.

Spring thread pool 튜닝은 여기서 제약을 받는다. CPU-bound endpoint는 Tomcat worker를 늘려도 core 수 이상으로 동시에 계산하지 못한다. I/O-bound endpoint는 CPU를 쓰지 않는 시간이 많아 더 많은 동시 요청을 표현할 수 있지만, DB나 외부 API가 그 동시성을 받아야 한다. Thread 수는 실행 능력이 아니라 대기와 실행을 표현하는 폭에 가깝다.

| 상황                | Linux에서 보이는 현상           | Spring에서 보이는 현상            |
| ------------------- | ------------------------------- | --------------------------------- |
| CPU-bound 요청 증가 | CPU 사용률 상승, run queue 증가 | latency 증가, worker active 증가  |
| thread 과다         | context switch 증가             | 처리량 정체, tail latency 증가    |
| CPU limit 과소      | throttling 또는 CPU time 부족   | 낮은 throughput, 긴 response time |
| blocking I/O 증가   | CPU는 낮고 sleeping thread 증가 | worker 점유, connection 대기 가능 |

### 작은 실습: CPU-bound와 I/O-bound 분리

같은 애플리케이션에 계산만 하는 endpoint와 DB를 기다리는 endpoint를 분리해서 부하를 준다.

```bash
pidstat -p "$PID" -u -r -w 1
pidstat -p "$PID" -t -u 1
```

CPU-bound endpoint는 process CPU와 runnable thread를 올린다. DB 대기 endpoint는 CPU가 낮아도 Tomcat active thread나 HikariCP pending을 올릴 수 있다. 같은 latency 증가라도 원인은 CPU 경쟁, Java thread 점유, DB connection 대기 중 하나로 갈린다.

## Container에서는 cgroup이 process의 예산을 제한한다 📦

Process와 scheduler만 보면 Java process가 host 전체 CPU와 memory를 쓰는 것처럼 보일 수 있다. Container 환경에서는 여기에 예산이라는 조건이 추가된다. Java process라는 사실은 그대로지만, 사용할 수 있는 CPU time과 memory 양은 cgroup이 제한한다.

> [!NOTE]
> **cgroup**
>
> cgroup은 process 집합에 CPU, memory, I/O 같은 자원 사용 규칙을 적용하는 Linux kernel 기능이다. Container runtime과 Kubernetes는 이 기능을 이용해 container별 자원 제한을 만든다.[^linux-cgroup]

Container는 Java process를 별도 machine으로 옮기지 않는다. 같은 host kernel 위에서 process를 실행하되, namespace로 보이는 범위를 나누고 cgroup으로 사용할 수 있는 자원 예산을 제한한다. cgroup v2의 CPU controller와 memory controller는 하위 cgroup에 CPU time과 memory 사용 규칙을 적용한다.[^linux-cgroup]

Spring 운영에서 이 차이는 직접적인 튜닝 조건이 된다. Kubernetes memory limit이 1024MiB라면 JVM heap, metaspace, code cache, thread stack, direct buffer를 모두 그 안에 넣어야 한다. CPU limit이 낮으면 Tomcat thread를 늘려도 scheduler가 줄 수 있는 CPU time은 cgroup quota를 넘지 못한다.

```mermaid
flowchart TD
    HOST["Linux host<br/>many CPUs and RAM"] --> CG["cgroup<br/>CPU quota, memory max"]
    CG --> PROC["java process"]
    PROC --> JVM["JVM heap and native memory"]
    PROC --> TASKS["platform threads<br/>Linux tasks"]
```

그림에서 scheduler와 memory manager는 host kernel 안에 있다. Container는 별도 kernel을 새로 만드는 구조가 아니라, cgroup과 namespace 같은 Linux 기능으로 process의 관측 범위와 자원 예산을 제한한다. 따라서 Kubernetes CPU limit을 걸면 Java process는 host 전체 CPU가 아니라 cgroup budget 안에서 scheduler 경쟁을 한다.

이 차이를 모르면 container에서 `availableProcessors()`나 heap ergonomics를 잘못 해석한다. 최신 JVM은 container limit을 인식하도록 발전했지만, 운영 판단은 여전히 cgroup의 CPU quota, memory limit, process RSS, JVM heap 설정을 함께 봐야 한다.

이제 JVM이 실제로 사용할 수 있는 바깥 조건이 정리된다. 주소 공간은 virtual memory가 만들고, CPU 시간은 scheduler가 배정하며, container에서는 cgroup이 예산을 제한한다.

### 작은 실습: cgroup 제한 확인

Container 안에서는 cgroup 파일을 통해 CPU와 memory 예산을 확인한다.

```bash
cat /sys/fs/cgroup/cpu.max
cat /sys/fs/cgroup/memory.max
cat /sys/fs/cgroup/memory.current
```

`cpu.max`는 quota와 period를 보여준다. `memory.max`는 cgroup memory 상한이고, `memory.current`는 현재 사용량이다. 이 값은 JVM의 `-Xmx`와 별개다.

## JVM은 OS 자원을 Java 실행 모델로 바꾼다 ☕

JVM은 앞에서 정해진 process 조건을 Java 실행 모델로 바꾼다. Linux가 제공한 것은 address space, CPU time, memory budget이다. JVM은 그 안에 heap, stack, metaspace, code cache, GC thread를 배치한다. JVM Specification은 heap을 모든 JVM thread가 공유하는 object와 array 할당 영역으로 설명하고, JVM stack은 thread마다 생성되며 frame을 저장한다고 설명한다.[^jvms-runtime]

```mermaid
flowchart TD
    PROC["Linux process"] --> JVM["JVM"]
    JVM --> HEAP["Heap<br/>objects and arrays"]
    JVM --> STACKS["JVM stacks<br/>per platform thread"]
    JVM --> METHOD["Method area / metaspace<br/>class metadata"]
    JVM --> JIT["JIT compiler<br/>code cache"]
    JVM --> GC["GC threads<br/>heap management"]
    JVM --> JNI["JNI and native libraries"]
```

이 구조 때문에 `new Object()`는 Linux의 `malloc()` 한 번과 1:1로 대응하지 않는다. 대부분의 Java object는 JVM이 확보한 heap 안에서 할당된다. 반대로 direct buffer, metaspace, thread stack, JIT code cache는 heap 밖 memory를 사용한다. Oracle의 `java` command 문서는 `-Xmx`를 heap maximum size, `-Xss`를 thread stack size로 설명한다.[^java-command]

Platform thread도 같은 경계에서 봐야 한다. JEP 444는 platform thread가 underlying OS thread 위에서 Java code를 실행하며, 그 thread lifetime 동안 OS thread를 점유한다고 설명한다.[^jep-444] 따라서 platform thread 수는 Linux task 수, stack memory, scheduler 경쟁과 연결된다.

| 옵션 또는 지표                  | 조정하는 계층              | 운영상 의미                          |
| ------------------------------- | -------------------------- | ------------------------------------ |
| `-Xmx`                          | Java heap maximum          | object allocation 상한               |
| `-Xms`                          | Java heap initial size     | 시작 시 heap 확보 크기               |
| `-Xss`                          | platform thread stack size | thread 수와 stack memory 예산에 영향 |
| `-XX:MaxRAMPercentage`          | heap ergonomics            | container memory 대비 heap 비율 조정 |
| `jcmd VM.native_memory summary` | JVM native memory          | heap 밖 JVM 내부 memory 분류         |
| `jcmd Thread.print`             | Java thread state          | runnable, blocked, waiting 원인 확인 |

그래서 JVM option은 OS 자원을 Java 이름으로 다시 나눈 값이다. Heap을 크게 잡으면 GC frequency는 줄 수 있지만, pause와 RSS 여유, container OOM 위험은 다시 봐야 한다. Platform thread를 많이 만들면 동시 blocking을 표현할 수 있지만, stack과 scheduler 비용이 늘어난다.

### 작은 실습: JVM memory와 thread 확인

JVM 내부 관측은 `jcmd`로 시작한다. `jcmd`는 실행 중인 JVM에 diagnostic command를 보내는 도구다.[^jcmd]

```bash
jcmd "$PID" VM.command_line
jcmd "$PID" GC.heap_info
jcmd "$PID" Thread.print > /tmp/thread-dump.txt
```

Native Memory Tracking을 켠 실험에서는 heap 밖 JVM memory도 분류할 수 있다. Oracle 문서는 NMT가 HotSpot VM의 native memory 사용 추적을 제공하지만 성능 오버헤드가 있다고 설명한다.[^oracle-nmt]

```bash
java -XX:NativeMemoryTracking=summary -Xms512m -Xmx1024m -jar app.jar
jcmd "$PID" VM.native_memory summary
```

확인 목표는 단순하다. heap 사용량과 process RSS가 왜 다른지 분리한다. Heap이 안정적인데 RSS가 계속 늘면 direct buffer, metaspace, thread stack, native allocation을 본다.

## Spring은 JVM 위에서 요청 단위 자원을 점유한다 🧵

JVM이 heap과 thread를 만들면 Spring은 그 자원을 요청 처리 시간 동안 빌려 쓴다. 장애 상황에서 중요한 것은 요청 하나가 끝날 때까지 어떤 자원을 붙잡고 있는가다. Spring MVC와 embedded Tomcat 조합에서는 non-asynchronous request 하나가 처리되는 동안 request processing thread 하나를 필요로 한다.[^tomcat-http]

```mermaid
sequenceDiagram
    participant C as Client
    participant T as Tomcat worker
    participant S as Spring MVC
    participant H as HikariCP
    participant D as Database

    C->>T: HTTP request
    T->>S: controller and service
    S->>H: borrow JDBC connection
    H->>D: execute query
    D-->>H: result
    H-->>S: return connection
    S-->>T: response body
    T-->>C: HTTP response
```

요청 하나는 여러 자원을 순서대로 점유한다. Tomcat worker는 Java platform thread로 실행된다. Service code는 heap에 object를 만들고, JDBC 호출은 HikariCP connection을 빌린다. DB 응답을 기다리는 동안 worker는 CPU를 쓰지 않을 수 있지만, thread와 stack, request context는 계속 점유한다.

이 점유 시간이 길어지면 설정값의 의미가 달라진다. Tomcat은 동시 요청이 많으면 `maxThreads`까지 request processing thread를 만든다.[^tomcat-http] Connector와 executor 구성에 따라 `maxConnections`, accept queue, `acceptCount`가 대기 위치에 관여한다. Spring Boot는 이를 `server.tomcat.threads.max`, `server.tomcat.accept-count`, `server.tomcat.max-connections` 같은 속성으로 노출한다.[^spring-properties]

DB 호출 구간에서는 제한 장치가 바뀐다. HikariCP는 thread pool이 아니라 JDBC connection pool이다. `maximumPoolSize`는 idle connection과 in-use connection을 포함한 최대 DB connection 수이며, pool이 가득 차고 idle connection이 없으면 `getConnection()`은 `connectionTimeout`까지 대기한다.[^hikari-readme]

| 튜닝 대상                    | 실제로 움직이는 자원         | 잘못된 판단                       |
| ---------------------------- | ---------------------------- | --------------------------------- |
| `server.tomcat.threads.max`  | platform thread 동시 처리 폭 | CPU core나 DB capacity가 늘어난다 |
| `server.tomcat.accept-count` | connection queue 위치        | throughput이 늘어난다             |
| `hikari.maximum-pool-size`   | DB 동시 connection 수        | DB 처리량이 늘어난다              |
| `-Xmx`                       | Java heap 상한               | process memory 전체가 제한된다    |
| endpoint timeout             | 자원 점유 최대 시간          | 병목이 사라진다                   |
| executor queue               | application 내부 대기 위치   | 지속 부하를 흡수한다              |

값을 키우기 전에 점유 시간을 본다. 느린 query가 connection을 오래 잡고 있으면 Tomcat thread를 늘려도 HikariCP 대기만 증가한다. CPU-bound serialization이 오래 걸리면 HikariCP를 늘려도 CPU run queue가 커진다. Heap pressure가 원인이면 thread와 connection 숫자가 아니라 allocation rate와 GC를 먼저 본다.

### 작은 실습: 요청이 점유한 자원 찾기

Spring Actuator와 DB 지표를 같이 보면 대기 위치가 갈린다.

```bash
curl -s localhost:8080/actuator/metrics/tomcat.threads.current
curl -s localhost:8080/actuator/metrics/hikaricp.connections.active
curl -s localhost:8080/actuator/metrics/hikaricp.connections.pending
```

Tomcat active thread가 높고 HikariCP pending이 낮으면 application 처리나 downstream wait을 본다. HikariCP active가 max에 붙고 pending이 늘면 DB connection 앞에서 기다리는 상태다. CPU도 같이 높다면 DB pool보다 application CPU 또는 GC가 우선 가설이다.

## Virtual Thread는 OS 원리를 우회하지 않는다 🪶

Platform thread 구조의 비용은 blocking 요청이 많을 때 커진다. 요청이 DB나 외부 API를 기다리는 동안 OS thread가 오래 점유되기 때문이다. Virtual Thread는 이 문제를 줄이기 위해 많은 작업을 더 적은 platform thread 위에 올리는 실행 모델을 제공한다.

하지만 해결하는 문제는 OS thread 점유 비용이지, CPU와 DB와 memory 한계를 제거하는 것이 아니다. JEP 444는 virtual thread를 특정 OS thread에 묶이지 않는 `java.lang.Thread` instance로 설명한다. Virtual thread는 JDK scheduler가 platform thread에 mount해서 실행하고, platform thread는 다시 OS scheduler가 CPU core에 배정한다.[^jep-444]

```mermaid
flowchart TD
    REQS["many requests"] --> VT["virtual thread per task"]
    VT --> JSCHED["JDK virtual thread scheduler"]
    JSCHED --> CARRIER["carrier platform threads"]
    CARRIER --> OSTASK["Linux tasks"]
    OSTASK --> CPU["CPU cores"]
    VT --> HEAP["virtual thread stacks<br/>heap stack chunks"]
    VT --> JDBC["JDBC blocking section"]
    JDBC --> HIKARI["HikariCP pool"]
```

그림에서 CPU를 실제로 얻는 것은 carrier platform thread다. Virtual thread stack은 Java heap의 stack chunk object로 저장된다.[^jep-444] 따라서 virtual thread는 요청 수만큼 OS thread stack을 만들지는 않지만, heap과 GC 관측 대상은 늘어난다.

Spring Boot는 `spring.threads.virtual.enabled=true`로 virtual threads를 활성화할 수 있다. 공식 문서는 Java 21 이상이 필요하고, Java 24 이상을 권장하며, virtual threads가 활성화되면 Spring Boot가 자동 구성하는 관련 thread pool 설정 속성이 더 이상 효과를 갖지 않는다고 설명한다.[^spring-virtual]

```yaml
spring:
    threads:
        virtual:
            enabled: true
```

Virtual Thread를 사용할 때는 앞에서 본 계층 구분을 그대로 적용한다.

| 기준                | Platform Thread 구성             | Virtual Thread 구성                    |
| ------------------- | -------------------------------- | -------------------------------------- |
| CPU-bound 작업      | core 수가 throughput 상한        | 동일하게 core 수가 상한                |
| blocking I/O 대기   | OS thread가 오래 점유됨          | 많은 경우 carrier를 반환               |
| DB connection       | HikariCP pool이 제한             | HikariCP pool이 그대로 제한            |
| thread stack memory | platform thread stack 중심       | heap의 virtual thread stack chunk 중심 |
| thread pool         | 비싼 platform thread 재사용 목적 | virtual thread pooling은 부적절        |
| pinning             | 별도 개념이 핵심은 아님          | carrier와 OS thread를 붙잡을 수 있음   |

JEP 444는 virtual thread를 pool로 제한하지 말고, 제한이 필요한 외부 자원에는 semaphore 같은 별도 구조를 쓰라고 설명한다.[^jep-444] DB connection은 HikariCP가 이미 제한 장치다. 외부 API 호출 수를 제한해야 한다면 virtual thread pool 크기를 줄이는 방식보다 rate limiter나 semaphore로 외부 자원 앞을 제한하는 방식이 맞다.

Pinning도 운영에서 봐야 한다. Virtual thread가 `synchronized` block이나 native method 안에서 blocking operation을 수행하면 carrier에서 unmount되지 못할 수 있다. JEP 444는 이 경우 JFR event와 `jdk.tracePinnedThreads`로 진단할 수 있다고 설명한다.[^jep-444]

### 작은 실습: Virtual Thread 전환 비교

Platform thread 구성과 같은 부하로 비교한다.

```bash
java -Djdk.tracePinnedThreads=short -jar app.jar
jcmd "$PID" Thread.dump_to_file -format=json /tmp/threads.json
```

비교할 값은 throughput 하나가 아니다. OS thread 수, process RSS, heap 사용량, GC, HikariCP pending, DB active session, CPU 사용률을 함께 본다. Virtual thread가 효과적이면 blocking 대기에서 platform thread 점유가 줄어든다. DB connection이나 DB CPU가 병목이면 처리량은 제한된다.

# 같은 부하로 하나씩 바꿔보기

각 계층의 작은 실습은 관측 지점을 분리하기 위한 것이다. 마지막에는 같은 부하를 유지한 채 설정 하나만 바꾸고, Linux, JVM, Spring, DB 지표를 같은 표에 놓는다.

```text
set one hypothesis
change one limit
run same load
compare OS, JVM, Spring, DB metrics
keep or rollback
```

예를 들어 `server.tomcat.threads.max`를 늘렸다면 active thread, CPU, RSS, HikariCP pending이 어떻게 변하는지 본다. HikariCP pending만 늘면 thread 상한이 병목이 아니었다. `hikari.maximum-pool-size`를 늘렸다면 DB CPU, lock wait, slow query, connection wait을 같이 봐야 한다.

| 관측                            | 우선 가설               | 다음 확인                        |
| ------------------------------- | ----------------------- | -------------------------------- |
| CPU 높음, HikariCP pending 낮음 | application CPU-bound   | serialization, compression, GC   |
| CPU 낮음, Tomcat active 높음    | blocking wait           | downstream latency, DB wait      |
| Hikari active=max, pending 증가 | connection pool 앞 대기 | DB active session, slow query    |
| RSS 증가, heap 안정             | native/off-heap 증가    | NMT, direct buffer, thread count |
| RUNNABLE 많고 throughput 정체   | CPU 경쟁 또는 lock 경합 | thread dump, lock, cgroup CPU    |

운영 설정은 다음 순서로 좁힌다.

| 설정          | 먼저 보는 지표                   | 실패 조건                         |
| ------------- | -------------------------------- | --------------------------------- |
| Tomcat thread | CPU, active thread, latency      | CPU 포화 또는 Hikari pending 증가 |
| HikariCP pool | pending, DB active, query time   | DB wait 증가, timeout 증가        |
| Heap size     | GC pause, allocation, RSS margin | container OOM, pause 증가         |
| Timeout       | 자원 점유 시간, retry volume     | 재시도 폭증, upstream timeout     |
| Queue         | queue length, age, rejection     | 오래된 요청 누적                  |

좋은 실험은 값을 크게 바꾸는 실험이 아니라 원인을 하나씩 지우는 실험이다. CPU, memory, thread, connection, queue가 서로 다른 계층의 자원이라는 점을 유지하면 Spring 설정의 의미가 분리된다.

# 정리

본문에서 다룬 흐름을 표로 요약한다.

| 단계           | 핵심 사실                                                                  |
| -------------- | -------------------------------------------------------------------------- |
| Virtual memory | Process는 virtual address를 사용하고 page table로 physical page에 연결된다 |
| Linux process  | Java 애플리케이션은 PID를 가진 process로 실행된다                          |
| CPU scheduler  | Java platform thread는 Linux task로 CPU를 배정받는다                       |
| cgroup         | Container는 process의 CPU와 memory 예산을 제한한다                         |
| JVM runtime    | JVM은 OS 자원을 heap, stack, metaspace, GC, JIT 구조로 바꾼다              |
| Spring runtime | 요청은 worker, heap object, DB connection을 시간 동안 점유한다             |
| Virtual Thread | OS thread 비용을 줄이지만 CPU, DB, memory limit은 그대로 남는다            |

Java/Spring 튜닝은 Spring 설정 파일에서만 시작하면 계층이 섞인다. 먼저 virtual memory, page, RSS가 어떤 차이를 갖는지 확인하고, process가 어떤 CPU budget과 memory limit 안에서 실행되는지 봐야 한다. 그 위에 JVM이 어떤 runtime area를 만들었는지 본 뒤 Tomcat thread, HikariCP connection, executor queue를 조정해야 값의 의미가 분리된다.

Virtual Thread도 같은 원리 위에 있다. 많은 요청을 더 적은 OS thread로 표현할 수 있지만, CPU-bound 작업을 빠르게 만들지 않고 DB capacity를 늘리지도 않는다. Virtual Thread를 쓰기 전에도, 쓴 뒤에도 Linux process와 JVM memory를 같이 봐야 한다.

[^execve]: Linux man-pages, [execve(2)](https://man7.org/linux/man-pages/man2/execve.2.html). `execve`가 현재 process image를 새 program으로 교체하고 stack, heap, data segment를 초기화하는 과정을 설명한다.

[^linux-sched]: Linux man-pages, [sched(7)](https://man7.org/linux/man-pages/man7/sched.7.html). Linux scheduling policies와 일반 thread에 쓰이는 `SCHED_OTHER`를 설명한다.

[^linux-cgroup]: Linux Kernel documentation, [Control Group v2](https://docs.kernel.org/admin-guide/cgroup-v2.html). cgroup v2의 CPU와 memory controller 모델을 설명한다.

[^linux-mm-concepts]: Linux Kernel documentation, [Concepts overview](https://docs.kernel.org/admin-guide/mm/concepts.html). Virtual memory, page, page table, offset, TLB, huge page, compaction, OOM killer를 설명한다.

[^linux-page-tables]: Linux Kernel documentation, [Page Tables](https://docs.kernel.org/mm/page_tables.html). Page table hierarchy, page frame number, MMU, TLB, page fault 흐름을 설명한다.

[^proc-maps]: Linux man-pages, [proc_pid_maps(5)](https://man7.org/linux/man-pages/man5/proc_pid_maps.5.html). `/proc/<pid>/maps`가 process memory mapping과 permission을 보여주는 형식을 설명한다.

[^proc-smaps]: Linux man-pages, [proc_pid_smaps(5)](https://man7.org/linux/man-pages/man5/proc_pid_smaps.5.html). `/proc/<pid>/smaps`가 mapping별 memory consumption을 보여준다고 설명한다.

[^java-command]: Oracle, [The java Command](https://docs.oracle.com/en/java/javase/24/docs/specs/man/java.html). `-Xmx`가 heap maximum size를, `-Xss`가 thread stack size를 설정한다고 설명한다.

[^jvms-runtime]: Oracle, [The Java Virtual Machine Specification, Chapter 2.5 Run-Time Data Areas](https://docs.oracle.com/javase/specs/jvms/se8/html/jvms-2.html#jvms-2.5). Heap, JVM stack, native method stack 같은 runtime data area를 정의한다.

[^jep-444]: OpenJDK, [JEP 444: Virtual Threads](https://openjdk.org/jeps/444). Platform thread와 OS thread 관계, virtual thread scheduling, pinning, heap stack chunk를 설명한다.

[^tomcat-http]: Apache Tomcat, [The HTTP Connector](https://tomcat.apache.org/tomcat-10.1-doc/config/http.html). `maxThreads`, `maxConnections`, `acceptCount`, executor 동작을 설명한다.

[^spring-properties]: Spring Boot, [Common Application Properties](https://docs.spring.io/spring-boot/appendix/application-properties/index.html). `server.tomcat.threads.max`, `server.tomcat.accept-count`, `server.tomcat.max-connections` 속성과 기본값을 설명한다.

[^hikari-readme]: HikariCP, [Configuration README](https://github.com/brettwooldridge/HikariCP#gear-configuration-knobs-baby). `maximumPoolSize`와 `connectionTimeout`의 의미를 설명한다.

[^spring-virtual]: Spring Boot, [Virtual Threads](https://docs.spring.io/spring-boot/reference/features/spring-application.html#features.spring-application.virtual-threads). `spring.threads.virtual.enabled`, Java version requirement, virtual thread 활성화 시 thread pool 설정 영향이 사라지는 점을 설명한다.

[^oracle-nmt]: Oracle, [Native Memory Tracking](https://docs.oracle.com/en/java/javase/11/vm/native-memory-tracking.html). HotSpot VM의 native memory 사용 추적 기능과 한계를 설명한다.

[^jcmd]: Oracle, [The jcmd Command](https://docs.oracle.com/en/java/javase/23/docs/specs/man/jcmd.html). 실행 중인 JVM에 diagnostic command를 보내는 `jcmd` 사용법을 설명한다.
