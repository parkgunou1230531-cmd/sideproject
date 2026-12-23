// 글 화면의 좋아요 버튼 (S3)
// 처음 모양(♡/♥, 개수)은 Flask가 그려 주고, 누르면 서버에 보낸 뒤 바꿈

const likeButton = document.querySelector("#like-button");   // 로그인 안 했으면 없음(null)
const likeCount = document.querySelector("#like-count");
const likeError = document.querySelector("#like-error");

if (likeButton) {
  likeButton.addEventListener("click", async () => {
    const liked = likeButton.getAttribute("aria-pressed") === "true";   // 지금 눌러 둔 상태인지
    likeError.textContent = "";
    likeButton.disabled = true;        // 대답이 올 때까지 잠금 (연타 방지)
    try {
      const res = await fetch("/api/posts/" + likeButton.dataset.postId + "/like", {
        method: liked ? "DELETE" : "PUT",   // 눌러 뒀으면 취소, 아니면 좋아요
      });
      const data = await res.json();
      if (!res.ok) {                   // 401(로그인 풀림), 404(지워진 글) → 서버 메시지
        likeError.textContent = data.error;
        return;
      }
      showLike(data.liked, data.count);
    } catch (err) {                    // 서버가 꺼졌거나 인터넷이 끊김
      likeError.textContent = "저장하지 못했어요. 잠시 후 다시 시도해 주세요.";
    } finally {
      likeButton.disabled = false;     // 성공이든 실패든 버튼 다시 풀기
    }
  });
}

// 서버가 알려 준 대로 버튼 모양과 개수 바꾸기
function showLike(liked, count) {
  likeButton.setAttribute("aria-pressed", liked);   // 화면 읽기 프로그램에도 '눌림'을 알려 줌
  likeButton.className = liked ? "danger" : "secondary";
  likeButton.textContent = liked ? "♥ 좋아요 취소" : "♡ 좋아요";
  likeCount.textContent = count;
}
