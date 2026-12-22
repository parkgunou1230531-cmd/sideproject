// Cloudflare Worker: 들어온 요청을 주소에 따라 나눠 주기
// - /app, /app/...  → React 화면 (npm run build로 만든 dist 폴더의 파일)
// - 나머지 전부     → Render의 Flask 서버로 대신 전달 (로그인, 게시판, /api ...)
// 브라우저는 Cloudflare 주소 하나만 보니까 로그인 출입증(쿠키)이 그대로 붙음
// (내 컴퓨터에서 Vite가 /api를 Flask로 넘겨 주는 프록시와 같은 생각)

const FLASK_ORIGIN = 'https://sideproject-ro6g.onrender.com'

export default {
  async fetch(request, env) {
    const url = new URL(request.url)

    // http로 오면 https 주소로 보내기 (로그인 출입증은 https에서만 오가서, http에서는 조용히 로그인이 안 됨)
    // 내 컴퓨터 테스트(npx wrangler dev)는 http://localhost(또는 127.0.0.1)라서 빼기
    if (url.protocol === 'http:' && !['localhost', '127.0.0.1'].includes(url.hostname)) {
      url.protocol = 'https:'
      return Response.redirect(url.toString(), 301)   // 301 = 주소가 영구히 옮겨졌어요
    }

    if (url.pathname === '/app' || url.pathname.startsWith('/app/')) {
      // 빌드 결과(dist)에는 app 폴더가 없어서 앞의 /app을 떼고 찾기
      // 예: /app/assets/index.js → dist/assets/index.js
      //     /app/chat → 그런 파일 없음 → index.html (React가 주소를 보고 챗봇 화면을 그림)
      url.pathname = url.pathname.slice('/app'.length) || '/'
      return env.ASSETS.fetch(new Request(url, request))
    }

    // Flask로 전달: 주소 뒷부분(/login?next=..)은 그대로, 앞부분만 Render 주소로
    const target = new URL(url.pathname + url.search, FLASK_ORIGIN)
    const forward = new Request(target, request)
    // Flask에게 "Cloudflare를 거쳐 왔어요(같은 주소에 React 화면 /app이 있어요)"라고 알려 주기
    // → Flask 메뉴의 투두·챗봇 링크가 React 화면으로, 로그인 뒤에는 보던 React 화면으로
    forward.headers.set('X-React-App', '1')
    // redirect: 'manual' → Flask가 "다른 주소로 가세요"(302)라고 하면 따라가지 말고 브라우저에 그대로 전달
    return fetch(forward, { redirect: 'manual' })
  },
}
