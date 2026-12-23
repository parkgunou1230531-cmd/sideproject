-- 회원 테이블
CREATE TABLE IF NOT EXISTS users (
    id          SERIAL PRIMARY KEY,
    username    VARCHAR(20)  NOT NULL UNIQUE,
    password    VARCHAR(255) NOT NULL,
    nickname    VARCHAR(10)  NOT NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
-- 가입 규칙: 대소문자만 다른 아이디는 새로 만들 수 없음 (test1234가 있으면 Test1234 가입 불가, 사칭 방지)
-- 로그인은 별개: 가입한 아이디를 대소문자까지 정확히 써야 됨 (app.py login)
CREATE UNIQUE INDEX IF NOT EXISTS users_username_lower_key ON users (lower(username));

-- 게시글 테이블
CREATE TABLE IF NOT EXISTS posts (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(100) NOT NULL,
    content     TEXT         NOT NULL,
    views       INTEGER      NOT NULL DEFAULT 0,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);

-- 할 일 테이블
CREATE TABLE IF NOT EXISTS todos (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    content     VARCHAR(200) NOT NULL,
    is_done     BOOLEAN      NOT NULL DEFAULT FALSE,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
-- 마감일 칸 추가 (S4): 이미 있는 표는 CREATE TABLE로 안 바뀌어서 ALTER TABLE로 칸만 더함
-- DATE = 날짜만(시간 없음). NOT NULL을 안 붙여서 비워 둘 수 있음 (비어 있으면 '마감일 없음')
ALTER TABLE todos ADD COLUMN IF NOT EXISTS due_date DATE;
-- 순서 칸 추가 (S5: 드래그로 순서 바꾸기). 작은 숫자가 위, 숫자가 같으면 id 순서
-- DEFAULT 0: 원래 있던 할 일은 모두 0이 됨 → 지금까지처럼 만든 순서(id)로 보임
ALTER TABLE todos ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 0;

-- 챗봇 대화방 테이블 (한 사람이 방을 여러 개 만들 수 있음)
CREATE TABLE IF NOT EXISTS chat_rooms (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title       VARCHAR(50)  NOT NULL DEFAULT '새 대화',
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
-- 내 방 목록을 빨리 찾기 위한 색인
CREATE INDEX IF NOT EXISTS chat_rooms_user_id_idx ON chat_rooms (user_id, id);

-- 챗봇 대화 테이블 (메시지 하나 = 한 줄, 어느 방의 말인지 room_id로)
CREATE TABLE IF NOT EXISTS chat_messages (
    id          SERIAL PRIMARY KEY,
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    room_id     INTEGER      NOT NULL REFERENCES chat_rooms(id) ON DELETE CASCADE,
    role        VARCHAR(10)  NOT NULL CHECK (role IN ('user', 'bot')),
    content     TEXT         NOT NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
-- 내 대화를 순서대로 빨리 찾기 위한 색인 (책 뒤의 '찾아보기')
CREATE INDEX IF NOT EXISTS chat_messages_user_id_idx ON chat_messages (user_id, id);
-- 한 방의 대화를 순서대로 빨리 찾기 위한 색인
CREATE INDEX IF NOT EXISTS chat_messages_room_id_idx ON chat_messages (room_id, id);

-- 댓글 테이블 (R5-4: 글 하나에 댓글 여러 개)
CREATE TABLE IF NOT EXISTS comments (
    id          SERIAL PRIMARY KEY,
    post_id     INTEGER      NOT NULL REFERENCES posts(id) ON DELETE CASCADE,   -- 글을 지우면 그 글의 댓글도 같이 지워짐
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- 쓴 사람
    content     VARCHAR(500) NOT NULL,
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW()
);
-- 한 글의 댓글을 순서대로 빨리 찾기 위한 색인
CREATE INDEX IF NOT EXISTS comments_post_id_idx ON comments (post_id, id);

-- 좋아요 테이블 (S3: 누가 어떤 글에 좋아요를 눌렀는지, 한 번 누름 = 한 줄)
CREATE TABLE IF NOT EXISTS post_likes (
    post_id     INTEGER      NOT NULL REFERENCES posts(id) ON DELETE CASCADE,   -- 글을 지우면 좋아요도 같이 지워짐
    user_id     INTEGER      NOT NULL REFERENCES users(id) ON DELETE CASCADE,   -- 누른 사람
    created_at  TIMESTAMP    NOT NULL DEFAULT NOW(),
    PRIMARY KEY (post_id, user_id)   -- 두 칸을 묶어서 하나의 열쇠로: 같은 사람이 같은 글에 두 번 누를 수 없음
);
