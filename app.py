from datetime import date, timedelta
import os
import re
import time
from functools import wraps

import psycopg
from flask import Flask, abort, jsonify, redirect, render_template, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from chatbot import ai_enabled, ai_reply, rule_reply, wants_posts, wants_todos
from db import get_conn

app = Flask(__name__)
app.permanent_session_lifetime = timedelta(days=7)  # 로그인 상태 유지 기간
app.secret_key = os.environ["SECRET_KEY"]  # 세션 출입증에 찍는 도장
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"  # 다른 사이트에서 보낸 POST에는 출입증을 안 붙임
# Render(배포 서버)에서는 출입증을 HTTPS(자물쇠 연결)로만 보내기. 내 컴퓨터(http://localhost)에서는 끔
# RENDER 환경변수는 Render가 알아서 "true"로 넣어 줌
app.config["SESSION_COOKIE_SECURE"] = os.environ.get("RENDER") == "true"
app.config["MAX_CONTENT_LENGTH"] = 1024 * 1024  # 한 번에 받는 내용은 1MB까지 (거대한 글로 서버·DB 채우기 방지)

IDLE_LIMIT = 30 * 60  # '로그인 상태 유지'를 안 했으면 30분 동안 안 쓰면 로그아웃

# 화면에 안 보이는 글자 (폭 0 공백 등). strip()으로는 안 지워져서 따로 빼기
INVISIBLE = "\u200b\u200c\u200d\u2060\ufeff"


def clean_text(value):
    """앞뒤의 공백과 안 보이는 글자를 빼기 (공백과 안 보이는 글자가 섞여 있어도 다 빠질 때까지 반복)"""
    before = None
    while value != before:
        before = value
        value = value.strip().strip(INVISIBLE)
    return value


def from_cloudflare():
    """Cloudflare(frontend/worker.js)를 거쳐 온 요청이면 True → 같은 주소의 /app에 React 화면이 있음"""
    return request.headers.get("X-React-App") == "1"


@app.context_processor
def menu_links():
    """메뉴의 투두·챗봇 링크: Cloudflare 주소에서는 React 화면(/app)으로, 아니면 Flask 화면으로
    챗봇은 React 화면에만 있어서, Flask만 쓸 때(Render 주소·내 컴퓨터 5050)는 챗봇 링크를 숨김 (None)"""
    if from_cloudflare():
        return {"todo_url": "/app", "chat_url": "/app/chat"}
    return {"todo_url": "/todos", "chat_url": None}


def next_url():
    """로그인한 뒤 갈 주소: React 화면에서 ?next=/app...로 왔으면 거기로, 아니면 홈
    /app으로 시작하는 정해진 모양만 허락 (다른 사이트 주소로 보내는 속임수 막기)"""
    target = request.args.get("next", "")
    if from_cloudflare() and re.fullmatch(r"/app(/[A-Za-z0-9_-]+)*/?", target):
        return target
    return "/"


def is_bad_text(value):
    """DB에 저장할 수 없는 글자가 있으면 True
    - NUL(\\x00): PostgreSQL 글자 칸에 못 넣음
    - 짝 없는 서로게이트(\\ud800 등): UTF-8로 바꿀 수 없음 (JSON으로만 보낼 수 있음)
    JSON 안쪽(사전·목록 속)까지 봄. 아주 깊은 JSON에도 터지지 않게 재귀 대신 '할 일 더미(stack)'로 하나씩 꺼내 보기"""
    stack = [value]
    while stack:
        item = stack.pop()
        if isinstance(item, str):
            if "\x00" in item:
                return True
            try:
                item.encode("utf-8")
            except UnicodeEncodeError:
                return True
        elif isinstance(item, dict):
            stack.extend(item.keys())
            stack.extend(item.values())
        elif isinstance(item, list):
            stack.extend(item)
    return False


@app.before_request
def reject_bad_text():
    """주소·폼·JSON에 저장할 수 없는 글자가 있으면 처리하기 전에 400 (그냥 두면 DB에서 500)"""
    values = [v for _, vs in request.values.lists() for v in vs]
    if request.is_json:
        values.append(request.get_json(silent=True))
    if any(is_bad_text(v) for v in values):
        abort(400)


@app.before_request
def logout_if_idle():
    """'로그인 상태 유지'를 안 한 로그인은 오래 안 쓰면 서버가 로그아웃시키기
    (브라우저가 출입증을 안 지우고 남겨 둬도 서버에서 막기 위해)"""
    if "user_id" in session and not session.permanent:
        now = time.time()
        if now - session.get("last_seen", 0) > IDLE_LIMIT:
            session.clear()
        else:
            session["last_seen"] = now


@app.before_request
def logout_if_user_gone():
    """출입증의 회원이 DB에 없으면 (DB를 새로 만들었을 때 등) 로그아웃시키기.
    그냥 두면 글쓰기·할 일 추가에서 서버 에러(500)가 남"""
    if "user_id" in session and request.endpoint != "static":
        with get_conn() as conn:
            user = conn.execute(
                "SELECT 1 FROM users WHERE id = %s", (session["user_id"],)
            ).fetchone()
        if user is None:
            session.clear()


def login_required(view):
    """로그인 안 한 사람은 로그인 화면으로 보내는 문지기"""
    @wraps(view)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return redirect("/login")
        return view(*args, **kwargs)
    return wrapper


