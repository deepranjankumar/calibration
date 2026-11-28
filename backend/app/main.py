import os
import threading
import json
import urllib.request
from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.config import settings
from app.database import init_db
from app.api.endpoints import router as exam_router


def _warmup_ollama_background():
    """Preloads the configured Ollama model and Mithi v2 Flash TTS into RAM asynchronously at startup."""
    try:
        from app.services.tts_service import mithi_tts_service
        mithi_tts_service.warmup()
    except Exception:
        pass
    try:
        base_url = getattr(settings, "OLLAMA_BASE_URL", "http://localhost:11434").rstrip("/")
        if "localhost" in base_url or "127.0.0.1" in base_url:
            req = urllib.request.Request(
                f"{base_url}/api/chat",
                data=json.dumps({
                    "model": settings.OLLAMA_MODEL,
                    "keep_alive": "30m",
                    "messages": [{"role": "user", "content": "ok"}],
                    "options": {"num_predict": 1},
                    "stream": False,
                }).encode("utf-8"),
                headers={"Content-Type": "application/json"},
            )
            urllib.request.urlopen(req, timeout=30.0).read()
            print(f"[Server] Ollama model '{settings.OLLAMA_MODEL}' warmed up.")
    except Exception:
        pass


@asynccontextmanager
async def lifespan(app: FastAPI):
    # Initialize database tables on startup
    init_db()
    print("[Server] Database initialized successfully.")
    threading.Thread(target=_warmup_ollama_background, daemon=True).start()
    yield
    print("[Server] Server shutdown.")

app = FastAPI(
    title=settings.PROJECT_NAME,
    version=settings.VERSION,
    description="Physical Examination System: Computer Vision Biomechanics & Clinical Protocols",
    lifespan=lifespan
)

# Enable CORS for frontend communication
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Mount static folder for annotated video replay and patient assets
app.mount("/static", StaticFiles(directory=str(settings.STATIC_DIR)), name="static")
app.mount("/uploads", StaticFiles(directory=str(settings.UPLOAD_DIR)), name="uploads")

# Mount API routes
app.include_router(exam_router, prefix=settings.API_V1_PREFIX)
init_db()

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "service": settings.PROJECT_NAME,
        "version": settings.VERSION,
        "database": "connected"
    }

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("app.main:app", host="0.0.0.0", port=8000, reload=True)
