// 로그인이 안 됐을 때 보여 주는 화면 (할 일 · 챗봇이 같이 씀)
import { LOGIN_URL } from './api.js'

// props: title = 화면 제목 (예: '할 일 목록', '챗봇')
export default function LoginNeeded({ title }) {
  // 배포(Cloudflare)에서는 로그인한 뒤 지금 보던 화면으로 돌아오게 ?next=/app/... 붙이기
  // 내 컴퓨터에서는 Flask(5050)와 React(5173) 주소가 달라서 돌아올 수 없음 → 로그인 뒤 직접 새로고침
  const loginUrl = import.meta.env.DEV
    ? LOGIN_URL
    : `${LOGIN_URL}?next=${encodeURIComponent(location.pathname)}`
  return (
    <main>
      <h1>{title}</h1>
      <p>로그인이 필요합니다. <a href={loginUrl}>로그인하러 가기</a></p>
      {import.meta.env.DEV && <p className="hint">로그인한 뒤 이 화면을 새로고침하세요.</p>}
      {/* 127.0.0.1:5050에서 로그인하면 다른 주소로 쳐서 출입증이 안 넘어옴 (실험으로 확인)
          내 컴퓨터에서만 생기는 문제라 배포 화면에서는 안 보여 줌 */}
      {import.meta.env.DEV && (
        <p className="hint">※ 주소창이 127.0.0.1이 아니라 localhost인 곳에서 로그인해야 해요.</p>
      )}
    </main>
  )
}