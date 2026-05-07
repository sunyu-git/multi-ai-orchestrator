"""多AI协同编排器 - FastAPI 入口"""
from fastapi import FastAPI

app = FastAPI(title="多AI协同编排器", version="0.1.0")


@app.get("/health")
async def health():
    return {"status": "ok"}
