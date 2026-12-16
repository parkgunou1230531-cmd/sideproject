from datetime import timedelta
import os
import re
import time
from functools import wraps

from flask import Flask, abort, jsonify, redirect, render_template, request, session
from werkzeug.security import check_password_hash, generate_password_hash

from db import get_conn

app = Flask(__name__)
app.permanent_session_lifetime = timedelta(days=7)  # 로그인 상태 유지 기간
app.secret_key = os.environ["SECRET_KEY"]  # 세션 출입증에 찍는 도장
app.config["SESSION_COOKIE_SAMESITE"] = "Lax"  # 다른 사이트에서 보낸 POST에는 출입증을 안 붙임

IDLE_LIMIT = 30 * 60  # '로그인 상태 유지'를 안 했으면 30분 동안 안 쓰면 로그아웃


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
    errors = {}   # 에러를 담을 빈 상자 {"칸 이름": "메시지"}
    form = {}     # 사용자가 입력했던 값 (다시 채워 주려고)

    if request.method == "POST":
        form = request.form
        username = form["username"]
        password = form["password"]
        password_confirm = form["password_confirm"]
        nickname = form["nickname"]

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
                exists = conn.execute(
                    "SELECT id FROM users WHERE username = %s", (username,)
                ).fetchone()

                if exists:
                    errors["username"] = "이미 사용 중인 아이디입니다."
                else:
                    # 2) 비밀번호는 해시로 바꿔서 저장
                    conn.execute(
                        "INSERT INTO users (username, password, nickname) VALUES (%s, %s, %s)",
                        (username, generate_password_hash(password), nickname),
                    )
                    return redirect("/login")

    return render_template("signup.html", errors=errors, form=form)

@app.route("/login", methods=["GET", "POST"])
def login():
    error = None

    if request.method == "POST":
        username = request.form["username"]
        password = request.form["password"]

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
            return redirect("/")

        error = "아이디 또는 비밀번호가 올바르지 않습니다."

    return render_template("login.html", error=error)
@app.route("/logout")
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
        title = form["title"].strip()
        content = form["content"].strip()

        if not (1 <= len(title) <= 100):
            errors["title"] = "제목은 1~100자로 입력해 주세요."
        if len(content) < 1:
            errors["content"] = "내용을 입력해 주세요."

        if not errors:
            with get_conn() as conn:
                post = conn.execute(
                    "INSERT INTO posts (user_id, title, content) VALUES (%s, %s, %s) RETURNING id",
                    (session["user_id"], title, content),
                ).fetchone()
            return redirect(f"/posts/{post['id']}")

    return render_template("post_form.html", errors=errors, form=form)

@app.route("/posts/<int:post_id>")
def post_detail(post_id):
    with get_conn() as conn:
        # 조회수 +1
        conn.execute("UPDATE posts SET views = views + 1 WHERE id = %s", (post_id,))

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

    if post is None:
        abort(404)

    return render_template("post_detail.html", post=post)
