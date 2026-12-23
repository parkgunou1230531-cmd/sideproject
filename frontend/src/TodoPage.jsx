// 할 일 화면: 추가 · 체크 · 수정 · 삭제 · 완료 모두 삭제 · 필터 · 순서 바꾸기 (Flask의 /api/todos 사용)
// (R3까지 App.jsx에 있던 코드를 이 파일로 옮김)
import { useEffect, useRef, useState } from 'react'
import { send } from './api.js'
import LoginNeeded from './LoginNeeded.jsx'

const SAVE_FAILED = '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'
const MAX_LENGTH = 200   // 서버(Python)와 같은 기준: 이모지도 1글자

// 필터: 주소의 ?filter= 값 (이상한 값이면 '전체')
const FILTERS = [
  { value: 'all', label: '전체' },
  { value: 'active', label: '진행 중' },
  { value: 'done', label: '완료' },
]

function filterFromUrl() {
  const value = new URLSearchParams(location.search).get('filter')
  return FILTERS.some((f) => f.value === value) ? value : 'all'
}

// 목록이 비었을 때 문구: '아예 없음'과 '이 필터에만 없음'을 구분
const EMPTY_MESSAGES = {
  all: '아직 할 일이 없습니다. 위에 입력해서 추가해 보세요!',
  active: '진행 중인 할 일이 없습니다. 모두 끝냈어요! 🎉',
  done: '완료한 할 일이 없습니다.',
}

const MAX_DATE = '9999-12-31'   // 날짜 칸에서 연도를 4자리까지만 쓰게

// 오늘 날짜를 '2026-12-23' 모양으로 (날짜 칸의 값과 같은 모양이라 바로 비교할 수 있음)
function todayText() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')   // getMonth()는 0부터 시작 (12월 = 11)
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

// 마감일이 지났는지: 안 끝냈고, 마감일이 오늘보다 앞이면 true (오늘까지는 아직 안 지남)
function isOverdue(todo) {
  return !todo.is_done && todo.due_date !== null && todo.due_date < todayText()
}

// 마감일 옆에 붙이는 말 (색을 구분하기 어려운 사람도 알 수 있게 글자로도)
function dueNote(todo) {
  if (todo.is_done) return ''
  if (isOverdue(todo)) return ' · 지났어요'
  return todo.due_date === todayText() ? ' · 오늘까지' : ''
}

// ---------- 순서 계산 (S5) ----------
// ids에서 id를 빼서 targetId의 바로 아래(below = true) 또는 바로 위에 끼워 넣기
function moveId(ids, id, targetId, below) {
  const rest = ids.filter((i) => i !== id)
  rest.splice(rest.indexOf(targetId) + (below ? 1 : 0), 0, id)
  return rest
}

// 할 일들을 ids 순서로 늘어놓기 (ids에 없는 할 일은 맨 뒤)
function sortByIds(todos, ids) {
  const place = (todo) => (ids.includes(todo.id) ? ids.indexOf(todo.id) : ids.length)
  return [...todos].sort((a, b) => place(a) - place(b))
}

// 끌고 있는 줄이 어느 줄을 지나갔는지: 다른 줄의 '가운데'를 넘었을 때만 { targetId, below }, 아니면 null
function findTarget(list, id, y) {
  const rows = [...list.children]
  const from = rows.findIndex((row) => Number(row.dataset.id) === id)
  const middle = (row) => {
    const box = row.getBoundingClientRect()
    return box.top + box.height / 2
  }
  const above = rows.find((row, i) => i < from && y < middle(row))       // 위로: 지나간 줄 중 가장 위
  if (above) return { targetId: Number(above.dataset.id), below: false }
  const under = rows.findLast((row, i) => i > from && y > middle(row))   // 아래로: 지나간 줄 중 가장 아래
  if (under) return { targetId: Number(under.dataset.id), below: true }
  return null
}