def api_login_required(view):
    """API용 문지기: 로그인 안 했으면 로그인 화면 대신 401 + JSON"""
    @wraps(view)
    def wrapper(*args, **kwargs):
        if "user_id" not in session:
            return jsonify({"error": "로그인이 필요합니다."}), 401
        return view(*args, **kwargs)
    return wrapper


@app.route("/")
def home():
    return render_template("index.html")


@app.route("/signup", methods=["GET", "POST"])
def signup():
    if "user_id" in session:   # 이미 로그인했으면 가입 화면이 필요 없음
        return redirect("/")

    errors = {}   # 에러를 담을 빈 상자 {"칸 이름": "메시지"}
    form = {}     # 사용자가 입력했던 값 (다시 채워 주려고)

    if request.method == "POST":
        form = request.form
        # .get(칸, ""): 칸이 아예 없이 와도 500 대신 빈 값으로 검사
        username = form.get("username", "")                  # 아이디는 쓴 그대로 (공백이 있으면 아래 검사에서 거절)
        password = form.get("password", "")                  # 비밀번호는 공백도 글자라서 그대로
        password_confirm = form.get("password_confirm", "")
        nickname = clean_text(form.get("nickname", ""))      # 공백·안 보이는 글자만 있는 닉네임 막기

        if not re.fullmatch(r"[A-Za-z0-9]{4,20}", username):
            errors["username"] = "아이디는 영문/숫자 4~20자로 입력해 주세요."

        if len(password) < 8 or not re.search(r"[A-Za-z]", password) or not re.search(r"[0-9]", password):
            errors["password"] = "비밀번호는 영문과 숫자를 포함해 8자 이상이어야 합니다."

        if password != password_confirm:
            errors["password_confirm"] = "비밀번호가 일치하지 않습니다."

        if not (2 <= len(nickname) <= 10):
            errors["nickname"] = "닉네임은 2~10자로 입력해 주세요."

        if not errors:
            with get_conn() as conn:
                # 1) 같은 아이디가 이미 있는지 확인
                #    대소문자만 다른 아이디(Test1234 / test1234)도 사칭 방지를 위해 '이미 있음'으로 봄
                exists = conn.execute(
                    "SELECT id FROM users WHERE lower(username) = lower(%s)", (username,)
                ).fetchone()

                if exists:
                    errors["username"] = "이미 사용 중인 아이디입니다."
                else:
                    # 2) 비밀번호는 해시로 바꿔서 저장
                    try:
                        conn.execute(
                            "INSERT INTO users (username, password, nickname) VALUES (%s, %s, %s)",
                            (username, generate_password_hash(password), nickname),
                        )
                    except psycopg.errors.UniqueViolation:
                        # 위 검사와 저장 사이에 누가 같은 아이디로 먼저 가입한 경우 (동시에 가입)
                        errors["username"] = "이미 사용 중인 아이디입니다."
                    else:
                        return redirect("/login")

    return render_template("signup.html", errors=errors, form=form)


@app.route("/login", methods=["GET", "POST"])
def login():
    if "user_id" in session:   # 이미 로그인했으면 로그인 화면이 필요 없음
        return redirect(next_url())

    error = None
    username = ""

    if request.method == "POST":
        username = request.form.get("username", "")   # 쓴 그대로: 대소문자·공백까지 정확히 같아야 로그인
        password = request.form.get("password", "")

        with get_conn() as conn:
            user = conn.execute(
                "SELECT id, password, nickname FROM users WHERE username = %s",
                (username,),
            ).fetchone()

        # user = (id, 해시된 비밀번호, 닉네임)  또는  None
        if user and check_password_hash(user["password"], password):
            session.clear()   # 전에 쓰던 출입증 내용(다른 계정 정보 등)은 비우고 새로
            session["user_id"] = user["id"]
            session["nickname"] = user["nickname"]
            session.permanent = "remember" in request.form
            session["last_seen"] = time.time()
            return redirect(next_url())   # React 화면에서 왔으면 그 화면으로 돌아가기

        error = "아이디 또는 비밀번호가 올바르지 않습니다."

    return render_template("login.html", error=error, username=username)


@app.route("/logout", methods=["POST"])   # POST만: 다른 사이트의 링크·이미지로 몰래 로그아웃 못 시키게
def logout():
    session.clear()   # 출입증 내용 전부 지우기
    return redirect("/")


@app.route("/posts/new", methods=["GET", "POST"])
@login_required
def post_new():
    errors = {}
    form = {}

    if request.method == "POST":
        form = request.form
        title = clean_text(form.get("title", ""))
        content = clean_text(form.get("content", ""))

        if not (1 <= len(title) <= 100):
            errors["title"] = "제목은 1~100자로 입력해 주세요."
        if len(content) < 1:
            errors["content"] = "내용을 입력해 주세요."

        if not errors:
            user_id = session["user_id"]
            with get_conn() as conn:
                # 저장 버튼을 두 번 눌러도 글은 하나만: 같은 사람의 글 저장은 한 번에 하나씩 하고,
                # 1분 안에 똑같은 글을 이미 저장했으면 새로 만들지 않고 그 글로 보내기
                conn.execute("SELECT pg_advisory_xact_lock(3, %s)", (user_id,))
                post = conn.execute(
                    """
                    SELECT id FROM posts
                    WHERE user_id = %s AND title = %s AND content = %s
                      AND created_at > NOW() - INTERVAL '1 minute'
                    ORDER BY id LIMIT 1
                    """,
                    (user_id, title, content),
                ).fetchone()
                if post is None:
                    post = conn.execute(
                        "INSERT INTO posts (user_id, title, content) VALUES (%s, %s, %s) RETURNING id",
                        (user_id, title, content),
                    ).fetchone()
            return redirect(f"/posts/{post['id']}")

    return render_template("post_form.html", errors=errors, form=form)


