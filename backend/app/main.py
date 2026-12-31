from fastapi import FastAPI

app = FastAPI(title="Market Order System API", version="1.0.0", docs_url="/docs")

@app.get("/health")
def health():
    return {"status": "ok"}
