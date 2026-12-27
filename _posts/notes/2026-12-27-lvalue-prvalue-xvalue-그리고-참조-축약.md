---
layout: post
type: note
title: lvalue, prvalue, xvalue 그리고 참조 캐스팅
description: lvalue, prvalue, xvalue가 무엇인지, 왜 필요한 것인지 알아보고 마지막으로 std::forward 함수까지 알아본다.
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
using namespace std;

class A {
  private:
    int* data;
    size_t n;
  
  public:
    A(size_t n) {
      this->data = new int[n];
      this->n = n;
    }
    // #1 : 깊은 복사
    A& operator=(const A& other) {
      delete[] this->data;
      
      int* temp = new int[other.n];

      for (size_t i = 0; i < other.n; i++)
        temp[i] = other.data[i];

      this->data = temp;
      this->n = other.n;

      return *this;
    }

    // #2 : 얕은 복사
    A& operator=(A&& other) {
      delete[] this->data;

      this->data = other.data;
      this->n = other.n;

      other.data = nullptr;

      return *this;
    }
}
```

이 코드는 설명을 위해 아주 간결하고 문법적으로 생략된 부분이 많으므로 참고 바란다.

<br />

이 코드는 대입연산자를 깊은 복사와 얕은 복사로 오버로딩해놓은 구조이다. prvalue를 설명해야 하는데 왜 갑자기 깊은 복사와 얕은 복사가 나온 것일까? 답은 바로 prvalue를 대입연산자를 통해 복사를 수행할 때 불필요한 행위를 줄이기 위해 만들어 진 것이다. 위 코드 상의 얕은 복사가 아닌, 논리적으로 얕은 복사만 존재한다고 가정하고, 아래의 예시를 봐보자.

```cpp
A a(5);
A b(10);

a = b;
```

a를 b에 복사가 이루어지면 a의 data는 b의 data를 가리키고 있는 얕은 복사가 이루어진다. 이때, a가 소멸되면서 b의 data를 해제시켜 버렸다고 해보자. 그럼 b가 소멸될 때 double free가 발생하면서 문제가 발생한다. 이래서 깊은 복사를 꼭 사용해야 하는 것이다. 

<br />

그럼 왜 깊은 복사를 꼭 사용해야 하는 상황이 벌어졌을까? 이는 b가 프로그래머의 특정한 목적으로 생성된 아주 중요한 lvalue이기 때문이다. 아주 중요하다는 표현은 컨셉을 잡기 위한 이해를 목적으로 한 표현이다. 다시 말해, prvalue 처럼 스택 변수 a에 10을 넣기 위한 단순한 값이 아니라는 것이다.

<br />

그럼 깊은 복사만 존재한다고 가정하고, 아래 예시를 다시 봐보자.

```cpp
A a(5);

a = A(1000);
```

깊은 복사가 이루어진다고 했을 때, 반복문은 1000번 반복될 것이고 시간 복잡도는 `O(N)` 일 것이다. `A(1000);` 이라는 값을 깊은 복사를 통해 `A(1000)` 을 보호할 필요가 있을까? 여기서 prvalue 참조가 탄생하게 된 원인인 것이다. 함수 오버로딩을 통해 매개변수를 구별하고자 prvalue 참조를 생성한 것이다.

<br />

이제 아까 코드를 다시 봐보자.

```cpp
// #1 : 깊은 복사
    A& operator=(const A& other) {
      delete[] this->data;
      
      int* temp = new int[other.n];

      for (size_t i = 0; i < other.n; i++)
        temp[i] = other.data[i];

      this->data = temp;
      this->n = other.n;

      return *this;
    }

    // #2 : 얕은 복사
    A& operator=(A&& other) {
      delete[] this->data;

      this->data = other.data;
      this->n = other.n;

      other.data = nullptr;

      return *this;
    }
```

lvalue와 prvalue는 함수의 오버로딩을 통하여 효율적으로 동작되도록 클래스를 구현할 수 있는 것이다.

<br />

더 엄밀하게 구별하면 #1은 복사이고, #2는 이동이라고 표현한다.

<br />

#### const A& other 도 prvalue에 속할 수 있지 않냐는 것에 대한 답변

우선, 결론적으로 말하자면 해당 질문에 대한 답은 O이다. 하지만, C++ 함수 오버로딩 우선순위에 따라 prvalue가 들어오게 되면 얕은 복사로 빠지게 된다.

<br />

### xvalue의 설명

그럼, xvalue는 도대체 무엇일까? 이것에 대한 의문을 해결하기 위해 아래 코드를 살펴보자.

```
int&& prv_r = 10;
```

`prv_r`이라는 변수는 `prvalue`인 `10`으로 초기화된 임시 객체를 참조하는 rvalue 참조 변수이다. 그럼 여기서 하나 물어보겠다. `prv_r`이라는 표현식은 `rvalue`인가, `lvalue`인가?

<br />

답은 `lvalue`이다.

<br />

`prv_r`의 선언된 자료형은 `int&&`이지만, `prv_r`이라는 이름을 표현식으로 사용하면 `lvalue`로 취급된다.

따라서 rvalue를 함수의 참조 매개변수로 전달받더라도, 함수 내부에서 해당 매개변수의 이름을 그대로 사용하면 최초 인자의 rvalue 성질을 유지할 수 없는 문제가 발생한다.

<br />

예를 들어, 여러 인자를 받아 배열을 생성하는 함수를 구현한다고 가정해 보자. rvalue로 전달받은 객체의 자원을 배열의 원소로 이동시키고 싶지만, 매개변수의 이름을 그대로 사용하면 lvalue로 취급되어 이동 대신 복사가 발생할 수 있다.

<br />

그렇다면 기존 객체를 그대로 나타내면서도 해당 표현식을 다시 rvalue로 취급하도록 만들 수는 없을까?

이때 등장하는 개념이 바로 xvalue(eXpiring value)이다.

```
static_cast<int&&>(prv_r);
```

위 코드는 새로운 객체를 생성하거나 기존 객체를 복사하지 않는다. 기존 객체를 그대로 나타내면서 표현식의 값 범주를 lvalue에서 xvalue로 변경한다.

xvalue는 rvalue에 속하므로 rvalue 참조 매개변수에 바인딩될 수 있다. 이를 통해 기존 객체가 소유한 자원을 복사하는 대신 이동시킬 수 있는 것이다.

<br />

## 참조 캐스팅

위에서 `static_cast<int&&>`를 보았다. 이는 참조 캐스팅을 의미한다. 이를 좀 더 명시적으로 표현할 수 있도록 해주는 `std::forward` 함수템플릿을 소개한다.

### std::forward

std::forward는 원하는 자료형을 넣으면 넘겨받는 매개변수를 전부 참조 캐스팅을 해준다. 로직은 아래 코드와 같다.

```cpp
#include <type_traits>

template<typename T>
T&& forward(std::remove_reference_t<T>& arg) {
    return static_cast<T&&>(arg);
}
```

여기서 std::remove_reference_t는 참조 &, && 를 제거한 자료형을 얻을 수 있도록 해주는 것이다.
