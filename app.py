import re

from flask import Flask, render_template, request
from werkzeug.security import generate_password_hash

from db import get_conn

app = Flask(__name__)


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
                    return "가입 완료! DB를 확인해 보세요"

    return render_template("signup.html", errors=errors, form=form)