---
layout: post
type: note
title: lvalue, prvalue, xvalue 그리고 참조 축약
description: 참조 축약이 무엇인지, 왜 필요한 것인지 알아보고 마지막으로 std::forward 함수까지 알아본다.
category: c-c
date: 2026-12-27 00:00:00 +0900
slug: lvalue-prvalue-xvalue-그리고-참조-축약
---

# value 체계

c++에서는 value를 lvalue와 rvalue로 나눈다.

## lvalue

lvalue는 left value의 줄임말이다. 대입연산자를 기준으로 왼쪽에 있는 값을 부르는 말이며, 일반적으로 우리가 사용하는 변수명을 가리킨다.

```cpp
int a = 10; // a는 lvalue
```

lvalue는 자기 자신을 통해 메모리에 접근하여 값을 수정할 수 있다. (ex. a = 20;)

## prvalue

prvalue를 설명하기 전에 rvalue 부터 설명하겠다.

<br />

rvalue는 right value의 줄임말이다. 위 코드에서 추론할 수 있듯이, rvalue는 10이라고 할 수 있다.

이 10이라는 값은 컴파일러 입장에서는 그저 stack에 추가될 a에 넘겨줄 값일 뿐이다. 저 10이라는 것은 메모리 상에 저장되어 위치되는 것이 아니다. 그래서 rvalue는 자기 자신을 통해 값을 수정할 수 없다.

더 정확하게 말하면 이는 rvalue 안에 속하는 prvalue를 말하는 것이다.

이제 xvalue를 알아보자.

## xvalue

xvalue를 이해하려면 먼저 lvalue, prvalue 참조를 이해해야 한다.

### lvalue, prvalue 참조

lvalue와 prvalue를 참조를 하는 방식은 서로 다르다. 우리가 흔히 아는 &를 하나만 적어 만드는 참조 변수는 lvalue참조 변수이다. 하지만 prvalue 참조는 &&로 작성해야 한다. 아래 코드를 봐보자.

```C++
int a = 10;
int& lv_r = a;
int&& prv_r = 10;
```

a라는 정수 객체는 lv_r이라는 lvalue 참조 변수를 통해 참조된다. lv_r를 통해서 a라는 메모리에 접근할 수 있는 것이다. 그렇다면, prv_r은 어떤가? 10이라는 것은 메모리 상에 저장되어 위치되는 것이 아니라고 하였다. 그럼 실체하지 않는 것을 참조하고 있는 것은 말이 안 되지 않는가?

위 질문의 대한 해답은 바로 10을 임시 객체로 만드는 것이다. 10을 prvalue 참조를 하게 되면 컴파일러는 10이라는 임시 정수 객체를 생성하여 prv_r에 참조시킨다. 이 임시 객체의 수명은 prv_r와 같다.

<br />

그래서 pvrvalue도 참조의 대상이 되는 것이다.

<br />

그럼 prvalue를 왜 참조해야 하는 것일까? prvalue를 참조하기 위해 어거지로 임시 객체를 생성한 것처럼 보이지 않는가?

### prvalue를 왜 참조해야 하는 가

아래와 같은 코드를 봐보자.

```C++
class A {
  
}
```
