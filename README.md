# 사이드 프로젝트

Flask와 PostgreSQL로 만든 회원 기능 + 게시판 웹 서비스입니다.
웹 서비스가 브라우저 → 서버 → DB로 어떻게 동작하는지 직접 만들면서 공부하기 위해 시작했습니다.

## 기술 스택
- Frontend: HTML, CSS, JavaScript (Jinja2 템플릿)
- Backend: Python, Flask
- Database: PostgreSQL
- 배포: Cloudflare (예정)

## 실행 방법

1. 저장소 받기
   ```bash
   git clone https://github.com/parkgunou1230531-cmd/sideproject.git
   cd sideproject
   ```
2. 가상환경 만들고 패키지 설치
   ```bash
   python3 -m venv .venv
   source .venv/bin/activate
   pip install -r requirements.txt
   ```
3. DB 만들고 테이블 생성 (PostgreSQL 실행 중이어야 함)
   ```bash
   createdb sideproject
   psql sideproject -f schema.sql
   ```
4. 프로젝트 폴더에 `.env` 파일 만들기 (GitHub에는 올리지 않음)
   ```
   DATABASE_URL=postgresql://localhost/sideproject
   SECRET_KEY=아무도_모르는_긴_문자열
   ```
5. 서버 실행 후 브라우저에서 http://localhost:5050 접속
   ```bash
   flask --app app run --debug --port 5050
   ```

## 단계별 기능 목록

### 1단계: 회원가입 / 로그인 ✅
- 회원가입: 아이디(영문/숫자 4\~20자), 비밀번호(영문+숫자 8자 이상), 닉네임(2\~10자) 검사, 칸별 에러 메시지
- 아이디 중복 확인 ("이미 사용 중인 아이디입니다")
- 비밀번호는 해시로 바꿔서 저장
- 로그인 실패 시 "아이디 또는 비밀번호가 올바르지 않습니다"
- 세션으로 로그인 유지, 로그아웃 시 홈으로 이동
- "로그인 상태 유지"를 체크하면 7일 동안 로그인이 유지됨
- 로그인하면 홈에 "OOO님 환영합니다"

### 2단계: 게시판 ✅
- 목록: 누구나 보기 가능, 최신 글이 위로, 10개씩 페이지 나누기
- 글쓰기: 로그인한 사람만 (안 했으면 로그인 화면으로 이동)
- 상세: 들어갈 때마다 조회수 +1
- 수정/삭제: 작성자 본인만 버튼이 보이고, 서버에서도 본인인지 확인 (아니면 403)
- 삭제 전 "정말 삭제하시겠습니까?" 확인 창

### 3단계: 투두 리스트 (예정)
### 4단계: 챗봇 (예정)

## 어려웠던 점과 해결 방법

### 1. IndentationError (들여쓰기 에러)
- **문제:** 코드를 붙여넣었더니 `IndentationError: unexpected indent` 에러 화면이 나왔다.
- **원인:** 붙여넣을 때 커서가 이미 안쪽에 있어서 공백이 8칸 더 들어갔다. 파이썬은 들여쓰기가 문법이라서 칸 수가 다르면 에러가 난다.
- **해결:** 에러 화면 맨 위의 줄 번호(line 39)를 보고 찾아가서, 위의 `if`와 시작 위치를 맞췄다. `Shift + Tab`으로 4칸씩 왼쪽으로 옮길 수 있다는 것도 배웠다.

### 2. 글을 썼는데 DB에 저장이 안 됨
- **문제:** 글쓰기를 했는데 `posts` 테이블을 확인하니 0개였다.
- **원인:** 로그아웃 상태여서 `@login_required`가 로그인 화면으로 보냈다.
- **해결:** 메뉴에 "로그아웃 (닉네임님)"이 보이는지 먼저 확인하고 다시 하니 저장됐다. flask 터미널의 숫자(200/302/404)를 보면 무슨 일이 있었는지 알 수 있다는 것을 배웠다.

### 3. 남의 글을 수정할 수 있는 문제 막기
- **문제:** 수정 버튼을 숨겨도 주소창에 `/posts/2/edit`를 직접 치면 들어갈 수 있다.
- **해결:** 서버에서 `글의 user_id`와 `세션의 user_id`를 비교해서 다르면 403을 보내도록 했다. 다른 계정으로 로그인해서 직접 주소를 입력해 보고 Forbidden이 뜨는 것을 확인했다.