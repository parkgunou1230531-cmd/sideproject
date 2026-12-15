import os

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()  # .env 파일을 읽어서 환경변수로 등록


def get_conn():
    """DB에 연결해서 돌려줘요 (결과를 {"칸이름": 값} 모양으로)"""
    return psycopg.connect(os.environ["DATABASE_URL"], row_factory=dict_row)