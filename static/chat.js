// 챗봇 화면 (C2: 화면만. 서버 저장과 봇 답장은 C3에서 연결)

// 1. 화면에서 이름표(id)로 상자 찾아 두기
const chatBox = document.querySelector("#chat-box");
const chatEmpty = document.querySelector("#chat-empty");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const chatError = document.querySelector("#chat-error");
const chatCount = document.querySelector("#chat-count");

const MAX_LENGTH = 500;

// 글자 수: 이모지(😀)도 1글자로 (서버 파이썬 len()과 같게)
function charCount(text) {
  return [...text].length;
}

// 2. 말풍선 하나 그리기 (role: "user"는 오른쪽, "bot"은 왼쪽)
function addMessage(role, text) {
  chatEmpty.hidden = true;                    // 첫 메시지가 생기면 안내 문구 숨기기

  const bubble = document.createElement("div");
  bubble.className = "chat-msg " + role;
  bubble.textContent = text;                  // textContent: <b> 같은 태그도 글자로만 (XSS 방지)
  chatBox.append(bubble);

  chatBox.scrollTop = chatBox.scrollHeight;   // 새 메시지가 보이게 맨 아래로 스크롤
}

// 3. 글자 수 표시 (500자를 넘으면 빨갛게)
function updateCount() {
  const count = charCount(chatInput.value);
  chatCount.textContent = count + " / " + MAX_LENGTH;
  chatCount.classList.toggle("over", count > MAX_LENGTH);
}

chatInput.addEventListener("input", () => {
  updateCount();
  chatError.textContent = "";                 // 다시 쓰기 시작하면 에러 문구 지우기
});

// 4. Enter로 보내기, Shift + Enter는 줄바꿈
chatInput.addEventListener("keydown", (event) => {
  // 한글을 조합하는 중(예: '안'을 쓰는 중)에 누른 Enter는 무시
  // (안 막으면 마지막 글자가 한 번 더 보내지는 버그가 생김)
  // isComposing: 조합 중인지, keyCode 229: 사파리에서 조합 중일 때 오는 값
  if (event.isComposing || event.keyCode === 229) return;

  if (event.key === "Enter" && !event.shiftKey) {
    event.preventDefault();                   // 줄바꿈 대신
    chatForm.requestSubmit();                 // 보내기 버튼을 누른 것처럼
  }
});

// 5. 보내기
chatForm.addEventListener("submit", (event) => {
  event.preventDefault();                     // 새로고침 막기

  const text = chatInput.value.trim();        // 앞뒤 공백·줄바꿈 빼기
  if (text === "") {
    chatError.textContent = "메시지를 입력해 주세요.";
    chatInput.focus();
    return;
  }
  if (charCount(text) > MAX_LENGTH) {
    chatError.textContent = "메시지는 500자까지 보낼 수 있어요.";
    chatInput.focus();
    return;
  }

  addMessage("user", text);
  chatInput.value = "";
  updateCount();
  chatInput.focus();

  // C3에서 서버에 저장하고 진짜 답장을 받을 자리 (지금은 임시 답장)
  addMessage("bot", "아직 연결 전이에요. 곧 대답할 수 있게 될 거예요!");
});