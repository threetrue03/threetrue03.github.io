---
layout: post
type: note
title: push_back()과 emplace_back() 차이
description: push_back()과 emplace_back() 차이를 임시 객체 생성과 move Constuctor 관점에서 설명하겠다.
category: c-c
date: 2026-12-27 00:00:00 +0900
slug: push-back-과-emplace-back-차이
---

# push_back()과 emplace_back()

push_back()과 emplace_back은 vector에서 제공하는 원소 추가 함수이다. 제일 마지막에 원소를 추가할 수 있으며 원하는 위치에 원소를 추가하고 싶으면 insert()나 emplace()를 사용하면 된다. 이 글의 설명 간편을 위해 push_back()과 emplace_back()에 대해서만 설명하겠다.

## push_back()의 단점

push_back()의 단점은 vector에 원소를 추가할 때마다 버퍼의 공간이 부족하면 버퍼의 공간을 늘리는 오버헤드가 생긴다는 점이다. 추가로 push_back()은 넣고 싶은 원소를 직접 매개변수로 넘겨야 한다는 것이다. 이는 클래스 외부에서 생성되어 넘겨진다는 것을 의미한다. 이 때, 여러 오버헤드가 발생하게 되는데 이러한 오버헤드를 개선하기 위해 emplace_back()이 제작되었다.

## emplace_back()은 push_back()의 어떤 것을 개선하였나?

emplace_back()은 생성자의 인자만 넘겨 클래스 내부에서 해당 원소를 생성하여 삽입할 수 있다. 아래 코드를 봐보자.

```cpp
// Student Class가 있다고 가정해보자.
std::vector<Student> v1;
v1.reserve(4); // 4개의 Student 객체가 들어갈 수 있는 크기를 할당해놓는 함수

// rvalue
v1.push_back(Student(20));

//lvalue
Student s1(20);
v1.push_back(s1);

v1.emplace_back(20);
```

5번째 줄의 rvalue의 push_back() 함수는 외부에서 Student(20) 이라는 객체를 생성하여 넘긴다. 이는 rvalue이다.&#x20;

그리하여 임시 객체를 생성하는 첫 번째 오버헤드가 발생한다. 

이후, 해당 객체는 임시 객체이므로 move Constructor가 호출된다. 이는 두 번째 오버헤드이다.

<br />

8번째 줄의 lvalue의 push_back() 함수는 이미 해당 함수 밖에서 객체를 생성하였기 때문에 임시 객체는 생성되지 않는다.

하지만 두 번째 오버헤드인 copy Constructor가 호출된다는 점에서 단점이 존재한다고 볼 수 있다. 이는 외부에서 객체를 생성하여 넘기기 때문에 발생하는 오버헤드이다. 이를 해결하기 위해 emplace_back은 해당 객체를 생성하기 위한 인자만 넘겨 임시 객체를 생성하는 오버헤드를 방지하고, 내부에서 생성하여 Constructor의 호출의 오버헤드를 방지한다. 그럼 내부에서 생성한다는 것은 도대체 무슨 의미일까? 어차피 내부에서 생성해도 Constructor가 호출되어 vector에 연결시켜 주어야 한다는 것이 일반적인 사고 흐름인데, 도대체 어떻게 두번째 오버헤드를 해결해줄 수 있다고 하는 것일까?

### Constructor를 호출하지 않는 방법(두 번째 오버헤드 방지)

설명하기 앞서, 아래 emplace_back() 함수의 단순화된 소스코드를 봐보자.

```cpp
template<typename... Args>
void emplace_back(Args&&... args) {
    new (data + size) T(std::forward<Args>(args)...);
    size++;
}
```

내부적으로 생성한다는 것이 무엇일까에 대한 답은 3번째 줄의 코드를 보면 해소된다. 바로 Placement new를 사용하는 것이다. 우리가 일반적으로 사용하는 new는 원하는 크기만큼 새로운 메모리를 할당하여 시작 주소를 반환받는 구조인데, Placement new는 이미 할당되어 있는 주소에 원하는 메모리에 원하는 값을 넣는 방식이다. 이러한 방식으로 일반 Constructor 호출을 유도한다.

그래서 copy나 move Constructor의 호출인 두 번째 오버헤드를 방지할 수 있는 것이다.