@app.route("/posts/<int:post_id>")
def post_detail(post_id):
    viewed = session.get("viewed", [])   # 이 브라우저에서 이미 본 글 번호들
    with get_conn() as conn:
        # 조회수 +1: 처음 볼 때만, 내 글은 빼고
        if post_id not in viewed:
            counted = conn.execute(
                "UPDATE posts SET views = views + 1 WHERE id = %s AND user_id <> %s RETURNING id",
                (post_id, session.get("user_id", 0)),
            ).fetchone()
            if counted:
                session["viewed"] = (viewed + [post_id])[-100:]  # 출입증이 너무 커지지 않게 최근 100개만

        # 글 + 작성자 닉네임 가져오기 (JOIN!)
        post = conn.execute(
            """
            SELECT posts.id, posts.title, posts.content, posts.views,
                   posts.created_at, posts.user_id, users.nickname
            FROM posts JOIN users ON posts.user_id = users.id
            WHERE posts.id = %s
            """,
            (post_id,),
        ).fetchone()
        like = like_info(conn, post_id)   # 좋아요 개수, 내가 눌렀는지

    if post is None:
        abort(404)

    return render_template("post_detail.html", post=post, like=like)


@app.route("/posts")
def post_list():
    per_page = 10
    page = request.args.get("page", 1, type=int)  # 주소의 ?page=2 → 2 (없으면·숫자가 아니면 1)

    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) AS cnt FROM posts").fetchone()["cnt"]
        total_pages = max(1, (total + per_page - 1) // per_page)  # 전체 페이지 수 (올림)

        # 없는 페이지(0, -5, 999, 아주 큰 수)는 가까운 진짜 페이지 주소로 보내기
        if page < 1 or page > total_pages:
            return redirect(f"/posts?page={1 if page < 1 else total_pages}")

        posts = conn.execute(
            """
            SELECT posts.id, posts.title, posts.created_at, users.nickname
            FROM posts JOIN users ON posts.user_id = users.id
            ORDER BY posts.id DESC
            LIMIT %s OFFSET %s
            """,
            (per_page, (page - 1) * per_page),
        ).fetchall()

    return render_template("post_list.html", posts=posts, page=page, total_pages=total_pages)


@app.route("/posts/<int:post_id>/edit", methods=["GET", "POST"])
@login_required
def post_edit(post_id):
    with get_conn() as conn:
        post = conn.execute(
            "SELECT id, user_id, title, content FROM posts WHERE id = %s", (post_id,)
        ).fetchone()

    if post is None:
        abort(404)
    if post["user_id"] != session["user_id"]:
        abort(403)  # 주인이 아니면 금지!

    errors = {}
    form = post  # 처음엔 원래 글 내용을 칸에 채워 줘요

    if request.method == "POST":
        form = request.form
        title = clean_text(form.get("title", ""))
        content = clean_text(form.get("content", ""))

        if not (1 <= len(title) <= 100):
            errors["title"] = "제목은 1~100자로 입력해 주세요."
        if len(content) < 1:
            errors["content"] = "내용을 입력해 주세요."

        if not errors:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE posts SET title = %s, content = %s WHERE id = %s AND user_id = %s",
                    (title, content, post_id, session["user_id"]),
                )
            return redirect(f"/posts/{post_id}")

    return render_template("post_form.html", errors=errors, form=form, heading="글 수정")


@app.route("/posts/<int:post_id>/delete", methods=["POST"])
@login_required
def post_delete(post_id):
    with get_conn() as conn:
        post = conn.execute("SELECT user_id FROM posts WHERE id = %s", (post_id,)).fetchone()
        if post is None:
            abort(404)
        if post["user_id"] != session["user_id"]:
            abort(403)
        conn.execute("DELETE FROM posts WHERE id = %s", (post_id,))

    return redirect("/posts")


@app.route("/todos")
@login_required
def todo_page():
    """투두 화면 틀만 보내기. 목록·추가·체크·수정·삭제는 static/todos.js가 /api/todos로 처리"""
    return render_template("todos.html")


@app.route("/chat")
def chat_page():
    """예전 Flask 챗봇 주소: 챗봇은 React 화면(/app/chat)으로 옮김 (R5-3)"""
    return redirect("/app/chat")


# ---------- 투두 API (JavaScript용, JSON으로 주고받기) ----------

DUPLICATE_SQL = (
    "SELECT 1 FROM todos "
    "WHERE user_id = %s AND content = %s AND is_done = FALSE AND id <> %s"
)

# 화면에 돌려줄 칸들. 마감일은 "2026-12-24" 모양 글자로 (그냥 두면 jsonify가 "Thu, 24 Dec…"로 바꿈)
TODO_COLUMNS = "id, content, is_done, to_char(due_date, 'YYYY-MM-DD') AS due_date, sort_order"
BAD_DUE_DATE = "마감일이 올바른 날짜가 아닙니다."

# 같은 사람의 투두 저장은 한 번에 하나씩 (빠른 연속 클릭으로 중복이 생기지 않게)
LOCK_SQL = "SELECT pg_advisory_xact_lock(1, %s)"


