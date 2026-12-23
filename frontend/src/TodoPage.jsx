// 할 일 화면: 아래 파일들을 모아서 화면 만들기 + 필터
// useTodos.js 서버 데이터 · useTodoReorder.js 순서 바꾸기 · AddForm.jsx 입력 · TodoItem.jsx 한 줄
import { useEffect, useState } from 'react'
import AddForm from './AddForm.jsx'
import LoginNeeded from './LoginNeeded.jsx'
import TodoItem from './TodoItem.jsx'
import useTodoReorder from './useTodoReorder.js'
import useTodos from './useTodos.js'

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

// ---------- 할 일 화면 전체 ----------
export default function TodoPage() {
  const [filter, setFilter] = useState(filterFromUrl)   // 처음 값은 주소에서 읽기

  const {
    todos, setTodos, status, setStatus, listError, setListError, clearing,
    addTodo, toggleTodo, editTodo, deleteTodo, deleteDone,
  } = useTodos({
    onAdded: () => {
      if (filter === 'done') changeFilter('all')   // '완료'에서는 새 할 일이 안 보이니 '전체'로
    },
  })

  // 개수는 state로 따로 안 두고 todos에서 바로 계산 (항상 목록과 딱 맞음)
  const done = todos.filter((todo) => todo.is_done).length
  const remaining = todos.length - done
  // 지금 필터에 맞는 할 일만 (이것도 state가 아니라 계산)
  const visibleTodos = todos.filter((todo) =>
    filter === 'active' ? !todo.is_done : filter === 'done' ? todo.is_done : true,
  )
  const { dragId, listRef, startDrag, moveByKey } = useTodoReorder({
    todos, visibleTodos, setTodos, setStatus, setListError,
  })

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

  // 완료 모두 삭제: 물어보고 '확인'이면 지우기
  function handleClear() {
    if (confirm(`완료한 할 일 ${done}개를 모두 삭제할까요?\n삭제하면 되돌릴 수 없어요.`)) deleteDone()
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
          <button className="danger" disabled={clearing} onClick={handleClear}>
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