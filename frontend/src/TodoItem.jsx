// 할 일 한 줄: 보여 주기 · 체크 · 수정 · 삭제 · 순서 손잡이
import { useState } from 'react'
import { MAX_DATE, checkContent, dueNote, isOverdue } from './todoRules.js'

export default function TodoItem({ todo, dragging, onToggle, onDelete, onEdit, onDragStart, onMoveKey }) {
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
