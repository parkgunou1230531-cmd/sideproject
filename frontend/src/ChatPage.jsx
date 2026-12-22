// 챗봇 화면 (Flask의 /api/chat/rooms 사용, 대화는 서버 DB의 대화방에 저장)
// R5-3: 방 목록 + '새 대화' 버튼, 보고 있는 방은 주소(?room=3)에 남김, '이 대화 지우기' 버튼
import { useEffect, useRef, useState } from 'react'
import { send } from './api.js'
import LoginNeeded from './LoginNeeded.jsx'

const MAX_LENGTH = 500   // 서버(Python)와 같은 기준: 이모지도 1글자
const RETRY = '잠시 후 다시 시도해 주세요.'

// 글자 수: 이모지(😀)도 1글자로 (서버 파이썬 len()과 같게)
function charCount(text) {
  return [...text].length
}

// 주소의 ?room= 값: 1 이상의 숫자면 그 숫자, 없거나 이상한 값이면 null (= 가장 최근 방)
function roomFromUrl() {
  const value = new URLSearchParams(location.search).get('room') ?? ''
  return /^[1-9][0-9]{0,8}$/.test(value) ? Number(value) : null
}

export default function ChatPage() {
  const [rooms, setRooms] = useState([])            // 내 방 목록 (최근에 만든 방이 위)
  const [roomId, setRoomId] = useState(null)        // 지금 보는 방 번호 (방이 하나도 없으면 null)
  const [messages, setMessages] = useState([])      // 지금 방의 저장된 대화 (서버가 준 것만)
  const [status, setStatus] = useState('loading')   // loading / ok / login
  const [roomLoading, setRoomLoading] = useState(false)   // 방 대화를 불러오는 중
  const [creating, setCreating] = useState(false)   // '새 대화' 만드는 중
  const [deleting, setDeleting] = useState(false)   // 방 지우는 중
  const [text, setText] = useState('')              // 입력칸 글
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)      // 보내는 중인 내 글 (안 보내는 중이면 null)
  const boxRef = useRef(null)                       // 대화 상자 (맨 아래로 스크롤하려고)
  const inputRef = useRef(null)                     // 입력칸 (보낸 뒤 커서 돌려놓으려고)
  const roomsRef = useRef(null)                     // 방 목록 줄 (지금 방이 보이게 옆으로 스크롤하려고)
  const lastOpenRef = useRef(0)                     // 마지막으로 연 방 요청 번호 (방을 빨리 여러 번 바꿔도 마지막 방만 그리기)

  const count = charCount(text.trim())   // 보낼 때처럼 앞뒤 공백은 빼고 셈
  const sending = pending !== null
  const busy = sending || deleting   // 보내는 중·지우는 중에는 방 바꾸기·새 대화·보내기 막기

  // 내 방 목록 받기 (로그인이 풀렸으면 null)
  async function fetchRooms() {
    const response = await fetch('/api/chat/rooms')
    if (response.status === 401) {
      setStatus('login')
      return null
    }
    if (!response.ok) throw new Error(`HTTP ${response.status}`)
    const data = await response.json()
    setRooms(data.rooms)
    return data.rooms
  }

  // 방 하나 열기: 그 방의 대화 불러오기 (id가 null이면 빈 화면)
  async function openRoom(id) {
    const ticket = ++lastOpenRef.current   // 이번 요청 번호
    setRoomId(id)
    setMessages([])
    setError('')
    if (id === null) return
    setRoomLoading(true)
    try {
      const response = await fetch(`/api/chat/rooms/${id}`)
      if (ticket !== lastOpenRef.current) return   // 그사이 다른 방을 눌렀으면 이 답은 버리기
      if (response.status === 401) {
        setStatus('login')
        return
      }
      if (!response.ok) throw new Error(`HTTP ${response.status}`)
      const data = await response.json()
      if (ticket !== lastOpenRef.current) return
      setMessages(data.messages)
    } catch (error) {
      console.error(error)
      if (ticket === lastOpenRef.current) setError(`대화를 불러오지 못했어요. ${RETRY}`)
    } finally {
      if (ticket === lastOpenRef.current) setRoomLoading(false)
    }
  }

  // 화면 처음 열 때 · 뒤로 가기 할 때: 방 목록 → 주소의 방(없으면 가장 최근 방) 열기
  async function loadPage() {
    try {
      const list = await fetchRooms()
      if (list === null) return
      setStatus('ok')
      const asked = new URLSearchParams(location.search).has('room')   // 주소에 ?room=이 있는지
      const wanted = roomFromUrl()
      const found = list.some((room) => room.id === wanted)
      await openRoom(found ? wanted : (list[0]?.id ?? null))
      if (asked && !found) {
        // 지운 방·남의 방·이상한 번호: 주소에서 빼고 알려 주기
        history.replaceState(null, '', location.pathname)
        setError('대화방을 찾을 수 없어요. 가장 최근 대화를 보여 드려요.')
      }
    } catch (error) {
      console.error(error)
      setStatus('ok')
      setError(`대화를 불러오지 못했어요. ${RETRY}`)   // 불러오기에 실패해도 새 메시지는 보낼 수 있게
    }
  }

  useEffect(() => {
    async function start() {
      await loadPage()
    }
    start()
    window.addEventListener('popstate', loadPage)   // 뒤로·앞으로 가기로 ?room=이 바뀌면 다시 읽기
    return () => window.removeEventListener('popstate', loadPage)   // 정리: 듣기 그만
  }, [])

  // 대화나 '입력 중…'이 바뀔 때마다 대화 상자를 맨 아래로
  useEffect(() => {
    const box = boxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages, pending])

  // 지금 방이 바뀌면 그 방 버튼이 보이게 방 목록을 옆으로 스크롤 (예: ?room=으로 오래된 방을 열었을 때)
  useEffect(() => {
    roomsRef.current?.querySelector('[aria-pressed="true"]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [roomId, rooms])

  // 방 목록에서 방 누르기: 주소에 남기고(?room=) 그 방 열기
  function changeRoom(id) {
    if (id === roomId) return
    history.pushState(null, '', `?room=${id}`)
    openRoom(id)
  }

  // '새 대화' 버튼
  async function handleNewRoom() {
    if (creating || busy) return
    setCreating(true)
    try {
      const { status, ok, data } = await send('POST', '/api/chat/rooms')
      if (status === 401) {
        setStatus('login')
        return
      }
      if (!ok) {
        setError(data.error ?? RETRY)
        return
      }
      // 201 = 새로 만든 방 → 목록 맨 위에 추가
      // 200 = 가장 최근 방이 아직 비어 있어서 그 방을 그대로 줌 → 목록에 이미 있음
      setRooms((prev) => (prev.some((room) => room.id === data.room.id) ? prev : [data.room, ...prev]))
      changeRoom(data.room.id)
      inputRef.current?.focus()
    } catch {
      setError(RETRY)
    } finally {
      setCreating(false)
    }
  }

  // '이 대화 지우기' 버튼: 확인 창 → 서버에서 지우기 → 목록에서 빼고 가장 최근 방 열기
  async function handleDeleteRoom() {
    const id = roomId                       // 지우는 동안 roomId가 바뀌어도 처음 누른 방을 지우게
    if (id === null || busy) return
    const room = rooms.find((item) => item.id === id)
    if (!confirm(`'${room?.title ?? '이 대화'}' 대화를 지울까요?\n지운 대화는 되돌릴 수 없어요.`)) return
    setDeleting(true)
    setError('')
    try {
      const { status, ok, data } = await send('DELETE', `/api/chat/rooms/${id}`)
      if (status === 401) {
        setStatus('login')
        return
      }
      // 404 = 다른 탭에서 이미 지운 방 → 지운 것과 같으니 목록에서만 빼기
      if (!ok && status !== 404) {
        setError(data.error ?? RETRY)
        return
      }
      const rest = rooms.filter((item) => item.id !== id)
      const next = rest[0]?.id ?? null      // 남은 방 중 가장 최근 방 (없으면 빈 화면)
      setRooms(rest)
      // replaceState: 지운 방 주소를 새 주소로 바꿔치기 (뒤로 가기로 지운 방에 다시 오지 않게)
      history.replaceState(null, '', next === null ? location.pathname : `?room=${next}`)
      await openRoom(next)
    } catch {
      setError(RETRY)
    } finally {
      setDeleting(false)
    }
  }

  // 서버에 보내기: 성공이면 '', 실패면 안내 문구
  async function sendMessage(content) {
    try {
      let id = roomId
      if (id === null) {
        // 방이 하나도 없으면 먼저 방 만들기
        const created = await send('POST', '/api/chat/rooms')
        if (created.status === 401) {
          setStatus('login')
          return ''
        }
        if (!created.ok) return RETRY
        id = created.data.room.id
        setRooms([created.data.room])
        setRoomId(id)
        history.replaceState(null, '', `?room=${id}`)
      }
      const firstMessage = messages.length === 0   // 첫 메시지면 서버가 방 이름을 지어 줌
      const { status, ok, data } = await send('POST', `/api/chat/rooms/${id}`, { content })
      if (status === 401) {
        setStatus('login')
        return ''
      }
      if (!ok) return data.error ?? RETRY   // 400, 404(방 없음), 429(너무 빨리 보냄), 503(AI 실패)
      setMessages((prev) => [...prev, ...data.messages])   // 저장된 내 말 + 봇 답
      if (firstMessage) fetchRooms().catch(() => {})       // 바뀐 방 이름 받아 오기 (실패해도 대화는 이미 저장됨)
      return ''
    } catch {
      return RETRY
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (busy || roomLoading) return         // 봇이 답하는 중·방을 지우는 중·방을 불러오는 중이면 Enter·버튼 연타 무시
    const content = text.trim()
    if (content === '') {
      setError('메시지를 입력해 주세요.')
      return
    }
    if (charCount(content) > MAX_LENGTH) {
      setError(`메시지는 ${MAX_LENGTH}자까지 보낼 수 있어요.`)
      return
    }
    setError('')
    setPending(content)                     // 임시 말풍선(흐린 내 말 + '입력 중…') 보이기
    setText('')
    const message = await sendMessage(content)
    setPending(null)                        // 임시 말풍선 없애기
    if (message !== '') {
      // 실패: 안내 문구 + 쓴 글 돌려놓기 (그사이 새로 쓴 글이 있으면 그걸 지키기)
      setError(message)
      setText((current) => (current === '' ? content : current))
    }
    inputRef.current?.focus()
  }

  // Enter = 보내기, Shift + Enter = 줄바꿈
  function handleKeyDown(event) {
    // 한글 조합 중(예: '안'을 쓰는 중)에 누른 Enter는 무시 → 마지막 글자가 한 번 더 보내지는 버그 막기
    // isComposing: 조합 중인지, keyCode 229: 사파리에서 조합 중일 때 오는 값
    if (event.nativeEvent.isComposing || event.keyCode === 229) return
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()                // 줄바꿈 대신
      event.currentTarget.form.requestSubmit()   // 보내기 버튼을 누른 것처럼
    }
  }

  if (status === 'loading') {
    return <main><h1>챗봇</h1><p>불러오는 중…</p></main>
  }
  if (status === 'login') {
    return <LoginNeeded title="챗봇" />
  }

  return (
    <main>
      <h1>챗봇</h1>
      {/* '새 대화'는 왼쪽에 고정, 방 목록은 많아지면 옆으로 스크롤 (꾸미기는 index.css의 R5-3) */}
      <div className="chat-rooms-bar">
        <button type="button" className="chat-new" onClick={handleNewRoom} disabled={creating || busy}>
          + 새 대화
        </button>
        <div className="chat-rooms" ref={roomsRef}>
          {rooms.map((room) => (
            // aria-pressed: 지금 보고 있는 방이라고 화면 읽기 프로그램에 알려 줌
            // title: 이름이 길어서 '…'으로 잘리면 마우스를 올렸을 때 전체 이름 보여 주기
            <button
              key={room.id}
              type="button"
              className={room.id === roomId ? 'active' : 'secondary'}
              aria-pressed={room.id === roomId}
              title={room.title}
              onClick={() => changeRoom(room.id)}
              disabled={busy}                  // 답을 기다리는 동안 방을 바꾸면 답이 엉뚱한 방에 보일 수 있어서 잠금
            >
              {room.title}
            </button>
          ))}
        </div>
      </div>

      {/* 지금 보고 있는 방이 있을 때만 '이 대화 지우기' */}
      {roomId !== null && (
        <div className="chat-tools">
          <button type="button" className="chat-delete" onClick={handleDeleteRoom} disabled={busy || roomLoading}>
            {deleting ? '지우는 중…' : '이 대화 지우기'}
          </button>
        </div>
      )}

      {/* role="log": 새 말풍선이 생기면 화면 읽기 프로그램이 읽어 줌 */}
      <div className="chat-box" ref={boxRef} role="log">
        {roomLoading && <p className="chat-empty">불러오는 중…</p>}
        {!roomLoading && messages.length === 0 && !sending && (
          <p className="chat-empty">무엇이든 물어보세요! 🤖</p>
        )}
        {messages.map((message) => (
          // className: 'chat-msg user'(내 말, 오른쪽) 또는 'chat-msg bot'(봇 말, 왼쪽)
          <div key={message.id} className={`chat-msg ${message.role}`}>
            {message.content}
          </div>
        ))}
        {sending && (
          // <> </>: 아무 태그도 만들지 않고 둘을 묶기만 함 (Fragment)
          <>
            <div className="chat-msg user pending">{pending}</div>
            <div className="chat-msg bot typing">입력 중…</div>
          </>
        )}
      </div>

      <form className="chat-form" onSubmit={handleSubmit}>
        <textarea
          ref={inputRef}
          rows={2}
          autoFocus
          aria-label="메시지"
          placeholder="메시지를 입력하고 Enter (줄바꿈은 Shift + Enter)"
          value={text}
          onChange={(event) => {
            setText(event.target.value)
            setError('')                    // 다시 쓰기 시작하면 에러 문구 지우기
          }}
          onKeyDown={handleKeyDown}
        />
        <button type="submit" disabled={busy || roomLoading}>{sending ? '보내는 중…' : '보내기'}</button>
      </form>
      <p className="chat-info">
        {error && <span className="chat-error">{error}</span>}
        <span className={count > MAX_LENGTH ? 'chat-count over' : 'chat-count'}>
          {count} / {MAX_LENGTH}
        </span>
      </p>
    </main>
  )
}
