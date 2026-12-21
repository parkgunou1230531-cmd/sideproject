// 여러 화면이 같이 쓰는 것: Flask 주소, 서버에 JSON 보내기

// 로그인·게시판은 아직 Flask 화면 (React와 같은 localhost라 출입증이 같이 쓰임)
export const FLASK_URL = 'http://localhost:5050'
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