// 여러 화면이 같이 쓰는 것: Flask 주소, 서버에 JSON 보내기

// 로그인·게시판은 아직 Flask 화면
// - 내 컴퓨터(npm run dev): Flask는 localhost:5050 (React와 같은 localhost라 출입증이 같이 쓰임)
// - 배포(Cloudflare): 같은 주소에서 Cloudflare가 Flask로 대신 전달하니까 앞부분 없이 '/login'처럼
export const FLASK_URL = import.meta.env.DEV ? 'http://localhost:5050' : ''
export const LOGIN_URL = `${FLASK_URL}/login`

// 서버에 JSON 보내고 { status, ok, data } 돌려받기
export async function send(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  // 서버가 꺼져서 JSON이 아닌 답이 오면 빈 객체로 (화면에서 기본 안내 문구 사용)
  const data = await response.json().catch(() => ({}))
  return { status: response.status, ok: response.ok, data }
}