-- R5-1: 챗봇에 대화방 추가 (이미 있는 DB를 새 모양으로 바꾸는 파일, 한 번만 실행)
-- 실행: psql sideproject -f migrations/001_chat_rooms.sql
-- 새로 설치하는 사람은 schema.sql만 실행하면 돼요 (이 파일 필요 없음)
-- BEGIN ~ COMMIT: 중간에 하나라도 실패하면 전부 취소 (반만 바뀐 DB가 생기지 않게)
BEGIN;

-- 1. 대화방 테이블 만들기 (schema.sql과 같은 내용)
CREATE TABLE IF NOT EXISTS chat_rooms (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(50)  NOT NULL DEFAULT '새 대화',
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chat_rooms_user_id_idx ON chat_rooms (user_id, id);

-- 2. 메시지에 '방 번호' 칸 추가 (지금 있는 메시지는 방이 없으니 일단 비어 있어도 되게)
ALTER TABLE chat_messages
    ADD COLUMN IF NOT EXISTS room_id INTEGER REFERENCES chat_rooms(id) ON DELETE CASCADE;

-- 3. 방 없는 메시지가 있는 사람마다 '첫 대화' 방을 하나씩 만들기
INSERT INTO chat_rooms (user_id, title, created_at)
SELECT user_id, '첫 대화', MIN(created_at)
FROM chat_messages
WHERE room_id IS NULL
GROUP BY user_id;

-- 4. 방 없는 메시지를 그 사람의 방(방금 만든 방)에 넣기
UPDATE chat_messages AS m
SET room_id = (SELECT MAX(r.id) FROM chat_rooms AS r WHERE r.user_id = m.user_id)
WHERE m.room_id IS NULL;

-- 5. 이제 모든 메시지에 방이 있으니, 앞으로는 '방 번호 꼭 있어야 함'
ALTER TABLE chat_messages ALTER COLUMN room_id SET NOT NULL;

-- 6. 한 방의 대화를 순서대로 빨리 찾기 위한 색인
CREATE INDEX IF NOT EXISTS chat_messages_room_id_idx ON chat_messages (room_id, id);

COMMIT;