def read_json():
    """요청 본문(JSON)을 사전(dict)으로 꺼내기. 사전이 아니면 None"""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def clean_content(value):
    """할 일 내용 검사: 글자이고, 앞뒤 공백·안 보이는 글자를 빼고 1~200자면 그 글자, 아니면 None"""
    if not isinstance(value, str):
        return None
    value = clean_text(value)
    return value if 1 <= len(value) <= 200 else None


def read_due_date(value):
    """마감일 검사: "2026-12-24" 같은 글자면 날짜로, 비었으면(None, "") None = 마감일 없음
    없는 날짜(2월 30일)나 글자가 아닌 값이면 ValueError"""
    if value is None or value == "":
        return None
    if not isinstance(value, str):
        raise ValueError(BAD_DUE_DATE)
    return date.fromisoformat(value)   # 없는 날짜면 여기서 ValueError


@app.route("/api/todos")
@api_login_required
def api_todo_list():
    user_id = session["user_id"]
    status = request.args.get("filter", "all")
    sql = f"SELECT {TODO_COLUMNS} FROM todos WHERE user_id = %s"
    if status == "active":
        sql += " AND is_done = FALSE"
    elif status == "done":
        sql += " AND is_done = TRUE"
    sql += " ORDER BY sort_order, id"   # 내가 정한 순서, 숫자가 같으면 만든 순서

    with get_conn() as conn:
        todos = conn.execute(sql, (user_id,)).fetchall()
        counts = conn.execute(
            """
            SELECT COUNT(*) FILTER (WHERE is_done = FALSE) AS remaining,
                   COUNT(*) FILTER (WHERE is_done = TRUE)  AS done,
                   COUNT(*)                                AS total
            FROM todos WHERE user_id = %s
            """,
            (user_id,),
        ).fetchone()

    return jsonify({"todos": todos, **counts})

@app.route("/api/todos", methods=["POST"])
@api_login_required
def api_todo_add():
    data = read_json()
    if data is None:
        return jsonify({"error": "잘못된 요청입니다."}), 400
    content = clean_content(data.get("content"))
    if content is None:
        return jsonify({"error": "할 일을 1~200자로 입력해 주세요."}), 400
    try:
        due_date = read_due_date(data.get("due_date"))   # 안 보내면 None (마감일 없음)
    except ValueError:
        return jsonify({"error": BAD_DUE_DATE}), 400
    user_id = session["user_id"]

    with get_conn() as conn:
        conn.execute(LOCK_SQL, (user_id,))
        if conn.execute(DUPLICATE_SQL, (user_id, content, 0)).fetchone():
            return jsonify({"error": "이미 같은 할 일이 있습니다."}), 409
        # 순서는 내 할 일 중 가장 큰 숫자 + 1 → 새 할 일은 맨 아래로 (하나도 없으면 1)
        todo = conn.execute(
            "INSERT INTO todos (user_id, content, due_date, sort_order) VALUES (%s, %s, %s, "
            "(SELECT COALESCE(MAX(sort_order), 0) + 1 FROM todos WHERE user_id = %s)) "
            f"RETURNING {TODO_COLUMNS}",
            (user_id, content, due_date, user_id),
        ).fetchone()

    return jsonify({"todo": todo}), 201


@app.route("/api/todos/<int:todo_id>", methods=["PATCH"])
@api_login_required
def api_todo_update(todo_id):
    data = read_json()
    if data is None or not ("content" in data or "is_done" in data or "due_date" in data):
        return jsonify({"error": "잘못된 요청입니다."}), 400
    user_id = session["user_id"]

    with get_conn() as conn:
        conn.execute(LOCK_SQL, (user_id,))
        todo = conn.execute(
            "SELECT content, is_done, due_date FROM todos WHERE id = %s AND user_id = %s",
            (todo_id, user_id),
        ).fetchone()
        if todo is None:
            return jsonify({"error": "할 일을 찾을 수 없습니다."}), 404

        # 바꿀 값만 바꾸고, 안 보낸 값은 원래 값 그대로
        content = todo["content"]
        is_done = todo["is_done"]
        due_date = todo["due_date"]
        if "content" in data:
            content = clean_content(data["content"])
            if content is None:
                return jsonify({"error": "할 일을 1~200자로 입력해 주세요."}), 400
        if "is_done" in data:
            if not isinstance(data["is_done"], bool):
                return jsonify({"error": "is_done은 true 또는 false여야 합니다."}), 400
            is_done = data["is_done"]
        if "due_date" in data:
            try:
                due_date = read_due_date(data["due_date"])   # 빈칸을 보내면 마감일 지우기
            except ValueError:
                return jsonify({"error": BAD_DUE_DATE}), 400

        # 결과가 '진행 중'이면 같은 내용이 또 있는지 검사 (체크 해제할 때도!)
        if not is_done and conn.execute(DUPLICATE_SQL, (user_id, content, todo_id)).fetchone():
            return jsonify({"error": "이미 같은 할 일이 있습니다."}), 409

        todo = conn.execute(
            "UPDATE todos SET content = %s, is_done = %s, due_date = %s WHERE id = %s AND user_id = %s "
            f"RETURNING {TODO_COLUMNS}",
            (content, is_done, due_date, todo_id, user_id),
        ).fetchone()

    return jsonify({"todo": todo})


