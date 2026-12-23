// 글쓰기·글 수정 화면: 저장 버튼 연타 막기 (두 번 누르면 글이 2개 생기던 버그)

const postForm = document.querySelector("#post-form");
const saveButton = document.querySelector("#save-button");

postForm.addEventListener("submit", () => {
  saveButton.disabled = true;                 // 잠그기 → 두 번째 클릭과 Enter는 무시됨
  saveButton.textContent = "저장하는 중…";    // 눌렸다는 걸 알 수 있게
  setTimeout(unlock, 10000);                  // 10초가 지나도 이 화면이면 다시 누를 수 있게 (보내기를 멈춘 경우)
});

// 뒤로 가기로 이 화면에 돌아왔을 때 잠긴 채로 남지 않게
window.addEventListener("pageshow", unlock);

function unlock() {
  saveButton.disabled = false;
  saveButton.textContent = "저장";
}
