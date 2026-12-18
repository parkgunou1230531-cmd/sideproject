// R2: Flask의 /api/todos에서 할 일 목록을 받아와 화면에 그리기 (보기만)
import { useEffect, useState } from 'react'

// 로그인은 아직 Flask 화면에서 함 (React와 같은 localhost라 출입증이 같이 쓰임)
const LOGIN_URL = 'http://localhost:5050/login'

export default function App() {
  const [todos, setTodos] = useState([])
  const [counts, setCounts] = useState({ remaining: 0, done: 0, total: 0 })
  // status: 'loading'(불러오는 중) → 'ok'(성공) / 'login'(로그인 필요) / 'error'(실패)
  const [status, setStatus] = useState('loading')

  // useEffect: 화면이 처음 나타났을 때 한 번 실행 (빈 배열 [] = 처음 한 번만)
  useEffect(() => {
    let ignore = false   // 화면이 사라졌으면 늦게 온 답장은 무시하기 위한 표시

    async function loadTodos() {
      try {
        const response = await fetch('/api/todos')
        if (ignore) return
        if (response.status === 401) {
          setStatus('login')
          return
        }
        if (!response.ok) throw new Error(`HTTP ${response.status}`)
        const data = await response.json()
        if (ignore) return
        setTodos(data.todos)
        setCounts({ remaining: data.remaining, done: data.done, total: data.total })
        setStatus('ok')
      } catch (error) {
        if (ignore) return
        console.error(error)
        setStatus('error')
      }
    }

    loadTodos()
    return () => { ignore = true }   // 정리 함수: 화면이 사라질 때 실행
  }, [])

  // 상태별로 다른 화면 (if 문으로 일찍 return)
  if (status === 'loading') {
    return <main><h1>할 일 목록</h1><p>불러오는 중…</p></main>
  }
  if (status === 'login') {
    return (
      <main>
        <h1>할 일 목록</h1>
        <p>로그인이 필요합니다. <a href={LOGIN_URL}>로그인하러 가기</a></p>
        <p className="hint">로그인한 뒤 이 화면을 새로고침하세요.</p>
        {/* 127.0.0.1:5050에서 로그인하면 다른 주소로 쳐서 출입증이 안 넘어옴 (실험으로 확인) */}
        <p className="hint">※ 주소창이 127.0.0.1이 아니라 localhost인 곳에서 로그인해야 해요.</p>
      </main>
    )
  }
  if (status === 'error') {
    return (
      <main>
        <h1>할 일 목록</h1>
        <p className="error">목록을 불러오지 못했습니다. Flask 서버(5050)가 켜져 있는지 확인하세요.</p>
      </main>
    )
  }

  return (
    <main>
      <h1>할 일 목록</h1>
      <p>남은 할 일 {counts.remaining}개 · 완료 {counts.done}개 · 전체 {counts.total}개</p>
      {todos.length === 0 ? (
        <p className="hint">아직 할 일이 없어요.</p>
      ) : (
        <ul className="todo-list">
          {/* key={todo.id}: DB의 id는 절대 겹치지 않아서 이름표로 딱 좋음 */}
          {todos.map((todo) => (
            <li key={todo.id} className={todo.is_done ? 'done' : ''}>
              {todo.is_done ? '✅ ' : '⬜ '}{todo.content}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}