@app.route("/api/todos/<int:todo_id>", methods=["DELETE"])
@api_login_required
def api_todo_delete(todo_id):
    with get_conn() as conn:
        deleted = conn.execute(
            "DELETE FROM todos WHERE id = %s AND user_id = %s RETURNING id",
            (todo_id, session["user_id"]),
        ).fetchone()

    if deleted is None:
        return jsonify({"error": "할 일을 찾을 수 없습니다."}), 404
    return jsonify({"ok": True})


@app.route("/api/todos/done", methods=["DELETE"])
@api_login_required
def api_todo_delete_done():
    """완료한 내 할 일 한꺼번에 지우기. 지운 번호들을 돌려줌 (화면이 그 줄들만 빼게)"""
    with get_conn() as conn:
        rows = conn.execute(
            "DELETE FROM todos WHERE user_id = %s AND is_done = TRUE RETURNING id",
            (session["user_id"],),
        ).fetchall()
    return jsonify({"deleted": [row["id"] for row in rows]})


@app.route("/api/todos/order", methods=["PUT"])
@api_login_required
def api_todo_order():
    """순서 바꾸기. {"ids": [3, 1, 2]} = 3번이 맨 위. 저장한 순서를 돌려줌"""
    data = read_json()
    ids = data.get("ids") if data else None
    # type(i) is int: 숫자만 (True도 파이썬에서는 숫자 취급이라 type으로 정확히 검사)
    if not isinstance(ids, list) or not all(type(i) is int for i in ids):
        return jsonify({"error": "잘못된 요청입니다."}), 400
    user_id = session["user_id"]

    with get_conn() as conn:
        conn.execute(LOCK_SQL, (user_id,))
        rows = conn.execute(
            "SELECT id FROM todos WHERE user_id = %s ORDER BY sort_order, id", (user_id,)
        ).fetchall()
        mine = [row["id"] for row in rows]
        mine_set, sent = set(mine), set(ids)
        # 남의 것·지워진 번호는 빼고, 안 보낸 내 할 일(다른 창에서 추가한 것)은 뒤에 그대로 붙이기
        # dict.fromkeys: 같은 번호가 두 번 오면 하나만 (순서는 유지)
        new_order = [i for i in dict.fromkeys(ids) if i in mine_set]
        new_order += [i for i in mine if i not in sent]
        # 번호 목록을 1, 2, 3…과 짝지어서 한 번에 저장
        conn.execute(
            """
            UPDATE todos SET sort_order = o.n
            FROM unnest(%s::int[]) WITH ORDINALITY AS o(id, n)
            WHERE todos.id = o.id AND todos.user_id = %s
            """,
            (new_order, user_id),
        )
    return jsonify({"ids": new_order})


# ---------- 챗봇 API (JavaScript용) ----------

CHAT_MAX_LENGTH = 500   # 사용자 메시지 최대 글자 수
CHAT_HISTORY = 100      # 화면에 불러오는 최근 대화 수
CHAT_TODOS = 10         # 봇이 한 번에 알려 주는 할 일 수 (더 있으면 '외 N개')
CHAT_POSTS = 3          # 봇이 알려 주는 게시판 최신 글 수
AI_CONTEXT = 20         # AI에게 같이 보내는 최근 대화 수 (앞의 말을 기억하게, 너무 많으면 느리고 비쌈)
CHAT_PER_MINUTE = 10    # 한 사람이 1분에 보낼 수 있는 메시지 수 (AI 무료 한도·요금 아끼기)
ROOM_TITLE_LENGTH = 30  # 방 이름 = 첫 메시지의 앞 30자
AI_FAILED = "AI가 지금 대답하지 못했어요. 잠시 후 다시 시도해 주세요."
ROOM_NOT_FOUND = "대화방을 찾을 수 없습니다."

# 같은 사람의 '방 만들기'는 한 번에 하나씩 (동시에 두 번 보내도 방이 두 개 생기지 않게)
# 앞의 1은 투두 자물쇠, 2는 챗봇 방 자물쇠 (서로 다른 자물쇠)
ROOM_LOCK_SQL = "SELECT pg_advisory_xact_lock(2, %s)"


def latest_room_id(conn, user_id):
    """내 가장 최근 대화방 번호 (방이 하나도 없으면 None)"""
    room = conn.execute(
        "SELECT id FROM chat_rooms WHERE user_id = %s ORDER BY id DESC LIMIT 1",
        (user_id,),
    ).fetchone()
    return room["id"] if room else None


def is_my_room(conn, user_id, room_id):
    """내 방이면 True (다른 사람 방이거나 없는 방이면 False)"""
    room = conn.execute(
        "SELECT 1 FROM chat_rooms WHERE id = %s AND user_id = %s",
        (room_id, user_id),
    ).fetchone()
    return room is not None


def room_is_empty(conn, room_id):
    """방에 대화가 하나도 없으면 True"""
    message = conn.execute(
        "SELECT 1 FROM chat_messages WHERE room_id = %s LIMIT 1", (room_id,)
    ).fetchone()
    return message is None


def recent_messages(conn, room_id, limit):
    """방의 최근 대화 limit개를 오래된 것부터"""
    # 안쪽: 최신 limit개를 고르고 (DESC + LIMIT) → 바깥: 다시 오래된 순서로 (위에서 아래로 읽게)
    return conn.execute(
        """
        SELECT id, role, content FROM (
            SELECT id, role, content FROM chat_messages
            WHERE room_id = %s
            ORDER BY id DESC
            LIMIT %s
        ) AS recent
        ORDER BY id
        """,
        (room_id, limit),
    ).fetchall()


