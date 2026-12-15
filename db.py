import os

import psycopg
from dotenv import load_dotenv

load_dotenv()  # .env 파일을 읽어서 환경변수로 등록


def get_conn():
    """DB에 연결해서 돌려줘요"""
    return psycopg.connect(os.environ["DATABASE_URL"])