// 할 일 추가 폼: 할 일과 마감일 입력
import { useRef, useState } from 'react'
import { MAX_DATE, checkContent } from './todoRules.js'

// props: 부모(TodoPage)가 넘겨준 값. onAdd = "추가는 이 함수로 해 줘"
export default function AddForm({ onAdd }) {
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