def make_title(content):
    """메시지로 방 이름 만들기: 줄바꿈·여러 칸 공백은 한 칸으로, 앞 30자만"""
    return " ".join(content.split())[:ROOM_TITLE_LENGTH]


@app.route("/api/chat/rooms")
@api_login_required
def api_room_list():
    """내 대화방 목록 (최근에 만든 방이 위로)"""
    with get_conn() as conn:
        rooms = conn.execute(
            "SELECT id, title FROM chat_rooms WHERE user_id = %s ORDER BY id DESC",
            (session["user_id"],),
        ).fetchall()
    return jsonify({"rooms": rooms})


@app.route("/api/chat/rooms", methods=["POST"])
@api_login_required
def api_room_create():
    """새 대화방 만들기. 가장 최근 방이 아직 비어 있으면 새로 만들지 않고 그 방을 돌려줌
    ('새 대화' 버튼 연타로 빈 방이 잔뜩 생기지 않게)"""
    user_id = session["user_id"]
    with get_conn() as conn:
        conn.execute(ROOM_LOCK_SQL, (user_id,))
        room_id = latest_room_id(conn, user_id)
        if room_id is not None and room_is_empty(conn, room_id):
            room = conn.execute(
                "SELECT id, title FROM chat_rooms WHERE id = %s", (room_id,)
            ).fetchone()
            return jsonify({"room": room}), 200      # 200 = 이미 있는 방
        room = conn.execute(
            "INSERT INTO chat_rooms (user_id) VALUES (%s) RETURNING id, title",
            (user_id,),
        ).fetchone()
    return jsonify({"room": room}), 201              # 201 = 새로 만듦


@app.route("/api/chat/rooms/<int:room_id>")
@api_login_required
def api_room_messages(room_id):
    """내 방 하나의 대화 중 최근 100개를 오래된 것부터"""
    with get_conn() as conn:
        if not is_my_room(conn, session["user_id"], room_id):
            return jsonify({"error": ROOM_NOT_FOUND}), 404   # 남의 방도 '없음'으로 (있는지조차 안 알려 줌)
        messages = recent_messages(conn, room_id, CHAT_HISTORY)
    return jsonify({"messages": messages})


@app.route("/api/chat/rooms/<int:room_id>", methods=["POST"])
@api_login_required
def api_room_send(room_id):
    """내 방 하나에 메시지 보내기"""
    return send_chat(room_id)


@app.route("/api/chat/rooms/<int:room_id>", methods=["DELETE"])
@api_login_required
def api_room_delete(room_id):
    """내 방 지우기. 방의 대화도 같이 지워짐 (chat_messages의 ON DELETE CASCADE)
    남의 방·없는 방은 404 (남의 방이 있는지조차 안 알려 줌)"""
    with get_conn() as conn:
        deleted = conn.execute(
            "DELETE FROM chat_rooms WHERE id = %s AND user_id = %s RETURNING id",
            (room_id, session["user_id"]),
        ).fetchone()
    if deleted is None:
        return jsonify({"error": ROOM_NOT_FOUND}), 404
    return jsonify({"ok": True})


