// 할 일 순서 바꾸기: 손잡이 끌기(마우스·손가락)와 위아래 화살표 키, 서버에 저장 (화면은 없음)
import { useEffect, useRef, useState } from 'react'
import { send } from './api.js'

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

// todos: 전체 할 일, visibleTodos: 지금 필터에 보이는 할 일, 나머지는 useTodos의 상태 바꾸는 함수
export default function useTodoReorder({ todos, visibleTodos, setTodos, setStatus, setListError }) {
  const [dragId, setDragId] = useState(null)        // 지금 끌고 있는 할 일 번호 (없으면 null)
  const listRef = useRef(null)                      // 목록(ul)을 직접 가리키는 손가락
  const ordering = useRef(false)                    // 끌거나 순서를 저장하는 중 (겹쳐서 또 시작하지 않게)
  const stopRef = useRef(null)                      // 끄는 중이면 '듣기 그만' 함수

  // 정리: 끄는 도중에 이 화면이 사라지면 window에서 듣던 것도 그만두기
  useEffect(() => () => stopRef.current?.(), [])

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

    function stopListening() {
      window.removeEventListener('pointermove', handleMove)
      window.removeEventListener('pointerup', handleEnd)
      window.removeEventListener('pointercancel', handleEnd)
      stopRef.current = null
    }

    async function handleEnd(e) {
      if (e.pointerId !== pointerId) return
      stopListening()
      setDragId(null)
      if (e.type === 'pointercancel') setTodos((prev) => sortByIds(prev, before))   // 전화가 오는 등 중간에 끊김
      else if (ids.join() !== before.join()) await saveOrder(ids, before)           // 바뀌었을 때만 저장
      ordering.current = false
    }

    window.addEventListener('pointermove', handleMove)
    window.addEventListener('pointerup', handleEnd)
    window.addEventListener('pointercancel', handleEnd)
    stopRef.current = stopListening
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

  return { dragId, listRef, startDrag, moveByKey }
}
