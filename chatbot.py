"""규칙 기반 챗봇: 메시지에 들어 있는 낱말을 보고 정해 둔 답을 고르기
(C4에서 AI로 바꿀 때도 app.py는 그대로 두고 이 파일만 바꾸면 되게 따로 둠)"""
from datetime import datetime, timedelta, timezone

KST = timezone(timedelta(hours=9))   # 한국 시간 (서머타임이 없어서 항상 +9시간)
WEEKDAYS = "월화수목금토일"

HELP_TEXT = (
    "이런 걸 물어볼 수 있어요.\n"
    "· 안녕 → 인사\n"
    "· 할 일 → 내 할 일 개수\n"
    "· 몇 시야 → 지금 시각\n"
    "· 오늘 며칠이야 → 오늘 날짜"
)


def has_any(text, words):
    """text 안에 words 중 하나라도 들어 있으면 True"""
    return any(word in text for word in words)


def rule_reply(message, nickname, todo_counts):
    """사용자 메시지에 대한 봇의 답 만들기
    - message: 사용자가 보낸 글
    - nickname: 사용자 닉네임 (인사할 때)
    - todo_counts: {"remaining": 남은 개수, "done": 완료 개수}
    순서가 중요: '오늘 할 일'은 날짜보다 할 일 질문이라서 할 일을 먼저 검사"""
    text = message.lower().replace(" ", "")   # 대소문자·띄어쓰기 무시 ('할 일' = '할일', 'Hi' = 'hi')
    now = datetime.now(KST)

    if has_any(text, ["도움", "help", "뭐할수", "뭘할수", "명령"]):
        return HELP_TEXT

    if has_any(text, ["할일", "투두", "todo"]):
        remaining = todo_counts["remaining"]
        if remaining == 0:
            return "남은 할 일이 없어요! 🎉 새 할 일은 투두 메뉴에서 추가할 수 있어요."
        return f"남은 할 일이 {remaining}개, 완료한 일이 {todo_counts['done']}개 있어요. 힘내세요! 💪"

    if has_any(text, ["몇시", "시간", "시각"]):
        ampm = "오전" if now.hour < 12 else "오후"
        hour = now.hour % 12 or 12            # 0시 → 12시, 13시 → 1시
        return f"지금은 {ampm} {hour}시 {now.minute}분이에요."

    if has_any(text, ["며칠", "날짜", "오늘", "요일"]):
        return f"오늘은 {now.year}년 {now.month}월 {now.day}일 {WEEKDAYS[now.weekday()]}요일이에요."

    # 'hi'는 'this', 'chicken' 안에도 있어서 hi 한 낱말만 썼을 때만 인사로
    if has_any(text, ["안녕", "하이", "hello", "반가"]) or text.rstrip("!.~?") == "hi":
        return f"안녕하세요, {nickname}님! 무엇을 도와드릴까요? 😊"

    if has_any(text, ["고마", "감사", "땡큐", "thank"]):
        return "천만에요! 또 물어봐 주세요."

    return "잘 모르겠어요. 😅 '도움말'이라고 써 보시면 제가 할 수 있는 걸 알려 드릴게요."