def send_chat(room_id):
    """내 방(room_id)에 보내기: 메시지 검사 → AI(또는 규칙 봇) 답 받기 → 내 말 + 봇 답 저장 → 둘 다 돌려주기"""
    data = read_json()
    if data is None:
        return jsonify({"error": "잘못된 요청입니다."}), 400
    content = data.get("content")
    if not isinstance(content, str) or not clean_text(content):
        return jsonify({"error": "메시지를 입력해 주세요."}), 400
    content = clean_text(content)
    if len(content) > CHAT_MAX_LENGTH:
        return jsonify({"error": f"메시지는 {CHAT_MAX_LENGTH}자까지 보낼 수 있어요."}), 400

    user_id = session["user_id"]
    with get_conn() as conn:
        if not is_my_room(conn, user_id, room_id):
            return jsonify({"error": ROOM_NOT_FOUND}), 404

        # 1분 동안 보낸 메시지가 너무 많으면 막기 (429 = 너무 많이 보냄, 모든 방을 합쳐서 셈)
        recent = conn.execute(
            """
            SELECT COUNT(*) AS cnt FROM chat_messages
            WHERE user_id = %s AND role = 'user' AND created_at > NOW() - INTERVAL '1 minute'
            """,
            (user_id,),
        ).fetchone()["cnt"]
        if recent >= CHAT_PER_MINUTE:
            return jsonify({"error": "메시지를 너무 빨리 보내고 있어요. 1분 뒤에 다시 시도해 주세요."}), 429

        # 봇이 '할 일' 질문에 답할 때 쓸 내 할 일 개수
        todo_counts = conn.execute(
            """
            SELECT COUNT(*) FILTER (WHERE is_done = FALSE) AS remaining,
                   COUNT(*) FILTER (WHERE is_done = TRUE)  AS done
            FROM todos WHERE user_id = %s
            """,
            (user_id,),
        ).fetchone()

        # "내 할 일 알려줘": 안 끝낸 내 할 일 읽기 (물어봤을 때만, 아니면 None)
        todos = None
        if wants_todos(content):
            todos = conn.execute(
                "SELECT content FROM todos WHERE user_id = %s AND is_done = FALSE "
                "ORDER BY sort_order, id LIMIT %s",
                (user_id, CHAT_TODOS),
            ).fetchall()

        # "최근 게시글 알려줘": 게시판 최신 글 읽기 (물어봤을 때만, 아니면 None)
        posts = None
        if wants_posts(content):
            posts = conn.execute(
                """
                SELECT posts.title, posts.created_at, users.nickname
                FROM posts JOIN users ON posts.user_id = users.id
                ORDER BY posts.id DESC LIMIT %s
                """,
                (CHAT_POSTS,),
            ).fetchall()

        # AI가 앞의 말을 기억하게 이 방의 최근 대화 (다른 방 이야기는 섞지 않기)
        history = recent_messages(conn, room_id, AI_CONTEXT)

    # AI를 기다리는 몇 초 동안 DB 연결을 붙잡고 있지 않게, with 블록 밖에서 물어보기
    if ai_enabled():
        reply = ai_reply(
            history + [{"role": "user", "content": content}], session["nickname"], todo_counts, todos, posts
        )
        if reply is None:
            # 실패하면 아무것도 저장하지 않음 → 화면에는 안내 문구, 쓴 글은 입력칸에 남음
            return jsonify({"error": AI_FAILED}), 503
    else:
        reply = rule_reply(content, session["nickname"], todo_counts, todos, posts)   # 키가 없으면 규칙 봇

    with get_conn() as conn:
        # with 블록 안이라 이름 짓기·메시지 저장이 전부 되거나 전부 안 됨
        # AI를 기다리는 사이 방이 지워졌을 수 있어서 다시 확인
        # FOR KEY SHARE: 저장하는 동안 방이 지워지지 않게 붙잡기 (안 그러면 '없는 방의 메시지'가 되어 500 에러)
        room = conn.execute(
            "SELECT 1 FROM chat_rooms WHERE id = %s AND user_id = %s FOR KEY SHARE",
            (room_id, user_id),
        ).fetchone()
        if room is None:
            return jsonify({"error": ROOM_NOT_FOUND}), 404

        # 방의 첫 메시지면 방 이름을 내 메시지로 ('새 대화'만 잔뜩 있으면 구별이 안 되니까)
        if room_is_empty(conn, room_id):
            conn.execute(
                "UPDATE chat_rooms SET title = %s WHERE id = %s",
                (make_title(content), room_id),
            )

        # 내 메시지와 봇 답을 한 번에 저장
        messages = conn.execute(
            """
            INSERT INTO chat_messages (user_id, room_id, role, content)
            VALUES (%s, %s, 'user', %s), (%s, %s, 'bot', %s)
            RETURNING id, role, content
            """,
            (user_id, room_id, content, user_id, room_id, reply),
        ).fetchall()

    messages.sort(key=lambda m: m["id"])   # 번호 순서(내 말 → 봇 말)로 확실하게
    return jsonify({"room_id": room_id, "messages": messages}), 201



# ---------- 댓글 API (JavaScript용, R5-5) ----------

COMMENT_MAX_LENGTH = 500   # 댓글 최대 글자 수 (schema.sql의 VARCHAR(500)과 같게)
COMMENT_PER_MINUTE = 10    # 한 사람이 1분에 쓸 수 있는 댓글 수 (도배 막기)
POST_NOT_FOUND = "글을 찾을 수 없습니다."
COMMENT_NOT_FOUND = "댓글을 찾을 수 없습니다."


def comment_json(row):
    """DB의 댓글 한 줄 → 화면에 보낼 모양
    mine: 내가 쓴 댓글이면 True (화면에서 삭제 버튼을 보여 줄지 정할 때 씀)"""
    return {
        "id": row["id"],
        "nickname": row["nickname"],
        "content": row["content"],
        "created_at": row["created_at"].strftime("%Y-%m-%d %H:%M"),
        "mine": row["user_id"] == session.get("user_id"),
    }


@app.route("/api/posts/<int:post_id>/comments")
def api_comment_list(post_id):
    """글 하나의 댓글 목록 (오래된 것부터). 글처럼 로그인 안 해도 볼 수 있음"""
    with get_conn() as conn:
        post = conn.execute("SELECT 1 FROM posts WHERE id = %s", (post_id,)).fetchone()
        if post is None:
            return jsonify({"error": POST_NOT_FOUND}), 404
        # 댓글 + 쓴 사람 닉네임 (글 상세처럼 JOIN)
        rows = conn.execute(
            """
            SELECT comments.id, comments.user_id, comments.content, comments.created_at, users.nickname
            FROM comments JOIN users ON comments.user_id = users.id
            WHERE comments.post_id = %s
            ORDER BY comments.id
            """,
            (post_id,),
        ).fetchall()
    return jsonify({"comments": [comment_json(row) for row in rows]})


