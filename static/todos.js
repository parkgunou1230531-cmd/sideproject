// 투두 화면을 JavaScript로 그리기

// 1. 화면에서 이름표(id)로 상자 찾아 두기
const list = document.querySelector("#todo-list");
const remaining = document.querySelector("#remaining");
const doneCount = document.querySelector("#done-count");
const totalCount = document.querySelector("#total-count");
const listError = document.querySelector("#list-error");
const filterLinks = document.querySelectorAll("#filters a");

// 2. 필터: 주소의 ?filter= 값 읽기 (이상한 값이면 '전체')
const FILTERS = ["all", "active", "done"];

function getFilter() {
  const value = new URLSearchParams(location.search).get("filter");
  return FILTERS.includes(value) ? value : "all";
}

// 필터 바꾸기: 새로고침 없이 주소만 바꾸고 목록 다시 그리기
function setFilter(filter) {
  history.pushState(null, "", "/todos?filter=" + filter);
  loadTodos();
}

for (const link of filterLinks) {
  link.addEventListener("click", (event) => {
    event.preventDefault();            // 링크로 페이지 이동하지 않게 막기
    setFilter(link.dataset.filter);
  });
}

// 브라우저 '뒤로 가기'를 누르면 그 주소의 필터로 다시 그리기
window.addEventListener("popstate", loadTodos);

// 3. 서버에서 할 일 목록 받아 오기
async function loadTodos() {
  const filter = getFilter();
  for (const link of filterLinks) {    // 지금 필터 버튼만 하늘색으로 (실패해도 맞게)
    link.classList.toggle("active", link.dataset.filter === filter);
  }
  try {
    const res = await fetch("/api/todos?filter=" + filter);
    if (res.status === 401) {          // 로그인이 풀렸으면
      location.href = "/login";        // 로그인 화면으로 보내기
      return;
    }
    if (!res.ok) {                     // 그 밖의 서버 에러 (500 등)
      showError();
      return;
    }
    const data = await res.json();
    render(data, filter);
  } catch (err) {                      // 서버가 꺼졌거나 인터넷이 끊김
    showError();
  }
}

// 실패했을 때 화면에 알려 주기
function showError() {
  remaining.textContent = "-";
  doneCount.textContent = "-";
  totalCount.textContent = "-";
  list.innerHTML = "<li>목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.</li>";
}

// 목록이 비었을 때 문구: '아예 없음'과 '이 필터에만 없음'을 구분
const EMPTY_MESSAGES = {
  all: "아직 할 일이 없습니다. 위에 입력해서 추가해 보세요!",
  active: "진행 중인 할 일이 없습니다. 모두 끝냈어요! 🎉",
  done: "완료한 할 일이 없습니다.",
};

// 4. 받은 목록을 화면에 그리기
function render(data, filter) {
  remaining.textContent = data.remaining;
  doneCount.textContent = data.done;
  totalCount.textContent = data.total;

  list.innerHTML = "";
  if (data.todos.length === 0) {
    const li = document.createElement("li");
    li.textContent = data.total === 0 ? EMPTY_MESSAGES.all : EMPTY_MESSAGES[filter];
    list.append(li);
    return;
  }

  for (const todo of data.todos) {
    list.append(makeItem(todo));
  }
}

// 할 일 한 줄 만들기: [체크] 내용 [수정] [삭제]
function makeItem(todo) {
  const li = document.createElement("li");
  if (todo.is_done) li.classList.add("done");

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.checked = todo.is_done;
  checkbox.addEventListener("change", async () => {
    checkbox.disabled = true;          // 저장하는 동안 잠금 (연타 방지)
    await sendChange("PATCH", "/api/todos/" + todo.id, { is_done: checkbox.checked });
    loadTodos();                       // 성공이든 실패든 서버 기준으로 다시 그리기
  });

  const text = document.createElement("span");
  text.className = "todo-text";
  text.textContent = todo.content;

  const editButton = document.createElement("button");
  editButton.textContent = "수정";
  editButton.addEventListener("click", () => startEdit(li, todo));

  const deleteButton = document.createElement("button");
  deleteButton.textContent = "삭제";
  deleteButton.className = "danger";
  deleteButton.addEventListener("click", async () => {
    if (!confirm("삭제할까요?")) return;
    deleteButton.disabled = true;      // 두 번 눌리지 않게
    await sendChange("DELETE", "/api/todos/" + todo.id);
    loadTodos();
  });

  li.append(checkbox, text, editButton, deleteButton);
  return li;
}

// 5. 수정: 줄 내용을 [입력칸] [저장] [취소]로 바꾸기
function startEdit(li, todo) {
  const form = document.createElement("form");
  form.className = "todo-edit";

  const input = document.createElement("input");
  input.type = "text";
  input.value = todo.content;
  input.maxLength = 200;

  const saveButton = document.createElement("button");
  saveButton.textContent = "저장";

  const cancelButton = document.createElement("button");
  cancelButton.type = "button";        // 이 버튼은 폼을 제출하지 않게
  cancelButton.textContent = "취소";
  cancelButton.className = "secondary";
  cancelButton.addEventListener("click", () => {
    listError.textContent = "";
    loadTodos();                       // 다시 그리면 수정 칸이 원래대로 돌아감
  });

  input.addEventListener("keydown", (event) => {
    if (event.key === "Escape") cancelButton.click();   // Esc = 취소
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (saveButton.disabled) return;   // 저장 중이면 또 보내지 않기

    const content = input.value.trim();
    if (content === "") {              // 멘토님 버그 3번: 빈칸이면 이유를 알려 주기
      listError.textContent = "할 일을 입력해 주세요.";
      input.focus();
      return;
    }

    saveButton.disabled = true;
    const ok = await sendChange("PATCH", "/api/todos/" + todo.id, { content: content });
    if (ok) {
      loadTodos();                     // 성공: 원래 모양으로 (필터는 그대로)
    } else {
      saveButton.disabled = false;     // 실패: 수정 칸과 쓴 글은 그대로 두기
      input.focus();
    }
  });

  form.append(input, saveButton, cancelButton);
  li.replaceChildren(form);            // 줄 안의 내용을 수정 폼으로 갈아 끼우기
  input.focus();
}

// 6. 바뀐 내용을 서버에 보내기 (체크·삭제·수정이 같이 씀). 성공하면 true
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
      return false;
    }
    if (res.ok) return true;
    const data = await res.json();     // 400(빈칸), 404(이미 지워짐), 409(중복) → 서버 메시지
    listError.textContent = data.error;
  } catch (err) {
    listError.textContent = "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
  }
  return false;
}

// 7. 할 일 추가하기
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
    addError.textContent = "";
    listError.textContent = "";
    if (getFilter() === "done") {      // 완료 목록에선 새 할 일이 안 보이니 '전체'로
      history.pushState(null, "", "/todos?filter=all");
    }
    await loadTodos();
  } catch (err) {
    addError.textContent = "추가하지 못했어요. 잠시 후 다시 시도해 주세요.";
  } finally {
    addButton.disabled = false;        // 성공이든 실패든 버튼 다시 풀기
    addInput.focus();                  // 바로 이어서 입력할 수 있게
  }
});

// 8. 페이지가 열리면 바로 실행
loadTodos();