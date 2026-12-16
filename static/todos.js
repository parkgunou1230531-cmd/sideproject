// 투두 화면을 JavaScript로 그리기 (J2: 목록 보여 주기)

// 1. 화면에서 이름표(id)로 상자 찾아 두기
const list = document.querySelector("#todo-list");
const remaining = document.querySelector("#remaining");
const listError = document.querySelector("#list-error");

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
  remaining.textContent = "-";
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
    checkbox.addEventListener("change", () => {
      checkbox.disabled = true;        // 저장하는 동안 잠금 (연타 방지)
      sendChange("PATCH", "/api/todos/" + todo.id, { is_done: checkbox.checked });
    });

    const text = document.createElement("span");
    text.className = "todo-text";
    text.textContent = todo.content;

    const deleteButton = document.createElement("button");
    deleteButton.textContent = "삭제";
    deleteButton.className = "danger";
    deleteButton.addEventListener("click", () => {
      if (!confirm("삭제할까요?")) return;
      deleteButton.disabled = true;    // 두 번 눌리지 않게
      sendChange("DELETE", "/api/todos/" + todo.id);
    });

    li.append(checkbox, text, deleteButton);
    list.append(li);
  }
}

// 4. 체크·삭제 내용을 서버에 보내기 (J4)
async function sendChange(method, url, body) {
  listError.textContent = "";
  try {
    const res = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.status === 401) {
      location.href = "/login";
      return;
    }
    if (!res.ok) {                     // 404(이미 지워짐), 409(중복) 등 → 서버 메시지
      const data = await res.json();
      listError.textContent = data.error;
    }
  } catch (err) {
    listError.textContent = "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }
  await loadTodos();                   // 성공이든 실패든 서버 기준으로 다시 그리기
}

// 5. 할 일 추가하기 (J3)
const addForm = document.querySelector("#add-form");
const addInput = document.querySelector("#add-input");
const addError = document.querySelector("#add-error");
const addButton = addForm.querySelector("button");

addForm.addEventListener("submit", async (event) => {
  event.preventDefault();              // 폼이 페이지를 새로고침하지 못하게 막기
  if (addButton.disabled) return;      // 아직 저장 중이면 또 보내지 않기 (연타 방지)

  const content = addInput.value.trim();
  if (content === "") {
    addError.textContent = "할 일을 입력해 주세요.";
    return;
  }

  addButton.disabled = true;           // 대답이 올 때까지 버튼 잠금
  try {
    const res = await fetch("/api/todos", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: content }),
    });
    if (res.status === 401) {
      location.href = "/login";
      return;
    }
    const data = await res.json();
    if (!res.ok) {                     // 400(빈칸·길이), 409(중복) → 서버가 준 메시지
      addError.textContent = data.error;
      return;
    }
    if (addInput.value.trim() === content) {
      addInput.value = "";             // 성공: 입력칸 비우고 (기다리는 동안 새로 쓴 글은 지키기)
    }
    addError.textContent = "";         //       에러 문구 지우고
    listError.textContent = "";
    await loadTodos();                 //       목록 다시 그리기
  } catch (err) {
    addError.textContent = "추가하지 못했어요. 잠시 후 다시 시도해 주세요.";
  } finally {
    addButton.disabled = false;        // 성공이든 실패든 버튼 다시 풀기
    addInput.focus();                  // 바로 이어서 입력할 수 있게
  }
});

// 6. 페이지가 열리면 바로 실행
loadTodos();