// R4: 메뉴 바 + 주소에 따라 화면 바꾸기 (할 일 / 챗봇)
import { useEffect, useState } from 'react'
import { FLASK_URL } from './api.js'
import TodoPage from './TodoPage.jsx'
import ChatPage from './ChatPage.jsx'

// React 화면 주소 (vite.config.js의 base와 같게 /app 아래)
const TODO_PATH = '/app/'
const CHAT_PATH = '/app/chat'
const TITLES = { [TODO_PATH]: '할 일 목록', [CHAT_PATH]: '챗봇' }

// 주소 끝의 / 정리: '/app' → '/app/', '/app/chat/' → '/app/chat' (둘 다 같은 화면으로)
function cleanPath(pathname) {
  if (pathname === '/app') return TODO_PATH
  if (pathname.length > TODO_PATH.length && pathname.endsWith('/')) return pathname.slice(0, -1)
  return pathname
}

// 새로고침 없이 주소 바꾸기 + "주소가 바뀌었어요" 알리기
// (알림을 받은 App은 화면을, 할 일 화면은 필터를 새 주소에 맞춤 → 뒤로 가기와 같은 길)
function navigate(to) {
  if (location.pathname + location.search === to) return   // 지금 주소와 같으면 기록 안 쌓기
  history.pushState(null, '', to)
  window.dispatchEvent(new PopStateEvent('popstate'))
}

// React 안의 화면으로 가는 링크 (새로고침 없이)
function NavLink({ to, children }) {
  function handleClick(event) {
    // Cmd·Ctrl·Shift + 클릭(새 탭·새 창)은 브라우저에 맡기기
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return
    event.preventDefault()   // 진짜로 페이지를 다시 불러오지 않게
    navigate(to)
  }
  return <a href={to} onClick={handleClick}>{children}</a>
}

export default function App() {
  const [path, setPath] = useState(cleanPath(location.pathname))

  // 뒤로 가기 · navigate()로 주소가 바뀌면 화면도 바꾸기
  useEffect(() => {
    function handlePopState() {
      setPath(cleanPath(location.pathname))
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  // 브라우저 탭 제목
  useEffect(() => {
    document.title = `${TITLES[path] ?? '페이지 없음'} | 사이드 프로젝트`
  }, [path])

  let page
  if (path === TODO_PATH) page = <TodoPage />
  else if (path === CHAT_PATH) page = <ChatPage />
  else {
    page = (
      <main>
        <h1>페이지 없음</h1>
        <p>찾는 페이지가 없어요. 주소가 맞는지 확인해 주세요.</p>
      </main>
    )
  }

  return (
    <>
      {/* 메뉴 바: 홈·게시판·로그아웃은 아직 Flask 화면, 투두·챗봇은 React 화면 */}
      <nav>
        <a href={`${FLASK_URL}/`}>홈</a> |
        <a href={`${FLASK_URL}/posts`}>게시판</a> |
        <NavLink to={TODO_PATH}>투두</NavLink> |
        <NavLink to={CHAT_PATH}>챗봇</NavLink> |
        {/* 로그아웃은 POST로 (다른 사이트가 링크로 몰래 로그아웃시키지 못하게, Flask와 같은 방식) */}
        <form method="post" action={`${FLASK_URL}/logout`} className="nav-form">
          <button type="submit" className="nav-link">로그아웃</button>
        </form>
      </nav>
      {page}
    </>
  )
}