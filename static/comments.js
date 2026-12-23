// 글 화면의 댓글: 목록 보이기 · 쓰기 · 지우기 (R5-6)
// 서버의 댓글 API(app.py의 R5-5)를 불러서 화면을 그림

// 1. 화면에서 상자 찾아 두기
const commentBox = document.querySelector("#comments");
const commentList = document.querySelector("#comment-list");
const commentCount = document.querySelector("#comment-count");
const commentError = document.querySelector("#comment-error");
const commentForm = document.querySelector("#comment-form");   // 로그인 안 했으면 없음(null)

const COMMENTS_URL = "/api/posts/" + commentBox.dataset.postId + "/comments";
const COMMENT_MAX = 500;               // 서버(app.py의 COMMENT_MAX_LENGTH)와 같게
const COMMENT_RETRY = "잠시 후 다시 시도해 주세요.";

// 2. 서버에서 댓글 목록 받아 와서 그리기
let lastLoad = 0;                      // 마지막 요청 번호 (늦게 온 옛날 답으로 덮어쓰지 않게)

async function loadComments() {
  const ticket = ++lastLoad;
  try {
    const res = await fetch(COMMENTS_URL);
    if (!res.ok) throw new Error("HTTP " + res.status);
    const data = await res.json();
    if (ticket === lastLoad) renderComments(data.comments);
  } catch (err) {
    if (ticket === lastLoad) commentError.textContent = "댓글을 불러오지 못했어요. 새로고침해 주세요.";
  }
}

function renderComments(comments) {
  commentCount.textContent = comments.length;
  if (comments.length === 0) {
    const li = document.createElement("li");
    li.textContent = "아직 댓글이 없습니다.";
    commentList.replaceChildren(li);
    return;
  }
  commentList.replaceChildren(...comments.map(makeComment));
}

// 댓글 하나 만들기: 닉네임 · 시간 [삭제] / 내용
function makeComment(comment) {
  const li = document.createElement("li");

  const head = document.createElement("div");
  head.className = "comment-head";
  const name = document.createElement("strong");
  name.textContent = comment.nickname;
  const time = document.createElement("span");
  time.className = "comment-time";
  time.textContent = comment.created_at;
  head.append(name, time);

  if (comment.mine) {                  // 내 댓글에만 삭제 버튼 (진짜 확인은 서버가 한 번 더 함)
    const deleteButton = document.createElement("button");
    deleteButton.type = "button";
    deleteButton.className = "comment-delete";
    deleteButton.textContent = "삭제";
    deleteButton.addEventListener("click", () => deleteComment(comment.id, deleteButton));
    head.append(deleteButton);
  }

  const text = document.createElement("div");
  text.className = "comment-text";
  text.textContent = comment.content;  // innerHTML이 아니라 textContent: 댓글에 쓴 <script>가 실행되지 않게

  li.append(head, text);
  return li;
}

// 3. 서버에 보내기 (쓰기·지우기가 같이 씀). 성공하면 true, 실패하면 이유를 보여 주고 false
async function sendComment(method, url, body) {
  commentError.textContent = "";
  try {
    const res = await fetch(url, {
      method: method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    if (res.ok) return true;
    if (res.status === 401) {
      // 로그인 화면으로 바로 보내면 쓴 글이 사라지니까 안내만
      commentError.textContent = "로그인이 풀렸어요. 쓴 글을 복사해 두고 다시 로그인해 주세요.";
      return false;
    }
    const data = await res.json();     // 400(빈칸·길이), 403(남의 댓글), 404(지워짐), 429(너무 빨리) → 서버 메시지
    commentError.textContent = data.error;
  } catch (err) {                      // 서버가 꺼졌거나 인터넷이 끊김
    commentError.textContent = "저장하지 못했어요. " + COMMENT_RETRY;
  }
  return false;
}

// 4. 지우기
async function deleteComment(id, button) {
  if (!confirm("댓글을 삭제할까요?")) return;
  button.disabled = true;              // 두 번 눌리지 않게
  await sendComment("DELETE", "/api/comments/" + id);
  await loadComments();                // 성공이든 실패든 서버 기준으로 다시 그리기
  button.disabled = false;             // 다시 그리기까지 실패했으면 버튼을 다시 쓸 수 있게
}

// 5. 쓰기 (로그인했을 때만 폼이 있음)
if (commentForm) {
  const input = commentForm.querySelector("textarea");
  const button = commentForm.querySelector("button");

  commentForm.addEventListener("submit", async (event) => {
    event.preventDefault();            // 폼이 페이지를 새로고침하지 못하게 막기
    if (button.disabled) return;       // 저장 중이면 또 보내지 않기

    const content = input.value.trim();
    if (content === "") {
      commentError.textContent = "댓글을 입력해 주세요.";
      input.focus();
      return;
    }
    const length = [...content].length;   // 이모지도 1글자로 (서버 파이썬 len()과 같게)
    if (length > COMMENT_MAX) {
      commentError.textContent = `댓글은 ${COMMENT_MAX}자까지 쓸 수 있어요. (지금 ${length}자)`;
      input.focus();
      return;
    }

    button.disabled = true;
    const ok = await sendComment("POST", COMMENTS_URL, { content: content });
    if (ok) {
      if (input.value.trim() === content) input.value = "";   // 기다리는 동안 새로 쓴 글은 지키기
      await loadComments();
    }
    button.disabled = false;
    input.focus();
  });
}

// 6. 페이지가 열리면 바로 실행
loadComments();
