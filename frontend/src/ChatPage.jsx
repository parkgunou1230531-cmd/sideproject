// 챗봇 화면 (Flask의 /api/chat/rooms 사용, 대화는 서버 DB의 대화방에 저장)
// R5-3-1: 아직 방 목록은 없고, 가장 최근 방 하나만 씀
import { useEffect, useRef, useState } from 'react'
import { send } from './api.js'
import LoginNeeded from './LoginNeeded.jsx'

const MAX_LENGTH = 500   // 서버(Python)와 같은 기준: 이모지도 1글자
const RETRY = '잠시 후 다시 시도해 주세요.'

// 글자 수: 이모지(😀)도 1글자로 (서버 파이썬 len()과 같게)
function charCount(text) {
  return [...text].length
}

export default function ChatPage() {
  const [messages, setMessages] = useState([])      // 저장된 대화 (서버가 준 것만)
  const [roomId, setRoomId] = useState(null)        // 지금 보는 방 번호 (방이 하나도 없으면 null)
  const [status, setStatus] = useState('loading')   // loading / ok / login
  const [text, setText] = useState('')              // 입력칸 글
  const [error, setError] = useState('')
  const [pending, setPending] = useState(null)      // 보내는 중인 내 글 (안 보내는 중이면 null)
  const boxRef = useRef(null)                       // 대화 상자 (맨 아래로 스크롤하려고)
  const inputRef = useRef(null)                     // 입력칸 (보낸 뒤 커서 돌려놓으려고)

  const count = charCount(text.trim())   // 보낼 때처럼 앞뒤 공백은 빼고 셈
  const sending = pending !== null

  // 처음 들어오면: 내 방 목록 → 가장 최근 방(맨 위)의 대화 불러오기
  useEffect(() => {
    let ignore = false
    async function loadMessages() {
      try {
        const roomsResponse = await fetch('/api/chat/rooms')
        if (ignore) return
        if (roomsResponse.status === 401) {
          setStatus('login')
          return
        }
        if (!roomsResponse.ok) throw new Error(`HTTP ${roomsResponse.status}`)
        const { rooms } = await roomsResponse.json()
        if (ignore) return
        if (rooms.length > 0) {                     // 방이 없으면 빈 화면 (첫 메시지를 보낼 때 방을 만듦)
          const response = await fetch(`/api/chat/rooms/${rooms[0].id}`)
          if (!response.ok) throw new Error(`HTTP ${response.status}`)
          const data = await response.json()
          if (ignore) return
          setRoomId(rooms[0].id)
          setMessages(data.messages)
        }
      } catch (error) {
        if (ignore) return
        console.error(error)
        setError(`대화를 불러오지 못했어요. ${RETRY}`)   // 불러오기에 실패해도 새 메시지는 보낼 수 있게
      }
      setStatus('ok')
    }
    loadMessages()
    return () => { ignore = true }
  }, [])

  // 대화나 '입력 중…'이 바뀔 때마다 대화 상자를 맨 아래로
  useEffect(() => {
    const box = boxRef.current
    if (box) box.scrollTop = box.scrollHeight
  }, [messages, pending])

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
        setRoomId(id)
      }
      const { status, ok, data } = await send('POST', `/api/chat/rooms/${id}`, { content })
      if (status === 401) {
        setStatus('login')
        return ''
      }
      if (!ok) return data.error ?? RETRY   // 400, 404(방 없음), 429(너무 빨리 보냄), 503(AI 실패)
      setMessages((prev) => [...prev, ...data.messages])   // 저장된 내 말 + 봇 답
      return ''
    } catch {
      return RETRY
    }
  }

  async function handleSubmit(event) {
    event.preventDefault()
    if (sending) return                     // 봇이 답하는 중이면 Enter·버튼 연타 무시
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
      {/* role="log": 새 말풍선이 생기면 화면 읽기 프로그램이 읽어 줌 */}
      <div className="chat-box" ref={boxRef} role="log">
        {messages.length === 0 && !sending && <p className="chat-empty">무엇이든 물어보세요! 🤖</p>}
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
        <button type="submit" disabled={sending}>{sending ? '보내는 중…' : '보내기'}</button>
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