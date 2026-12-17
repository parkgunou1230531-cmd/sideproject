// 챗봇 화면: 대화는 /api/chat으로 서버(DB)에 저장하고 불러오기

// 1. 화면에서 이름표(id)로 상자 찾아 두기
const chatBox = document.querySelector("#chat-box");
const chatEmpty = document.querySelector("#chat-empty");
const chatForm = document.querySelector("#chat-form");
const chatInput = document.querySelector("#chat-input");
const chatError = document.querySelector("#chat-error");
const chatCount = document.querySelector("#chat-count");
const chatSend = document.querySelector("#chat-send");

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
  return bubble;                              // 나중에 지울 수 있게 돌려주기 (임시 말풍선용)
}

// 3. 글자 수 표시 (500자를 넘으면 빨갛게)
// 보낼 때처럼 앞뒤 공백은 빼고 셈 (안 그러면 '504 / 500' 빨간색인데 보내지는 일이 생김)
function updateCount() {
  const count = charCount(chatInput.value.trim());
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

// 5. 처음 들어오면 지난 대화 불러오기
const RETRY_MESSAGE = "잠시 후 다시 시도해 주세요.";
let busy = false;                             // 불러오는 중·보내는 중이면 true (그동안 보내기 막기)

async function loadMessages() {
  // 불러오기가 끝나기 전에 보내면 새 메시지가 지난 대화보다 먼저 그려지고 두 번 보이는 버그가 있어서 막기
  busy = true;
  chatSend.disabled = true;
  try {
    const res = await fetch("/api/chat");
    if (res.status === 401) {                 // 로그인이 풀렸으면 로그인 화면으로
      location.href = "/login";
      return;
    }
    if (!res.ok) {                            // 서버는 켜져 있는데 실패 (500 등)
      chatError.textContent = "대화를 불러오지 못했어요. " + RETRY_MESSAGE;
      return;
    }
    const data = await res.json();
    for (const message of data.messages) {
      addMessage(message.role, message.content);
    }
  } catch (err) {                             // 서버가 꺼졌거나 인터넷이 끊김
    chatError.textContent = "대화를 불러오지 못했어요. " + RETRY_MESSAGE;
  } finally {                                 // 불러오기에 실패해도 새 메시지는 보낼 수 있게
    busy = false;
    chatSend.disabled = false;
  }
}

loadMessages();

// 6. 보내기
chatForm.addEventListener("submit", async (event) => {
  event.preventDefault();                     // 새로고침 막기
  if (busy) return;                           // 불러오는 중·보내는 중이면 Enter·버튼 연타 무시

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

  busy = true;
  chatSend.disabled = true;
  chatSend.textContent = "보내는 중…";
  chatError.textContent = "";                 // 지난번 실패 문구 지우기 (성공했는데 에러가 남아 있지 않게)

  // AI는 몇 초 걸리니까, 기다리는 동안 임시 말풍선 2개 (내 말은 흐리게 + 봇 '입력 중…')
  // 진짜 저장된 말풍선이 오면 임시 것은 지움
  const pendingUser = addMessage("user", text);
  pendingUser.classList.add("pending");
  const typing = addMessage("bot", "입력 중…");
  typing.classList.add("typing");
  chatInput.value = "";
  updateCount();
  let sent = false;                           // 저장까지 성공했는지

  try {
    const res = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content: text }),
    });
    if (res.status === 401) {
      location.href = "/login";
      return;
    }
    const data = await res.json().catch(() => ({}));   // JSON이 아닌 답이 와도 멈추지 않게
    if (!res.ok) {
      chatError.textContent = data.error || RETRY_MESSAGE;   // 서버가 준 문구, 없으면 기본 문구
      return;                                 // 실패: 아래 finally에서 임시 말풍선을 지우고 쓴 글을 되돌림
    }
    // 임시 말풍선을 지우고, 서버에 저장된 내 말 + 봇 답을 화면에 (저장에 성공한 것만 남김)
    pendingUser.remove();
    typing.remove();
    for (const message of data.messages) {
      addMessage(message.role, message.content);
    }
    sent = true;
  } catch (err) {
    chatError.textContent = RETRY_MESSAGE;
  } finally {                                 // 성공해도 실패해도 버튼 다시 풀기
    if (!sent) {
      // 실패: 임시 말풍선을 지우고, 쓴 글을 입력칸에 되돌려 놓기 (다시 보낼 수 있게)
      pendingUser.remove();
      typing.remove();
      if (chatInput.value === "") {
        chatInput.value = text;
        updateCount();
      }
    }
    busy = false;
    chatSend.disabled = false;
    chatSend.textContent = "보내기";
    chatInput.focus();
  }
});