@app.route("/posts")
def post_list():
    page = request.args.get("page", 1, type=int)  # 주소의 ?page=2 → 2 (없으면 1)
    if page < 1:
        page = 1
    per_page = 10

    with get_conn() as conn:
        total = conn.execute("SELECT COUNT(*) AS cnt FROM posts").fetchone()["cnt"]
        posts = conn.execute(
            """
            SELECT posts.id, posts.title, posts.created_at, users.nickname
            FROM posts JOIN users ON posts.user_id = users.id
            ORDER BY posts.id DESC
            LIMIT %s OFFSET %s
            """,
            (per_page, (page - 1) * per_page),
        ).fetchall()

    total_pages = max(1, (total + per_page - 1) // per_page)  # 전체 페이지 수 (올림)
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
        title = form["title"].strip()
        content = form["content"].strip()

        if not (1 <= len(title) <= 100):
            errors["title"] = "제목은 1~100자로 입력해 주세요."
        if len(content) < 1:
            errors["content"] = "내용을 입력해 주세요."

        if not errors:
            with get_conn() as conn:
                conn.execute(
                    "UPDATE posts SET title = %s, content = %s WHERE id = %s",
                    (title, content, post_id),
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


@app.route("/todos", methods=["GET", "POST"])
@login_required
def todo_page():
    user_id = session["user_id"]
    error = None

    # 할 일 추가
    if request.method == "POST":
        content = request.form["content"].strip()
        if not (1 <= len(content) <= 200):
            error = "할 일을 1~200자로 입력해 주세요."
        else:
            with get_conn() as conn:
                conn.execute(
                    "INSERT INTO todos (user_id, content) VALUES (%s, %s)",
                    (user_id, content),
                )
            return redirect(request.referrer or "/todos")

        # 필터: 주소의 ?filter=... (없으면 all)
    status = request.args.get("filter", "all")
    edit_id = request.args.get("edit", type=int)   # ?edit=3 → 3 (없으면 None)
    sql = "SELECT id, content, is_done FROM todos WHERE user_id = %s"
    if status == "active":
        sql += " AND is_done = FALSE"
    elif status == "done":
        sql += " AND is_done = TRUE"
    sql += " ORDER BY id"

    # 내 할 일 목록 + 남은 개수
    with get_conn() as conn:
        todos = conn.execute(sql, (user_id,)).fetchall()
        remaining = conn.execute(
            "SELECT COUNT(*) AS cnt FROM todos WHERE user_id = %s AND is_done = FALSE",
            (user_id,),
        ).fetchone()["cnt"]

    return render_template(
        "todos.html", todos=todos, remaining=remaining, error=error, status=status,
        edit_id=edit_id,
    )
@app.route("/todos/<int:todo_id>/toggle", methods=["POST"])
@login_required
def todo_toggle(todo_id):
    with get_conn() as conn:
        conn.execute(
            "UPDATE todos SET is_done = NOT is_done WHERE id = %s AND user_id = %s",
            (todo_id, session["user_id"]),
        )
    return redirect(request.referrer or "/todos")


@app.route("/todos/<int:todo_id>/delete", methods=["POST"])
@login_required
def todo_delete(todo_id):
    with get_conn() as conn:
        conn.execute(
            "DELETE FROM todos WHERE id = %s AND user_id = %s",
            (todo_id, session["user_id"]),
        )
    return redirect(request.referrer or "/todos")    

@app.route("/todos/<int:todo_id>/edit", methods=["POST"])
@login_required
def todo_edit(todo_id):
    content = request.form["content"].strip()
    if 1 <= len(content) <= 200:
        with get_conn() as conn:
            conn.execute(
                "UPDATE todos SET content = %s WHERE id = %s AND user_id = %s",
                (content, todo_id, session["user_id"]),
            )
    return redirect("/todos")

# ---------- 투두 API (JavaScript용, JSON으로 주고받기) ----------

DUPLICATE_SQL = (
    "SELECT 1 FROM todos "
    "WHERE user_id = %s AND content = %s AND is_done = FALSE AND id <> %s"
)

# 같은 사람의 투두 저장은 한 번에 하나씩 (빠른 연속 클릭으로 중복이 생기지 않게)
LOCK_SQL = "SELECT pg_advisory_xact_lock(1, %s)"


def read_json():
    """요청 본문(JSON)을 사전(dict)으로 꺼내기. 사전이 아니면 None"""
    data = request.get_json(silent=True)
    return data if isinstance(data, dict) else None


def clean_content(value):
    """할 일 내용 검사: 글자이고, 앞뒤 공백을 빼고 1~200자면 그 글자, 아니면 None"""
    if not isinstance(value, str):
        return None
    value = value.strip()
    return value if 1 <= len(value) <= 200 else None


@app.route("/api/todos")
@api_login_required
def api_todo_list():
    user_id = session["user_id"]
    status = request.args.get("filter", "all")
    sql = "SELECT id, content, is_done FROM todos WHERE user_id = %s"
    if status == "active":
        sql += " AND is_done = FALSE"
    elif status == "done":
        sql += " AND is_done = TRUE"
    sql += " ORDER BY id"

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
    user_id = session["user_id"]

    with get_conn() as conn:
        conn.execute(LOCK_SQL, (user_id,))
        if conn.execute(DUPLICATE_SQL, (user_id, content, 0)).fetchone():
            return jsonify({"error": "이미 같은 할 일이 있습니다."}), 409
        todo = conn.execute(
            "INSERT INTO todos (user_id, content) VALUES (%s, %s) RETURNING id, content, is_done",
            (user_id, content),
        ).fetchone()

    return jsonify({"todo": todo}), 201


@app.route("/api/todos/<int:todo_id>", methods=["PATCH"])
@api_login_required
def api_todo_update(todo_id):
    data = read_json()
    if data is None or ("content" not in data and "is_done" not in data):
        return jsonify({"error": "잘못된 요청입니다."}), 400
    user_id = session["user_id"]

    with get_conn() as conn:
        conn.execute(LOCK_SQL, (user_id,))
        todo = conn.execute(
            "SELECT id, content, is_done FROM todos WHERE id = %s AND user_id = %s",
            (todo_id, user_id),
        ).fetchone()
        if todo is None:
            return jsonify({"error": "할 일을 찾을 수 없습니다."}), 404

        # 바꿀 값만 바꾸고, 안 보낸 값은 원래 값 그대로
        content = todo["content"]
        is_done = todo["is_done"]
        if "content" in data:
            content = clean_content(data["content"])
            if content is None:
                return jsonify({"error": "할 일을 1~200자로 입력해 주세요."}), 400
        if "is_done" in data:
            if not isinstance(data["is_done"], bool):
                return jsonify({"error": "is_done은 true 또는 false여야 합니다."}), 400
            is_done = data["is_done"]

        # 결과가 '진행 중'이면 같은 내용이 또 있는지 검사 (체크 해제할 때도!)
        if not is_done and conn.execute(DUPLICATE_SQL, (user_id, content, todo_id)).fetchone():
            return jsonify({"error": "이미 같은 할 일이 있습니다."}), 409

        todo = conn.execute(
            "UPDATE todos SET content = %s, is_done = %s WHERE id = %s AND user_id = %s "
            "RETURNING id, content, is_done",
            (content, is_done, todo_id, user_id),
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