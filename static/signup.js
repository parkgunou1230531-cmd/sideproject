// 회원가입: 입력하는 즉시 형식 검사 (진짜 검사는 서버가 한 번 더 함)

// 1. 칸마다 검사 규칙: 문제가 있으면 에러 문구, 괜찮으면 "" (서버 app.py와 같은 규칙)
const RULES = {
  username: (value) =>
    /^[A-Za-z0-9]{4,20}$/.test(value) ? "" : "아이디는 영문/숫자 4~20자로 입력해 주세요.",

  password: (value) =>
    charCount(value) >= 8 && /[A-Za-z]/.test(value) && /[0-9]/.test(value)
      ? "" : "비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다.",

  password_confirm: (value) =>
    value === form.password.value ? "" : "비밀번호가 일치하지 않습니다.",

  nickname: (value) => {
    const length = charCount(value.trim());      // 서버처럼 앞뒤 공백은 빼고 세기
    return length >= 2 && length <= 10 ? "" : "닉네임은 2~10자로 입력해 주세요.";
  },
};

// 글자 수 세기: 이모지(😀)도 1글자로 (파이썬 len과 같게)
function charCount(text) {
  return [...text].length;
}

// 2. 화면에서 찾아 두기
const form = document.querySelector("#signup-form");
const submitButton = form.querySelector("button");

// 한 칸을 검사해서 칸 아래 문구 바꾸기. 통과하면 true
function check(name) {
  const message = RULES[name](form[name].value);
  document.querySelector("#" + name + "-error").textContent = message;
  form[name].classList.toggle("invalid", message !== "");   // 틀린 칸은 빨간 테두리
  return message === "";
}

// 3. 언제 검사할까
const touched = new Set();   // 한 번이라도 칸을 떠난 적 있는 칸들

for (const name of Object.keys(RULES)) {
  // 칸을 떠날 때(다른 칸 클릭, Tab): 비어 있지 않으면 검사 시작
  form[name].addEventListener("blur", () => {
    if (form[name].value === "" && !touched.has(name)) return;   // 그냥 지나간 빈 칸은 혼내지 않기
    touched.add(name);
    check(name);
  });

  // 입력할 때: 이미 검사를 시작한 칸만 바로바로 다시 검사 (첫 글자부터 빨간 글씨 방지)
  form[name].addEventListener("input", () => {
    if (touched.has(name)) check(name);
    // 비밀번호를 고치면 '비밀번호 확인'도 다시 맞는지 봐야 함
    if (name === "password" && touched.has("password_confirm")) check("password_confirm");
  });
}

// 서버가 돌려보낸 에러 문구가 있는 칸은 처음부터 '검사 중'으로
for (const name of Object.keys(RULES)) {
  if (document.querySelector("#" + name + "-error").textContent.trim() !== "") {
    touched.add(name);
    form[name].classList.add("invalid");
  }
}

// 4. 가입하기를 누르면: 전부 검사해서 하나라도 틀리면 보내지 않기
form.addEventListener("submit", (event) => {
  let firstWrong = null;
  for (const name of Object.keys(RULES)) {
    touched.add(name);
    if (!check(name) && firstWrong === null) firstWrong = name;
  }

  if (firstWrong !== null) {
    event.preventDefault();          // 서버로 안 보냄
    form[firstWrong].focus();        // 첫 번째로 틀린 칸으로 커서 이동
    return;
  }

  if (submitButton.disabled) {       // 이미 보내는 중이면 두 번 보내지 않기
    event.preventDefault();
    return;
  }
  submitButton.disabled = true;      // 통과: 서버로 보내고 버튼 잠금 (연타 방지)
});

// 뒤로 가기로 이 화면에 돌아오면 잠긴 버튼 풀기 (브라우저가 화면을 그대로 기억해 둘 때)
window.addEventListener("pageshow", () => {
  submitButton.disabled = false;
});