// R3-1: 할 일 추가 · 체크 · 삭제 (Flask의 /api/todos 사용)
import { useEffect, useRef, useState } from 'react'

// 로그인은 아직 Flask 화면에서 함 (React와 같은 localhost라 출입증이 같이 쓰임)
const LOGIN_URL = 'http://localhost:5050/login'
const SAVE_FAILED = '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'
const MAX_LENGTH = 200   // 서버(Python)와 같은 기준: 이모지도 1글자

// 서버에 JSON 보내고 { status, ok, data } 돌려받기 (추가·체크·삭제가 같이 씀)
async function send(method, url, body) {
  const response = await fetch(url, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  // 서버가 꺼져서 JSON이 아닌 답이 오면 빈 객체로 (아래에서 기본 안내 문구 사용)
  const data = await response.json().catch(() => ({}))
  return { status: response.status, ok: response.ok, data }
}

// ---------- 할 일 추가 폼 ----------
// props: 부모(App)가 넘겨준 값. onAdd = "추가는 이 함수로 해 줘"
function AddForm({ onAdd }) {
  const [text, setText] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(0)       // 지금 저장 중인 할 일 개수 (0이면 저장 중인 것 없음)
  const inputRef = useRef(null)                  // 입력칸을 직접 가리키는 손가락 (focus 하려고)

  async function handleSubmit(event) {
    event.preventDefault()
    const content = text.trim()
    if (content === '') {
      // 저장 중에 Enter를 한 번 더 누른 거면(입력칸은 이미 비었음) 조용히 무시
      if (saving === 0) setError('할 일을 입력해 주세요.')
      return
    }
    // [...content].length: 이모지 😀도 1글자로 셈 (content.length는 2로 셈)
    if ([...content].length > MAX_LENGTH) {
      setError(`할 일은 ${MAX_LENGTH}자까지 쓸 수 있어요.`)
      return
    }
    setError('')
    setSaving((n) => n + 1)
    setText('')                            // 바로 비우기 → 저장을 기다리는 동안 다음 할 일을 쓰고 바로 Enter 가능
    const message = await onAdd(content)   // 성공이면 '', 실패면 안내 문구
    setSaving((n) => n - 1)
    if (message !== '') {
      // 실패: 안내 문구 + 쓴 글 돌려놓기 (그사이 새로 쓴 글이 있으면 그걸 지키기)
      // (성공했을 때는 안내 문구를 건드리지 않음 → 동시에 보낸 다른 할 일의 실패 문구가 안 지워짐)
      setError(message)
      setText((current) => (current === '' ? content : current))
    }
    inputRef.current?.focus()              // 바로 이어서 입력할 수 있게 (?. = 화면에서 사라졌으면 건너뛰기)
  }

  return (
    <form className="add-form" onSubmit={handleSubmit}>
      <input
        ref={inputRef}
        value={text}
        onChange={(event) => setText(event.target.value)}
        placeholder="할 일을 입력하세요"
      />
      <button type="submit">추가</button>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

// ---------- 할 일 한 줄 ----------
function TodoItem({ todo, onToggle, onDelete }) {
  const [busy, setBusy] = useState(false)   // 이 줄만의 "저장 중" 표시 (다른 줄은 그대로 누를 수 있음)

  async function run(action) {
    setBusy(true)
    await action(todo)
    setBusy(false)
  }

  function handleDelete() {
    if (!confirm('삭제할까요?')) return
    run(onDelete)
  }

  return (
    <li className={todo.is_done ? 'done' : ''}>
      {/* checked를 state(todo.is_done)에 묶음 → 서버가 성공해야만 체크 모양이 바뀜 */}
      {/* aria-label: 화면 읽기 프로그램이 "운동하기 완료"처럼 어떤 할 일인지 읽어 줌 */}
      <input
        type="checkbox"
        aria-label={`${todo.content} 완료`}
        checked={todo.is_done}
        disabled={busy}
        onChange={() => run(onToggle)}
      />
      <span className="todo-text">{todo.content}</span>
      <button className="danger" aria-label={`${todo.content} 삭제`} disabled={busy} onClick={handleDelete}>
        삭제
      </button>
    </li>
  )
}

// ---------- 화면 전체 ----------
export default function App() {
  const [todos, setTodos] = useState([])
  const [status, setStatus] = useState('loading')   // loading / ok / login / error
  const [listError, setListError] = useState('')

  // 개수는 state로 따로 안 두고 todos에서 바로 계산 (항상 목록과 딱 맞음)
  const done = todos.filter((todo) => todo.is_done).length
  const remaining = todos.length - done

  useEffect(() => {
    let ignore = false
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
        setStatus('ok')
      } catch (error) {
        if (ignore) return
        console.error(error)
        setStatus('error')
      }
    }
    loadTodos()
    return () => { ignore = true }
  }, [])

  // 추가: 성공하면 서버가 돌려준 새 할 일을 목록 끝에 붙이기
  async function addTodo(content) {
    try {
      const { status, ok, data } = await send('POST', '/api/todos', { content })
      if (status === 401) {
        setStatus('login')
        return ''
      }
      if (!ok) return data.error ?? '추가하지 못했어요. 잠시 후 다시 시도해 주세요.'   // 400, 409(중복)
      // 여러 개를 빨리 추가하면 답장 순서가 바뀔 수 있어서 id(만든 순서)로 다시 정렬
      setTodos((prev) => [...prev, data.todo].sort((a, b) => a.id - b.id))
      setListError('')
      return ''
    } catch {
      return '추가하지 못했어요. 잠시 후 다시 시도해 주세요.'
    }
  }

  // 체크: 성공하면 그 줄만 서버가 돌려준 값으로 바꾸기
  async function toggleTodo(todo) {
    setListError('')
    try {
      const { status, ok, data } = await send('PATCH', `/api/todos/${todo.id}`, { is_done: !todo.is_done })
      if (status === 401) {
        setStatus('login')
        return
      }
      if (status === 404) {                 // 다른 창에서 이미 지운 할 일
        setListError(data.error ?? SAVE_FAILED)
        setTodos((prev) => prev.filter((t) => t.id !== todo.id))
        return
      }
      if (!ok) {                            // 409: 체크를 풀면 진행 중인 같은 할 일과 겹칠 때
        setListError(data.error ?? SAVE_FAILED)
        return
      }
      setTodos((prev) => prev.map((t) => (t.id === todo.id ? data.todo : t)))
    } catch {
      setListError(SAVE_FAILED)
    }
  }

  // 삭제: 성공하면(또는 이미 없으면) 목록에서 빼기
  async function deleteTodo(todo) {
    setListError('')
    try {
      const { status, ok, data } = await send('DELETE', `/api/todos/${todo.id}`)
      if (status === 401) {
        setStatus('login')
        return
      }
      if (!ok && status !== 404) {
        setListError(data.error ?? SAVE_FAILED)
        return
      }
      setTodos((prev) => prev.filter((t) => t.id !== todo.id))
    } catch {
      setListError(SAVE_FAILED)
    }
  }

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
      <AddForm onAdd={addTodo} />
      <p>남은 할 일 {remaining}개 · 완료 {done}개 · 전체 {todos.length}개</p>
      {listError && <p className="error">{listError}</p>}
      {todos.length === 0 ? (
        <p className="hint">아직 할 일이 없습니다. 위에 입력해서 추가해 보세요!</p>
      ) : (
        <ul className="todo-list">
          {todos.map((todo) => (
            <TodoItem key={todo.id} todo={todo} onToggle={toggleTodo} onDelete={deleteTodo} />
          ))}
        </ul>
      )}
    </main>
  )
}