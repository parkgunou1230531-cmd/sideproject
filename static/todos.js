// 투두 화면을 JavaScript로 그리기 (J2: 목록 보여 주기)

// 1. 화면에서 이름표(id)로 상자 찾아 두기
const list = document.querySelector("#todo-list");
const remaining = document.querySelector("#remaining");

// 2. 서버에서 할 일 목록 받아 오기
async function loadTodos() {
  try {
    const res = await fetch("/api/todos" + location.search);
    if (res.status === 401) {          // 로그인이 풀렸으면
      location.href = "/login";        // 로그인 화면으로 보내기
      return;
    }
    if (!res.ok) {                     // 그 밖의 서버 에러 (500 등)
      showError();
      return;
    }
    const data = await res.json();
    render(data.todos, data.remaining);
  } catch (err) {                      // 서버가 꺼졌거나 인터넷이 끊김
    showError();
  }
}

// 실패했을 때 화면에 알려 주기
function showError() {
  list.innerHTML = "<li>목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</li>";
}

// 3. 받은 목록을 화면에 그리기
function render(todos, count) {
  remaining.textContent = count;
  list.innerHTML = "";

  if (todos.length === 0) {
    list.innerHTML = "<li>아직 할 일이 없습니다. 위에 입력해서 추가해 보세요!</li>";
    return;
  }

  for (const todo of todos) {
    const li = document.createElement("li");
    if (todo.is_done) li.classList.add("done");

    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = todo.is_done;
    checkbox.disabled = true;          // 아직 저장 기능이 없어서 잠가 둠 (J4에서 풀기)

    const text = document.createElement("span");
    text.className = "todo-text";
    text.textContent = todo.content;

    li.append(checkbox, text);
    list.append(li);
  }
}

// 4. 페이지가 열리면 바로 실행
loadTodos();