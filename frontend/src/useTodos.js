// 할 일 데이터: 서버에서 불러오기 · 추가 · 체크 · 수정 · 삭제, 그리고 그 상태 (화면은 없음)
// use로 시작하는 함수 = 훅: 컴포넌트처럼 useState·useEffect를 쓸 수 있음
import { useEffect, useState } from 'react'
import { send } from './api.js'

const SAVE_FAILED = '저장하지 못했어요. 잠시 후 다시 시도해 주세요.'

// onAdded: 추가에 성공했을 때 부를 함수 (화면이 할 일은 화면이 정하게)
export default function useTodos({ onAdded }) {
  const [todos, setTodos] = useState([])
  const [status, setStatus] = useState('loading')   // loading / ok / login / error
  const [listError, setListError] = useState('')
  const [clearing, setClearing] = useState(false)   // '완료 모두 삭제' 하는 중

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
      onAdded()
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

  return {
    todos, setTodos, status, setStatus, listError, setListError, clearing,
    addTodo, toggleTodo, editTodo, deleteTodo, deleteDone,
  }
}