@app.route("/api/posts/<int:post_id>/comments", methods=["POST"])
@api_login_required
def api_comment_create(post_id):
    """댓글 쓰기: 로그인한 사람만, 공백·안 보이는 글자만 있으면 안 됨, 500자까지"""
    data = read_json()
    if data is None:
        return jsonify({"error": "잘못된 요청입니다."}), 400
    content = data.get("content")
    if not isinstance(content, str) or not clean_text(content):
        return jsonify({"error": "댓글을 입력해 주세요."}), 400
    content = clean_text(content)
    if len(content) > COMMENT_MAX_LENGTH:
        return jsonify({"error": f"댓글은 {COMMENT_MAX_LENGTH}자까지 쓸 수 있어요."}), 400

    user_id = session["user_id"]
    with get_conn() as conn:
        # FOR KEY SHARE: 댓글을 저장하는 동안 이 글이 지워지지 않게 잠깐 붙잡기
        # (안 그러면 그 사이에 글이 지워졌을 때 '없는 글의 댓글'이 되어 500 에러)
        post = conn.execute(
            "SELECT 1 FROM posts WHERE id = %s FOR KEY SHARE", (post_id,)
        ).fetchone()
        if post is None:
            return jsonify({"error": POST_NOT_FOUND}), 404

        # 1분 동안 쓴 댓글이 너무 많으면 막기 (429 = 너무 많이 보냄)
        recent = conn.execute(
            """
            SELECT COUNT(*) AS cnt FROM comments
            WHERE user_id = %s AND created_at > NOW() - INTERVAL '1 minute'
            """,
            (user_id,),
        ).fetchone()["cnt"]
        if recent >= COMMENT_PER_MINUTE:
            return jsonify({"error": "댓글을 너무 빨리 쓰고 있어요. 1분 뒤에 다시 시도해 주세요."}), 429

        row = conn.execute(
            """
            INSERT INTO comments (post_id, user_id, content) VALUES (%s, %s, %s)
            RETURNING id, user_id, content, created_at
            """,
            (post_id, user_id, content),
        ).fetchone()

    row["nickname"] = session["nickname"]   # 방금 쓴 사람 = 나
    return jsonify({"comment": comment_json(row)}), 201


@app.route("/api/comments/<int:comment_id>", methods=["DELETE"])
@api_login_required
def api_comment_delete(comment_id):
    """댓글 지우기: 내가 쓴 댓글만 (글 삭제와 같이, 남의 것이면 403)"""
    with get_conn() as conn:
        comment = conn.execute(
            "SELECT user_id FROM comments WHERE id = %s", (comment_id,)
        ).fetchone()
        if comment is None:
            return jsonify({"error": COMMENT_NOT_FOUND}), 404
        if comment["user_id"] != session["user_id"]:
            return jsonify({"error": "내가 쓴 댓글만 지울 수 있습니다."}), 403
        conn.execute("DELETE FROM comments WHERE id = %s", (comment_id,))
    return jsonify({"ok": True})


# ---------- 좋아요 API (JavaScript용, S3) ----------
def like_info(conn, post_id):
    """글 하나의 좋아요: {"count": 개수, "liked": 내가 눌렀으면 True}"""
    return conn.execute(
        """
        SELECT COUNT(*) AS count,
               COUNT(*) FILTER (WHERE user_id = %s) > 0 AS liked
        FROM post_likes WHERE post_id = %s
        """,
        (session.get("user_id", 0), post_id),   # 로그인 안 했으면 0 (0번 회원은 없으니 liked는 False)
    ).fetchone()


@app.route("/api/posts/<int:post_id>/like", methods=["PUT", "DELETE"])
@api_login_required
def api_post_like(post_id):
    """PUT = 좋아요, DELETE = 좋아요 취소. 바뀐 개수와 상태를 돌려줌
    여러 번 보내도 결과가 같음 (두 번 눌러도 1개, 없는 걸 취소해도 에러 아님)"""
    user_id = session["user_id"]
    with get_conn() as conn:
        # FOR KEY SHARE: 저장하는 동안 글이 지워지지 않게 잠깐 붙잡기 (댓글 쓰기와 같은 방법)
        post = conn.execute(
            "SELECT 1 FROM posts WHERE id = %s FOR KEY SHARE", (post_id,)
        ).fetchone()
        if post is None:
            return jsonify({"error": POST_NOT_FOUND}), 404

        if request.method == "PUT":
            # ON CONFLICT DO NOTHING: 이미 눌렀으면(열쇠가 겹치면) 에러 대신 그냥 넘어가기
            conn.execute(
                "INSERT INTO post_likes (post_id, user_id) VALUES (%s, %s) ON CONFLICT DO NOTHING",
                (post_id, user_id),
            )
        else:
            conn.execute(
                "DELETE FROM post_likes WHERE post_id = %s AND user_id = %s", (post_id, user_id)
            )
        return jsonify(like_info(conn, post_id))


# ---------- 에러 화면 ----------
ERROR_MESSAGES = {
    400: ("잘못된 요청", "요청이 올바르지 않아요."),
    403: ("권한 없음", "이 페이지에 접근할 권한이 없어요. 내가 쓴 글만 수정·삭제할 수 있어요."),
    404: ("페이지 없음", "찾는 페이지가 없어요. 주소가 맞는지, 지워진 글은 아닌지 확인해 주세요."),
    405: ("허용되지 않은 방법", "이 주소는 이런 방식으로 쓸 수 없어요."),
    413: ("내용이 너무 큼", "보낸 내용이 너무 커요. 1MB보다 작게 보내 주세요."),
    500: ("서버 오류", "서버에 문제가 생겼어요. 잠시 후 다시 시도해 주세요."),
}


@app.errorhandler(400)
@app.errorhandler(403)
@app.errorhandler(404)
@app.errorhandler(405)
@app.errorhandler(413)
@app.errorhandler(500)
def show_error(error):
    code = getattr(error, "code", 500)
    title, message = ERROR_MESSAGES.get(code, ERROR_MESSAGES[500])
    if request.path.startswith("/api/"):
        return jsonify({"error": message}), code   # JavaScript는 JSON으로 받기
    return render_template("error.html", code=code, title=title, message=message), code