// 할 일 글자 검사 (추가·수정이 같이 씀). 괜찮으면 '', 아니면 안내 문구
function checkContent(content) {
  if (content === '') return '할 일을 입력해 주세요.'
  // [...content].length: 이모지 😀도 1글자로 셈 (content.length는 2로 셈)
  if ([...content].length > MAX_LENGTH) return `할 일은 ${MAX_LENGTH}자까지 쓸 수 있어요.`
  return ''
}

// ---------- 할 일 추가 폼 ----------
// props: 부모(App)가 넘겨준 값. onAdd = "추가는 이 함수로 해 줘"
function AddForm({ onAdd }) {
  const [text, setText] = useState('')
  const [due, setDue] = useState('')             // 마감일 ('' = 없음, 아니면 '2026-12-24')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(0)       // 지금 저장 중인 할 일 개수 (0이면 저장 중인 것 없음)
  const inputRef = useRef(null)                  // 입력칸을 직접 가리키는 손가락 (focus 하려고)

  async function handleSubmit(event) {
    event.preventDefault()
    const content = text.trim()
    // 저장 중에 Enter를 한 번 더 누른 거면(입력칸은 이미 비었음) 조용히 무시
    if (content === '' && saving > 0) return
    const problem = checkContent(content)
    if (problem) {
      setError(problem)
      return
    }
    setError('')
    setSaving((n) => n + 1)
    setText('')                            // 바로 비우기 → 저장을 기다리는 동안 다음 할 일을 쓰고 바로 Enter 가능
    setDue('')
    const message = await onAdd(content, due)   // 성공이면 '', 실패면 안내 문구
    setSaving((n) => n - 1)
    if (message !== '') {
      // 실패: 안내 문구 + 쓴 글 돌려놓기 (그사이 새로 쓴 글이 있으면 그걸 지키기)
      // (성공했을 때는 안내 문구를 건드리지 않음 → 동시에 보낸 다른 할 일의 실패 문구가 안 지워짐)
      setError(message)
      if (inputRef.current?.value === '') {
        setText(content)
        setDue(due)
      }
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
      <label className="due-label">
        마감일 (선택){' '}
        <input type="date" max={MAX_DATE} value={due} onChange={(event) => setDue(event.target.value)} />
      </label>
      {error && <p className="error">{error}</p>}
    </form>
  )
}

// ---------- 할 일 한 줄 ----------
function TodoItem({ todo, dragging, onToggle, onDelete, onEdit, onDragStart, onMoveKey }) {
  const [busy, setBusy] = useState(false)       // 이 줄만의 "저장 중" 표시 (다른 줄은 그대로 누를 수 있음)
  const [editing, setEditing] = useState(false) // 수정 칸을 보여 주는 중인지
  const [draft, setDraft] = useState('')        // 수정 칸에 쓰고 있는 글
  const [draftDue, setDraftDue] = useState('')  // 수정 칸에서 고른 마감일 ('' = 없음)
  const [editError, setEditError] = useState('') // 수정 칸 아래 안내 문구 (이 줄에만 보임)

  async function run(action) {
    setBusy(true)
    await action(todo)
    setBusy(false)
  }

  function handleDelete() {
    if (!confirm('삭제할까요?')) return
    run(onDelete)
  }

  function startEdit() {
    setDraft(todo.content)   // 지금 내용을 채워서 시작
    setDraftDue(todo.due_date ?? '')   // ?? = 마감일이 없으면(null) 빈칸
    setEditError('')
    setEditing(true)
  }

  async function handleSave(event) {
    event.preventDefault()
    if (busy) return                          // 저장 중이면 또 보내지 않기
    const content = draft.trim()
    const problem = checkContent(content)
    if (problem) {
      setEditError(problem)
      return
    }
    if (content === todo.content && draftDue === (todo.due_date ?? '')) {   // 바뀐 게 없으면 서버에 안 보내고 닫기
      setEditing(false)
      return
    }
    setBusy(true)
    const message = await onEdit(todo, content, draftDue)   // 성공이면 '', 실패면 안내 문구
    setBusy(false)
    if (message === '') setEditing(false)     // 성공: 원래 모양으로
    else setEditError(message)                // 실패: 수정 칸과 쓴 글 그대로 + 이 줄에 안내
  }

  if (editing) {
    return (
      <li className="editing" data-id={todo.id}>
        <form className="todo-edit" onSubmit={handleSave}>
          {/* autoFocus: 수정 칸이 나타나면 바로 커서가 들어감 */}
          <input
            autoFocus
            aria-label="할 일 수정"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              // Esc = 취소 (한글 조합 중에 누른 Esc는 조합만 끝내게 건너뛰기)
              if (event.key === 'Escape' && !event.nativeEvent.isComposing) setEditing(false)
            }}
          />
          <input
            type="date"
            aria-label="마감일 수정"
            max={MAX_DATE}
            value={draftDue}
            onChange={(event) => setDraftDue(event.target.value)}
          />
          <button type="submit" disabled={busy}>저장</button>
          <button type="button" className="secondary" disabled={busy} onClick={() => setEditing(false)}>
            취소
          </button>
        </form>
        {editError && <p className="error">{editError}</p>}
      </li>
    )
  }

  return (
    <li
      data-id={todo.id}
      className={`${todo.is_done ? 'done' : isOverdue(todo) ? 'overdue' : ''} ${dragging ? 'dragging' : ''}`}
    >
      {/* 손잡이: 마우스나 손가락으로 끌기, 키보드는 위아래 화살표 */}
      <button
        type="button"
        className="drag-handle"
        aria-label={`${todo.content} 순서 바꾸기 (위아래 화살표 키)`}
        title="끌어서 순서 바꾸기"
        onPointerDown={(event) => onDragStart(event, todo)}
        onKeyDown={(event) => onMoveKey(event, todo)}
      >
        ☰
      </button>
      {/* checked를 state(todo.is_done)에 묶음 → 서버가 성공해야만 체크 모양이 바뀜 */}
      {/* aria-label: 화면 읽기 프로그램이 "운동하기 완료"처럼 어떤 할 일인지 읽어 줌 */}
      <input
        type="checkbox"
        aria-label={`${todo.content} 완료`}
        checked={todo.is_done}
        disabled={busy}
        onChange={() => run(onToggle)}
      />
      <span className="todo-text">
        {todo.content}
        {todo.due_date && <small className="todo-due">마감일 {todo.due_date}{dueNote(todo)}</small>}
      </span>
      <button className="secondary" aria-label={`${todo.content} 수정`} disabled={busy} onClick={startEdit}>
        수정
      </button>
      <button className="danger" aria-label={`${todo.content} 삭제`} disabled={busy} onClick={handleDelete}>
        삭제
      </button>
    </li>
  )
}

