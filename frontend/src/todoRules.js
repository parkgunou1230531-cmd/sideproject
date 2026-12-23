// 할 일 규칙: 글자 검사와 마감일 계산 (AddForm과 TodoItem이 같이 씀)

const MAX_LENGTH = 200   // 서버(Python)와 같은 기준: 이모지도 1글자
export const MAX_DATE = '9999-12-31'   // 날짜 칸에서 연도를 4자리까지만 쓰게

// 오늘 날짜를 '2026-12-23' 모양으로 (날짜 칸의 값과 같은 모양이라 바로 비교할 수 있음)
function todayText() {
  const now = new Date()
  const month = String(now.getMonth() + 1).padStart(2, '0')   // getMonth()는 0부터 시작 (12월 = 11)
  const day = String(now.getDate()).padStart(2, '0')
  return `${now.getFullYear()}-${month}-${day}`
}

// 마감일이 지났는지: 안 끝냈고, 마감일이 오늘보다 앞이면 true (오늘까지는 아직 안 지남)
export function isOverdue(todo) {
  return !todo.is_done && todo.due_date !== null && todo.due_date < todayText()
}

// 마감일 옆에 붙이는 말 (색을 구분하기 어려운 사람도 알 수 있게 글자로도)
export function dueNote(todo) {
  if (todo.is_done) return ''
  if (isOverdue(todo)) return ' · 지났어요'
  return todo.due_date === todayText() ? ' · 오늘까지' : ''
}

// 할 일 글자 검사 (추가·수정이 같이 씀). 괜찮으면 '', 아니면 안내 문구
export function checkContent(content) {
  if (content === '') return '할 일을 입력해 주세요.'
  // [...content].length: 이모지 😀도 1글자로 셈 (content.length는 2로 셈)
  if ([...content].length > MAX_LENGTH) return `할 일은 ${MAX_LENGTH}자까지 쓸 수 있어요.`
  return ''
}