// ---------- 할 일 화면 전체 ----------
export default function TodoPage() {
  const [todos, setTodos] = useState([])
  const [status, setStatus] = useState('loading')   // loading / ok / login / error
  const [listError, setListError] = useState('')
  const [clearing, setClearing] = useState(false)   // '완료 모두 삭제' 하는 중
  const [dragId, setDragId] = useState(null)        // 지금 끌고 있는 할 일 번호 (없으면 null)
  const listRef = useRef(null)                      // 목록(ul)을 직접 가리키는 손가락
  const ordering = useRef(false)                    // 끌거나 순서를 저장하는 중 (겹쳐서 또 시작하지 않게)
  const [filter, setFilter] = useState(filterFromUrl)   // 처음 값은 주소에서 읽기

  // 개수는 state로 따로 안 두고 todos에서 바로 계산 (항상 목록과 딱 맞음)
  const done = todos.filter((todo) => todo.is_done).length
  const remaining = todos.length - done
  // 지금 필터에 맞는 할 일만 (이것도 state가 아니라 계산)
  const visibleTodos = todos.filter((todo) =>
    filter === 'active' ? !todo.is_done : filter === 'done' ? todo.is_done : true,
  )

  // 필터 바꾸기: 새로고침 없이 주소만 바꾸기 (?filter=…)
  function changeFilter(value) {
    if (value === filter) return
    history.pushState(null, '', `?filter=${value}`)
    setFilter(value)
  }

  // 브라우저 '뒤로 가기'를 누르면 그 주소의 필터로
  useEffect(() => {
    function handlePopState() {
      setFilter(filterFromUrl())
    }
    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)   // 정리: 듣기 그만
  }, [])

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
  async function addTodo(content, dueDate) {
    try {
      const { status, ok, data } = await send('POST', '/api/todos', { content, due_date: dueDate })
      if (status === 401) {
        setStatus('login')
        return ''
      }
      if (!ok) return data.error ?? '추가하지 못했어요. 잠시 후 다시 시도해 주세요.'   // 400, 409(중복)
      // 여러 개를 빨리 추가하면 답장 순서가 바뀔 수 있어서 서버와 같은 기준(순서 숫자, 같으면 id)으로 정렬
      setTodos((prev) => [...prev, data.todo].sort((a, b) => a.sort_order - b.sort_order || a.id - b.id))
      setListError('')
      if (filter === 'done') changeFilter('all')   // '완료'에서는 새 할 일이 안 보이니 '전체'로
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

  // 수정: 성공하면 '' (수정 칸 닫기), 실패하면 안내 문구 (수정 칸 그대로)
  async function editTodo(todo, content, dueDate) {
    setListError('')
    try {
      const { status, ok, data } = await send('PATCH', `/api/todos/${todo.id}`, { content, due_date: dueDate })
      if (status === 401) {
        setStatus('login')
        return ''
      }
      if (status === 404) {                 // 다른 창에서 이미 지운 할 일 → 줄이 없어지니 목록 위에 안내
        setListError(data.error ?? SAVE_FAILED)
        setTodos((prev) => prev.filter((t) => t.id !== todo.id))
        return ''
      }
      if (!ok) return data.error ?? SAVE_FAILED   // 400, 409(진행 중인 같은 할 일이 있음)
      setTodos((prev) => prev.map((t) => (t.id === todo.id ? data.todo : t)))
      return ''
    } catch {
      return SAVE_FAILED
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

  // 완료 모두 삭제: 서버가 지웠다고 알려 준 번호들만 목록에서 빼기
  async function deleteDone() {
    if (!confirm(`완료한 할 일 ${done}개를 모두 삭제할까요?\n삭제하면 되돌릴 수 없어요.`)) return
    setListError('')
    setClearing(true)
    try {
      const { status, ok, data } = await send('DELETE', '/api/todos/done')
      if (status === 401) {
        setStatus('login')
        return
      }
      if (!ok) {
        setListError(data.error ?? SAVE_FAILED)
        return
      }
      setTodos((prev) => prev.filter((t) => !data.deleted.includes(t.id)))
    } catch {
      setListError(SAVE_FAILED)
    } finally {
      setClearing(false)                    // 성공이든 실패든 버튼 다시 풀기
    }
  }

  // 순서 저장: 실패하면 원래 순서(before)로 되돌리기
  async function saveOrder(ids, before) {
    setListError('')
    try {
      const { status, ok, data } = await send('PUT', '/api/todos/order', { ids })
      if (status === 401) {
        setStatus('login')
        return
      }
      if (!ok) throw new Error(`HTTP ${status}`)
      // 서버가 저장한 순서대로 숫자(1, 2, 3…)도 맞춰 두기 → 다음에 추가한 할 일이 맨 아래로 감
      setTodos((prev) =>
        sortByIds(prev, data.ids).map((t) => ({ ...t, sort_order: data.ids.indexOf(t.id) + 1 || t.sort_order })),
      )
    } catch {
      setTodos((prev) => sortByIds(prev, before))
      setListError('순서를 저장하지 못했어요. 잠시 후 다시 시도해 주세요.')
    }
  }

  // 끌기: 손잡이를 누르면 시작 → 움직이는 동안 화면만 바꾸기 → 놓을 때 한 번만 저장
  // (줄이 자리를 옮겨도 놓치지 않게 손잡이가 아니라 window에서 듣기)
  function startDrag(event, todo) {
    if (event.button !== 0 || ordering.current) return   // 마우스 오른쪽 버튼은 무시
    ordering.current = true
    const pointerId = event.pointerId                    // 두 번째 손가락은 무시하려고 기억
    const before = todos.map((t) => t.id)
    let ids = before
    setDragId(todo.id)

    function handleMove(e) {
      if (e.pointerId !== pointerId || !listRef.current) return
      // 화면 끝 가까이 끌면 조금씩 스크롤 (긴 목록)
      if (e.clientY < 50) window.scrollBy(0, -12)
      else if (e.clientY > window.innerHeight - 50) window.scrollBy(0, 12)
      const target = findTarget(listRef.current, todo.id, e.clientY)
      if (!target) return
      ids = moveId(ids, todo.id, target.targetId, target.below)
      setTodos((prev) => sortByIds(prev, ids))
    }

    async function handleEnd(e) {
      if (e.pointerId !== pointerId) return
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
      window.removeEventListener('pointercancel', handleEnd)
      setDragId(null)
      if (e.type === 'pointercancel') setTodos((prev) => sortByIds(prev, before))   // 전화가 오는 등 중간에 끊김
      else if (ids.join() !== before.join()) await saveOrder(ids, before)           // 바뀌었을 때만 저장
      ordering.current = false
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
  }

  // 키보드: 손잡이에서 위아래 화살표를 누르면 한 칸씩 (지금 화면에 보이는 줄 기준)
  async function moveByKey(event, todo) {
    if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return
    event.preventDefault()                               // 화면이 스크롤되지 않게
    const below = event.key === 'ArrowDown'
    const target = visibleTodos[visibleTodos.findIndex((t) => t.id === todo.id) + (below ? 1 : -1)]
    if (!target || ordering.current) return              // 맨 위·맨 아래이거나 저장 중
    ordering.current = true
    const before = todos.map((t) => t.id)
    const ids = moveId(before, todo.id, target.id, below)
    setTodos((prev) => sortByIds(prev, ids))
    await saveOrder(ids, before)
    ordering.current = false
  }

  if (status === 'loading') {
    return <main><h1>할 일 목록</h1><p>불러오는 중…</p></main>
  }
  if (status === 'login') {
    return <LoginNeeded title="할 일 목록" />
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
      <div className="filters">
        {FILTERS.map((f) => (
          // aria-pressed: 지금 눌려 있는(선택된) 필터라고 화면 읽기 프로그램에 알려 줌
          <button
            key={f.value}
            className={f.value === filter ? 'active' : 'secondary'}
            aria-pressed={f.value === filter}
            onClick={() => changeFilter(f.value)}
          >
            {f.label}
          </button>
        ))}
      </div>
      {/* 완료한 할 일이 있을 때만. '진행 중' 필터에서는 지울 것이 안 보이니 숨김 */}
      {done > 0 && filter !== 'active' && (
        <p>
          <button className="danger" disabled={clearing} onClick={deleteDone}>
            {clearing ? '삭제하는 중…' : `완료 ${done}개 모두 삭제`}
          </button>
        </p>
      )}
      {listError && <p className="error">{listError}</p>}
      {visibleTodos.length === 0 ? (
        <p className="hint">{todos.length === 0 ? EMPTY_MESSAGES.all : EMPTY_MESSAGES[filter]}</p>
      ) : (
        <ul className="todo-list" ref={listRef}>
          {visibleTodos.map((todo) => (
            <TodoItem
              key={todo.id}
              todo={todo}
              dragging={todo.id === dragId}
              onToggle={toggleTodo}
              onDelete={deleteTodo}
              onEdit={editTodo}
              onDragStart={startDrag}
              onMoveKey={moveByKey}
            />
          ))}
        </ul>
      )}
    </main>
  )
}