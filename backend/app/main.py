import json
import asyncio
import io
import uuid as pyuuid
import os
import re
import datetime
import jwt
from fastapi import FastAPI, Depends, HTTPException, Body, UploadFile, File, BackgroundTasks, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse, FileResponse, RedirectResponse
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from sqlalchemy.orm import Session
from sqlalchemy import text
from pydantic import BaseModel
from typing import List, Dict, Any, Optional

from app.config import settings
from app.db import (
    get_db, init_db, SessionLocal, User, ChatThread, ChatMessage,
    CustomKnowledgeBase, CustomDocument, CustomDocumentChunk,
    ResearchNotebook, ResearchClip, NotebookCitation
)
from app.search import hybrid_search_rrf
from app.kb_helpers import process_kb_document
from app.embeddings import get_query_embedding
from app.storage import save_kb_file, read_kb_file_bytes, delete_kb_file
from app.rag_guardrails import (
    contextualize_search_query,
    grade_retrieved_context,
    build_grounded_system_prompt,
    synthesize_canvas_brief,
)

# Initialize FastAPI
# Disable auto-generated API docs in production to avoid exposing the full API surface
import os as _os
_docs_url = None if _os.getenv("ENVIRONMENT", "development") == "production" else "/docs"
_redoc_url = None if _os.getenv("ENVIRONMENT", "development") == "production" else "/redoc"
_openapi_url = None if _os.getenv("ENVIRONMENT", "development") == "production" else "/openapi.json"

app = FastAPI(
    title="Vidhaan AI Backend",
    description="Asynchronous legal-tech RAG backend supporting SSE real-time streaming.",
    version="0.3.3",
    docs_url=_docs_url,
    redoc_url=_redoc_url,
    openapi_url=_openapi_url,
)

# Configure CORS
FRONTEND_URL = os.getenv("FRONTEND_URL", "http://localhost:3000")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[FRONTEND_URL, "https://ui-redesign-9f999ee3c89a4d82.v0.build", "https://vidhaan.vercel.app", "https://vidhaanai.online", "https://www.vidhaanai.online", "https://www.vidhaanai.com", "https://vidhaanai.com"],
    allow_origin_regex=r"https://([a-z0-9-]+\.)*vercel\.app|https://v0\.app|https://([a-z0-9-]+\.)*v0\.dev|https://([a-z0-9-]+\.)*vidhaanai\.(com|online)",
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# =====================================================================
# =====================================================================
# RATE LIMITING (per-IP for auth, per-user for chat)
# =====================================================================
import time
from collections import defaultdict
from starlette.responses import JSONResponse

_RATE_LIMITS = {
    "auth_signin": (5, 60),      # 5 requests per 60s per IP
    "auth_signup": (3, 60),      # 3 requests per 60s per IP
}
_rate_store: dict = defaultdict(list)
_user_rate_store: dict = defaultdict(list)

def _safe_disposition_filename(filename: str) -> str:
    """Sanitizes a filename for safe use inside Content-Disposition headers."""
    cleaned = re.sub(r'[\r\n"\\]+', "_", (filename or "document").strip())
    return cleaned[:180] or "document"


def _rate_key(scope: str, identifier: str) -> str:
    return f"{scope}:{identifier}"

def _prune(store, key, now, window):
    store[key] = [t for t in store[key] if now - t < window]
    if not store[key]:
        store.pop(key, None)

def _check_rate_limit(scope: str, identifier: str, max_req: int, window: int, store: dict) -> bool:
    now = time.time()
    key = _rate_key(scope, identifier)
    if len(store) > 1000:
        stale_keys = [k for k, ts in list(store.items()) if not ts or (now - ts[-1] >= 3600)]
        for sk in stale_keys:
            store.pop(sk, None)
    _prune(store, key, now, window)
    if len(store[key]) >= max_req:
        return False
    store[key].append(now)
    return True

def _get_client_ip(request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()
    return request.client.host if request.client else "unknown"

def _get_user_from_request(request, db):
    """Best-effort: extract authenticated user from Authorization header."""
    auth = request.headers.get("authorization", "")
    if not auth.startswith("Bearer "):
        return None
    token = auth[7:]
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            return None
        return db.query(User).filter(User.id == pyuuid.UUID(user_id)).first()
    except Exception:
        return None

@app.middleware("http")
async def rate_limit_and_security_headers(request, call_next):
    client_ip = _get_client_ip(request)
    path = request.url.path

    # --- Auth endpoints: IP-based rate limiting ---
    if path == "/api/auth/signin" and request.method == "POST":
        if not _check_rate_limit("auth_signin", client_ip, *_RATE_LIMITS["auth_signin"], _rate_store):
            return JSONResponse(status_code=429, content={"detail": "Too many sign-in attempts. Try again later."})
    elif path == "/api/auth/signup" and request.method == "POST":
        if not _check_rate_limit("auth_signup", client_ip, *_RATE_LIMITS["auth_signup"], _rate_store):
            return JSONResponse(status_code=429, content={"detail": "Too many sign-up attempts. Try again later."})

    # --- Chat endpoint: per-user rate limiting (fall back to IP) ---
    if path == "/api/chat" and request.method == "POST":
        from app.db import SessionLocal
        db = SessionLocal()
        try:
            user = _get_user_from_request(request, db)
            if user:
                if not _check_rate_limit(f"chat:user:{user.id}", str(user.id), user.rate_limit_rpm, 60, _user_rate_store):
                    return JSONResponse(status_code=429, content={"detail": f"Rate limit exceeded ({user.rate_limit_rpm}/min). Try again later."})
                if not _check_rate_limit(f"chat:user_hr:{user.id}", str(user.id), user.rate_limit_rph, 3600, _user_rate_store):
                    return JSONResponse(status_code=429, content={"detail": f"Hourly rate limit exceeded ({user.rate_limit_rph}/hr). Try again later."})
            else:
                if not _check_rate_limit("chat:ip", client_ip, 5, 60, _rate_store):
                    return JSONResponse(status_code=429, content={"detail": "Too many chat requests. Try again later."})
        finally:
            db.close()

    response = await call_next(request)

    # Security headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'; "
        "style-src 'self' 'unsafe-inline'; "
        "img-src 'self' data: https:; "
        "connect-src 'self' https://*.up.railway.app https://*.fly.dev https://*.run.app https://*.vidhaanai.online https://*.vidhaanai.com https://*.vercel.app wss:; "
        "frame-ancestors 'none';"
    )
    return response


import hashlib
import secrets

def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    hash_bytes = hashlib.pbkdf2_hmac(
        'sha256',
        password.encode('utf-8'),
        salt.encode('utf-8'),
        100000
    )
    return f"{salt}:{hash_bytes.hex()}"

def verify_password(password: str, hashed_password: str) -> bool:
    try:
        salt, stored_hash = hashed_password.split(':')
        hash_bytes = hashlib.pbkdf2_hmac(
            'sha256',
            password.encode('utf-8'),
            salt.encode('utf-8'),
            100000
        )
        return hash_bytes.hex() == stored_hash
    except Exception:
        return False

# JWT Security Utilities & Dependencies
security = HTTPBearer()
JWT_SECRET = os.getenv("JWT_SECRET", "vidhaan_ai_sovereign_secret_key_2026")
JWT_ALGORITHM = "HS256"

def create_access_token(user_id: str) -> str:
    payload = {
        "sub": user_id,
        "exp": datetime.datetime.utcnow() + datetime.timedelta(days=7)
    }
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

def get_current_user(credentials: HTTPAuthorizationCredentials = Depends(security), db: Session = Depends(get_db)) -> User:
    token = credentials.credentials
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if user_id is None:
            raise HTTPException(status_code=401, detail="Invalid authorization token")
        user_uuid = pyuuid.UUID(user_id)
    except jwt.PyJWTError:
        raise HTTPException(status_code=401, detail="Invalid authorization token")
    except ValueError:
        raise HTTPException(status_code=401, detail="Invalid authorization token")
        
    user = db.query(User).filter(User.id == user_uuid).first()
    if not user:
        raise HTTPException(status_code=401, detail="User not found")
    return user


def get_current_admin_user(current_user: User = Depends(get_current_user)) -> User:
    if current_user.role != "admin" and not current_user.is_admin:
        raise HTTPException(status_code=403, detail="Admin access required")
    return current_user

@app.on_event("startup")
def startup_event():
    try:
        init_db()
    except Exception as e:
        print(f"Warning: init_db() failed during startup: {e}")
        return
    
    # Seed default admin user
    from app.db import SessionLocal
    db = SessionLocal()
    try:
        admin_email = "admin@vidhaanai.online"
        admin_user = db.query(User).filter(User.email == admin_email).first()
        if not admin_user:
            print("Seeding default admin account...")
            hashed = hash_password("AdminVidhaan2026!")
            admin_user = User(email=admin_email, password_hash=hashed, is_admin=True, role="admin")
            db.add(admin_user)
            db.commit()
            db.refresh(admin_user)
            print("Admin account seeded successfully: admin@vidhaanai.online / AdminVidhaan2026!")
        else:
            if not admin_user.is_admin:
                admin_user.is_admin = True
                db.commit()
                print("Admin account privileges verified.")
    except Exception as e:
        print(f"Error seeding admin user: {e}")
        db.rollback()
    finally:
        db.close()

    purge_db = SessionLocal()
    try:
        purge_expired_archived_items(purge_db)
    except Exception as e:
        print(f"Warning: archive purge on startup skipped: {e}")
    finally:
        purge_db.close()

class Message(BaseModel):
    role: str  # "user" or "assistant"
    content: str

class ChatRequest(BaseModel):
    messages: List[Message]
    augmented_mode: bool = True
    user_id: Optional[str] = None
    thread_id: Optional[str] = None
    selected_kb_id: Optional[str] = None

class AuthRequest(BaseModel):
    email: str
    password: str

class ThreadCreate(BaseModel):
    user_id: str
    title: str

class ThreadUpdate(BaseModel):
    title: str

class KBCreateRequest(BaseModel):
    name: str
    description: Optional[str] = None

class KBUpdateRequest(BaseModel):
    name: str
    description: Optional[str] = None

class NotebookCitationPin(BaseModel):
    act_title: str
    section_title: Optional[str] = None
    pdf_name: Optional[str] = None
    snippet: str
    custom_notes: Optional[str] = None

class NotebookCitationUpdate(BaseModel):
    custom_notes: Optional[str] = None

class CanvasCreateRequest(BaseModel):
    title: str
    topic_type: str = "general"  # general | legal | news | academic
    description: Optional[str] = None

class CanvasUpdateRequest(BaseModel):
    title: Optional[str] = None
    topic_type: Optional[str] = None
    description: Optional[str] = None
    canvas_content: Optional[str] = None

class CanvasClipCreateRequest(BaseModel):
    clip_type: str = "note"  # response | citation | note | link | vault_excerpt
    title: str
    content: str
    source_meta: Optional[Dict[str, Any]] = None
    tags: Optional[List[str]] = None
    notes: Optional[str] = None

class CanvasClipUpdateRequest(BaseModel):
    title: Optional[str] = None
    notes: Optional[str] = None
    tags: Optional[List[str]] = None

class CanvasSynthesizeRequest(BaseModel):
    instruction: str = "Synthesize a structured research brief from the pinned clips with inline references."

@app.get("/api/health")
def health_check():
    return {
        "status": "healthy",
        "groq_configured": settings.GROQ_API_KEY != "gsk_your_groq_api_key_here",
        "gemini_configured": settings.GEMINI_API_KEY != "your_gemini_api_key_here"
    }

@app.post("/api/auth/signup")
def sign_up(payload: AuthRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    password = payload.password.strip()
    if not email or not password:
        raise HTTPException(status_code=400, detail="Email and password are required")

    if len(password) < 8:
        raise HTTPException(status_code=400, detail="Password must be at least 8 characters")
    if not any(c.isupper() for c in password):
        raise HTTPException(status_code=400, detail="Password must contain at least one uppercase letter")
    if not any(c.islower() for c in password):
        raise HTTPException(status_code=400, detail="Password must contain at least one lowercase letter")
    if not any(c.isdigit() for c in password):
        raise HTTPException(status_code=400, detail="Password must contain at least one digit")

    # Check if user already exists
    existing_user = db.query(User).filter(User.email == email).first()
    if existing_user:
        raise HTTPException(status_code=400, detail="An account with this email already exists")
        
    # Hash password and create user
    hashed = hash_password(password)
    user = User(email=email, password_hash=hashed)
    db.add(user)
    db.commit()
    db.refresh(user)
    
    token = create_access_token(str(user.id))
    return {
        "id": str(user.id),
        "email": user.email,
        "is_admin": user.is_admin,
        "created_at": user.created_at.isoformat(),
        "access_token": token,
        "token_type": "bearer"
    }

@app.post("/api/auth/signin")
def sign_in(payload: AuthRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    password = payload.password.strip()
    if not email or not password:
        raise HTTPException(status_code=400, detail="Email and password are required")
        
    user = db.query(User).filter(User.email == email).first()
    if not user:
        raise HTTPException(status_code=401, detail="Invalid email or password")
        
    # Handle legacy mock users created without password_hash
    if not user.password_hash:
        user.password_hash = hash_password(password)
        db.commit()
        db.refresh(user)
    elif not verify_password(password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
        
    token = create_access_token(str(user.id))
    return {
        "id": str(user.id),
        "email": user.email,
        "is_admin": user.is_admin,
        "created_at": user.created_at.isoformat(),
        "access_token": token,
        "token_type": "bearer"
    }

@app.get("/api/auth/me")
def get_current_user_info(current_user: User = Depends(get_current_user)):
    return {
        "id": str(current_user.id),
        "email": current_user.email,
        "is_admin": current_user.is_admin,
        "role": current_user.role,
        "email_verified": current_user.email_verified,
        "oauth": bool(current_user.google_id),
        "created_at": current_user.created_at.isoformat(),
    }

# =====================================================================
# GOOGLE OAUTH 2.0 (login/signup)
# =====================================================================
import urllib.parse
import json as _json
import requests as _requests

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_USERINFO_URL = "https://www.googleapis.com/oauth2/v2/userinfo"

def _is_allowed_redirect_url(url: str) -> bool:
    """Allow redirects only to FRONTEND_URL or trusted app origins to prevent open redirects."""
    if not url:
        return False
    try:
        parsed = urllib.parse.urlparse(url)
    except Exception:
        return False
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        return False
    host = (parsed.hostname or "").lower()
    frontend_host = (urllib.parse.urlparse(FRONTEND_URL).hostname or "").lower()
    if host == frontend_host or host in ("localhost", "127.0.0.1"):
        return True
    if host.endswith(".vercel.app") or host.endswith(".vidhaanai.online") or host.endswith(".vidhaanai.com") or host in ("vidhaanai.online", "vidhaanai.com"):
        return True
    return False

def _google_redirect_uri(request: Request) -> str:
    if settings.GOOGLE_REDIRECT_URI:
        return settings.GOOGLE_REDIRECT_URI
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "http"
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or request.url.netloc
    return f"{proto}://{host}/api/auth/google/callback"

@app.get("/api/auth/google/login")
def google_login(request: Request, redirect_to: Optional[str] = None):
    if not settings.GOOGLE_CLIENT_ID:
        raise HTTPException(status_code=500, detail="Google OAuth not configured")
    import secrets as _secrets
    safe_redirect = redirect_to if (redirect_to and _is_allowed_redirect_url(redirect_to)) else ""
    state_payload = {
        "nonce": _secrets.token_urlsafe(16),
        "redirect_to": safe_redirect,
        "purpose": "google_oauth_state",
        "exp": datetime.datetime.utcnow() + datetime.timedelta(minutes=10),
    }
    state = jwt.encode(state_payload, JWT_SECRET, algorithm=JWT_ALGORITHM)

    params = {
        "client_id": settings.GOOGLE_CLIENT_ID,
        "redirect_uri": _google_redirect_uri(request),
        "response_type": "code",
        "scope": "openid email profile",
        "state": state,
        "access_type": "offline",
        "prompt": "consent",
    }
    return RedirectResponse(url=f"{GOOGLE_AUTH_URL}?{urllib.parse.urlencode(params)}")

@app.get("/api/auth/google/callback")
def google_callback(request: Request, code: Optional[str] = None, state: Optional[str] = None, error: Optional[str] = None, db: Session = Depends(get_db)):
    if error:
        raise HTTPException(status_code=400, detail=f"Google OAuth error: {error}")
    if not code or not state:
        raise HTTPException(status_code=400, detail="Missing code or state")

    try:
        state_data = jwt.decode(state, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if state_data.get("purpose") != "google_oauth_state":
            raise HTTPException(status_code=400, detail="Invalid OAuth state")
    except jwt.PyJWTError:
        raise HTTPException(status_code=400, detail="Invalid or expired OAuth state")

    # Exchange authorization code for tokens
    try:
        token_resp = _requests.post(GOOGLE_TOKEN_URL, data={
            "code": code,
            "client_id": settings.GOOGLE_CLIENT_ID,
            "client_secret": settings.GOOGLE_CLIENT_SECRET,
            "redirect_uri": _google_redirect_uri(request),
            "grant_type": "authorization_code",
        }, timeout=20)
        token_data = token_resp.json()
        access_token = token_data.get("access_token")
        if not access_token:
            raise RuntimeError(token_data.get("error_description") or token_data.get("error") or "No access token")
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Google token exchange failed: {e}")

    # Fetch user profile
    try:
        info_resp = _requests.get(GOOGLE_USERINFO_URL, headers={"Authorization": f"Bearer {access_token}"}, timeout=20)
        info = info_resp.json()
        google_id = str(info.get("id") or "")
        email = (info.get("email") or "").strip().lower()
        verified = bool(info.get("verified_email"))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Google userinfo fetch failed: {e}")

    if not google_id or not email:
        raise HTTPException(status_code=400, detail="Google account did not return an email")

    # Find or create user
    user = db.query(User).filter(User.google_id == google_id).first()
    if not user:
        user = db.query(User).filter(User.email == email).first()
        if user:
            # Link existing email account to Google
            user.google_id = google_id
            user.email_verified = verified or user.email_verified
            db.commit()
        else:
            user = User(
                email=email,
                google_id=google_id,
                email_verified=verified,
                password_hash=None,
                role="user",
            )
            db.add(user)
            db.commit()
            db.refresh(user)

    token = create_access_token(str(user.id))
    redirect_to = state_data.get("redirect_to") or FRONTEND_URL
    sep = "&" if "?" in redirect_to else "?"
    return RedirectResponse(
        url=f"{redirect_to}{sep}token={token}"
    )

# =====================================================================
# ADMIN DASHBOARD (RBAC + per-user rate limits)
# =====================================================================
class AdminUserUpdate(BaseModel):
    role: Optional[str] = None
    rate_limit_rpm: Optional[int] = None
    rate_limit_rph: Optional[int] = None

@app.get("/api/admin/users")
def admin_list_users(db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    users = db.query(User).order_by(User.created_at.desc()).all()
    return [
        {
            "id": str(u.id),
            "email": u.email,
            "role": u.role,
            "is_admin": u.is_admin,
            "email_verified": u.email_verified,
            "oauth": bool(u.google_id),
            "rate_limit_rpm": u.rate_limit_rpm,
            "rate_limit_rph": u.rate_limit_rph,
            "created_at": u.created_at.isoformat(),
        }
        for u in users
    ]

@app.patch("/api/admin/users/{user_id}")
def admin_update_user(user_id: str, payload: AdminUserUpdate, db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    try:
        user_uuid = pyuuid.UUID(user_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid user_id format")

    user = db.query(User).filter(User.id == user_uuid).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    if payload.role is not None:
        if payload.role not in ("user", "admin"):
            raise HTTPException(status_code=400, detail="role must be 'user' or 'admin'")
        user.role = payload.role
        user.is_admin = (payload.role == "admin")
    if payload.rate_limit_rpm is not None:
        if payload.rate_limit_rpm < 0:
            raise HTTPException(status_code=400, detail="rate_limit_rpm must be >= 0")
        user.rate_limit_rpm = payload.rate_limit_rpm
    if payload.rate_limit_rph is not None:
        if payload.rate_limit_rph < 0:
            raise HTTPException(status_code=400, detail="rate_limit_rph must be >= 0")
        user.rate_limit_rph = payload.rate_limit_rph

    db.commit()
    db.refresh(user)
    return {
        "id": str(user.id),
        "email": user.email,
        "role": user.role,
        "is_admin": user.is_admin,
        "rate_limit_rpm": user.rate_limit_rpm,
        "rate_limit_rph": user.rate_limit_rph,
    }

@app.get("/api/admin/stats")
def admin_stats(db: Session = Depends(get_db), admin: User = Depends(get_current_admin_user)):
    from app.db import NotebookCitation
    total_users = db.query(User).count()
    total_threads = db.query(ChatThread).count()
    total_vaults = db.query(CustomKnowledgeBase).count()
    admins = db.query(User).filter(User.role == "admin").count()
    return {
        "total_users": total_users,
        "admin_users": admins,
        "total_threads": total_threads,
        "total_vaults": total_vaults,
    }

@app.get("/api/threads")
def list_threads(user_id: Optional[str] = None, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    # Ignore user_id query param and use current_user.id for security
    threads = db.query(ChatThread).filter(
        ChatThread.user_id == current_user.id,
        ChatThread.is_archived == False,
    ).order_by(ChatThread.is_pinned.desc(), ChatThread.created_at.desc()).all()
    return [
        {
            "id": str(t.id),
            "title": t.title,
            "is_pinned": t.is_pinned,
            "is_archived": t.is_archived,
            "created_at": t.created_at.isoformat()
        }
        for t in threads
    ]

@app.post("/api/threads")
def create_thread(payload: ThreadCreate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    # Securely map thread creation to current authenticated user
    thread = ChatThread(user_id=current_user.id, title=payload.title)
    db.add(thread)
    db.commit()
    db.refresh(thread)
    
    return {
        "id": str(thread.id),
        "title": thread.title,
        "created_at": thread.created_at.isoformat()
    }

@app.get("/api/threads/{thread_id}/messages")
def get_thread_history(thread_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        thread_uuid = pyuuid.UUID(thread_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid thread_id format")
        
    thread = db.query(ChatThread).filter(ChatThread.id == thread_uuid, ChatThread.user_id == current_user.id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found or access denied")
        
    messages = db.query(ChatMessage).filter(ChatMessage.thread_id == thread_uuid).order_by(ChatMessage.created_at.asc()).all()
    return [
        {
            "id": str(m.id),
            "role": m.role,
            "content": m.content,
            "sources": m.sources or [],
            "model": m.model,
            "search_meta": m.search_meta,
            "created_at": m.created_at.isoformat()
        }
        for m in messages
    ]

@app.delete("/api/threads/{thread_id}")
def delete_thread(thread_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        thread_uuid = pyuuid.UUID(thread_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid thread_id format")
        
    thread = db.query(ChatThread).filter(ChatThread.id == thread_uuid, ChatThread.user_id == current_user.id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found or access denied")
        
    db.delete(thread)
    db.commit()
    return {"status": "success", "message": "Thread deleted successfully"}

@app.delete("/api/threads/{thread_id}/messages")
def delete_thread_messages(thread_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    return delete_thread(thread_id, db, current_user)

@app.delete("/api/threads")
def delete_all_threads(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    threads = db.query(ChatThread).filter(ChatThread.user_id == current_user.id).all()
    for thread in threads:
        db.delete(thread)
    db.commit()
    return {"status": "success", "message": "All chat history cleared successfully"}

@app.delete("/api/users/me")
def delete_current_user(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    # Remove any stored custom vault files from object/local storage before deleting DB records
    user_kbs = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.user_id == current_user.id).all()
    for kb in user_kbs:
        for doc in kb.documents:
            if doc.file_path:
                delete_kb_file(doc.file_path)
    db.delete(current_user)
    db.commit()
    return {"status": "success", "message": "User account and all associated data deleted successfully"}


@app.patch("/api/threads/{thread_id}")
def update_thread(thread_id: str, payload: ThreadUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        thread_uuid = pyuuid.UUID(thread_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid thread_id format")
        
    thread = db.query(ChatThread).filter(ChatThread.id == thread_uuid, ChatThread.user_id == current_user.id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found or access denied")
        
    thread.title = payload.title.strip()
    db.commit()
    db.refresh(thread)
    
    return {
        "id": str(thread.id),
        "title": thread.title,
        "created_at": thread.created_at.isoformat()
    }

@app.put("/api/threads/{thread_id}/pin")
def pin_thread(thread_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        thread_uuid = pyuuid.UUID(thread_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid thread_id format")
        
    thread = db.query(ChatThread).filter(ChatThread.id == thread_uuid, ChatThread.user_id == current_user.id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found or access denied")
        
    thread.is_pinned = not thread.is_pinned
    db.commit()
    db.refresh(thread)
    return {"status": "success", "is_pinned": thread.is_pinned}

@app.put("/api/threads/{thread_id}/archive")
def toggle_archive_thread(thread_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        thread_uuid = pyuuid.UUID(thread_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid thread_id format")
    thread = db.query(ChatThread).filter(ChatThread.id == thread_uuid, ChatThread.user_id == current_user.id).first()
    if not thread:
        raise HTTPException(status_code=404, detail="Thread not found or access denied")
    thread.is_archived = not thread.is_archived
    thread.archived_at = datetime.datetime.utcnow() if thread.is_archived else None
    db.commit()
    db.refresh(thread)
    return {"status": "success", "is_archived": thread.is_archived}

@app.get("/api/notebook")
def get_notebook_citations(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    from app.db import NotebookCitation
    citations = db.query(NotebookCitation).filter(NotebookCitation.user_id == current_user.id).order_by(NotebookCitation.created_at.desc()).all()
    return [
        {
            "id": str(c.id),
            "act_title": c.act_title,
            "section_title": c.section_title,
            "pdf_name": c.pdf_name,
            "snippet": c.snippet,
            "custom_notes": c.custom_notes,
            "created_at": c.created_at.isoformat()
        }
        for c in citations
    ]

@app.post("/api/notebook/pin")
def pin_citation(payload: NotebookCitationPin, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    from app.db import NotebookCitation
    # Avoid duplicate pins of the exact same snippet/section
    existing = db.query(NotebookCitation).filter(
        NotebookCitation.user_id == current_user.id,
        NotebookCitation.act_title == payload.act_title,
        NotebookCitation.section_title == payload.section_title,
        NotebookCitation.snippet == payload.snippet
    ).first()
    
    if existing:
        return {"status": "already_exists", "id": str(existing.id)}
        
    citation = NotebookCitation(
        user_id=current_user.id,
        act_title=payload.act_title,
        section_title=payload.section_title,
        pdf_name=payload.pdf_name,
        snippet=payload.snippet,
        custom_notes=payload.custom_notes
    )
    db.add(citation)
    db.commit()
    db.refresh(citation)
    return {"status": "success", "id": str(citation.id)}

@app.put("/api/notebook/pin/{citation_id}")
def update_citation_notes(citation_id: str, payload: NotebookCitationUpdate, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    from app.db import NotebookCitation
    try:
        citation_uuid = pyuuid.UUID(citation_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid citation_id format")
        
    citation = db.query(NotebookCitation).filter(NotebookCitation.id == citation_uuid, NotebookCitation.user_id == current_user.id).first()
    if not citation:
        raise HTTPException(status_code=404, detail="Citation not found or access denied")
        
    citation.custom_notes = payload.custom_notes
    db.commit()
    db.refresh(citation)
    return {"status": "success", "custom_notes": citation.custom_notes}

@app.delete("/api/notebook/pin/{citation_id}")
def delete_citation_pin(citation_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    from app.db import NotebookCitation
    try:
        citation_uuid = pyuuid.UUID(citation_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid citation_id format")
        
    citation = db.query(NotebookCitation).filter(NotebookCitation.id == citation_uuid, NotebookCitation.user_id == current_user.id).first()
    if not citation:
        raise HTTPException(status_code=404, detail="Citation not found or access denied")
        
    db.delete(citation)
    db.commit()
    return {"status": "success", "message": "Citation unpinned successfully"}

# =====================================================================
# RESEARCH CANVAS WORKSPACE ENDPOINTS
# =====================================================================

def _serialize_canvas(nb: ResearchNotebook, clip_count: int = 0) -> Dict[str, Any]:
    return {
        "id": str(nb.id),
        "title": nb.title,
        "topic_type": nb.topic_type,
        "description": nb.description,
        "canvas_content": nb.canvas_content or "",
        "is_archived": bool(nb.is_archived),
        "clip_count": clip_count,
        "created_at": nb.created_at.isoformat(),
        "updated_at": nb.updated_at.isoformat() if nb.updated_at else nb.created_at.isoformat(),
    }

def _serialize_clip(c: ResearchClip) -> Dict[str, Any]:
    return {
        "id": str(c.id),
        "notebook_id": str(c.notebook_id),
        "clip_type": c.clip_type,
        "title": c.title,
        "content": c.content,
        "source_meta": c.source_meta or {},
        "tags": c.tags or [],
        "notes": c.notes or "",
        "created_at": c.created_at.isoformat(),
    }

@app.get("/api/canvases")
def list_research_canvases(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    total_any = db.query(ResearchNotebook).filter(
        ResearchNotebook.user_id == current_user.id
    ).count()

    # Auto-create starter canvas only when user has zero canvases (including archived)
    if total_any == 0:
        starter = ResearchNotebook(
            user_id=current_user.id,
            title="General Research Canvas",
            topic_type="general",
            description="Cross-thread research notes, AI findings, and verified citations.",
            canvas_content="",
        )
        db.add(starter)
        db.commit()
        db.refresh(starter)

        legacy_pins = db.query(NotebookCitation).filter(NotebookCitation.user_id == current_user.id).all()
        for lp in legacy_pins:
            db.add(ResearchClip(
                notebook_id=starter.id,
                user_id=current_user.id,
                clip_type="citation",
                title=f"{lp.act_title} — {lp.section_title or 'Section'}",
                content=lp.snippet,
                source_meta={
                    "act_title": lp.act_title,
                    "section_title": lp.section_title,
                    "pdf_name": lp.pdf_name,
                },
                tags=["migrated"],
                notes=lp.custom_notes or "",
            ))
        if legacy_pins:
            db.commit()

    notebooks = db.query(ResearchNotebook).filter(
        ResearchNotebook.user_id == current_user.id,
        ResearchNotebook.is_archived == False,
    ).order_by(ResearchNotebook.updated_at.desc()).all()

    result = []
    for nb in notebooks:
        count = db.query(ResearchClip).filter(ResearchClip.notebook_id == nb.id).count()
        result.append(_serialize_canvas(nb, clip_count=count))
    return result

@app.post("/api/canvases")
def create_research_canvas(payload: CanvasCreateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    title = payload.title.strip()
    if not title:
        raise HTTPException(status_code=400, detail="Canvas title is required")
    topic_type = payload.topic_type if payload.topic_type in ("general", "legal", "news", "academic") else "general"
    nb = ResearchNotebook(
        user_id=current_user.id,
        title=title[:120],
        topic_type=topic_type,
        description=(payload.description or "").strip() or None,
        canvas_content="",
    )
    db.add(nb)
    db.commit()
    db.refresh(nb)
    return _serialize_canvas(nb, clip_count=0)

@app.patch("/api/canvases/{canvas_id}")
def update_research_canvas(canvas_id: str, payload: CanvasUpdateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")
    nb = db.query(ResearchNotebook).filter(ResearchNotebook.id == nb_uuid, ResearchNotebook.user_id == current_user.id).first()
    if not nb:
        raise HTTPException(status_code=404, detail="Research canvas not found")
    if payload.title is not None and payload.title.strip():
        nb.title = payload.title.strip()[:120]
    if payload.topic_type is not None and payload.topic_type in ("general", "legal", "news", "academic"):
        nb.topic_type = payload.topic_type
    if payload.description is not None:
        nb.description = payload.description.strip() or None
    if payload.canvas_content is not None:
        nb.canvas_content = payload.canvas_content
    nb.updated_at = datetime.datetime.utcnow()
    db.commit()
    db.refresh(nb)
    count = db.query(ResearchClip).filter(ResearchClip.notebook_id == nb.id).count()
    return _serialize_canvas(nb, clip_count=count)

@app.delete("/api/canvases/{canvas_id}")
def delete_research_canvas(canvas_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")
    nb = db.query(ResearchNotebook).filter(ResearchNotebook.id == nb_uuid, ResearchNotebook.user_id == current_user.id).first()
    if not nb:
        raise HTTPException(status_code=404, detail="Research canvas not found")
    db.delete(nb)
    db.commit()
    return {"status": "success"}

@app.put("/api/canvases/{canvas_id}/archive")
def toggle_archive_canvas(canvas_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")
    nb = db.query(ResearchNotebook).filter(ResearchNotebook.id == nb_uuid, ResearchNotebook.user_id == current_user.id).first()
    if not nb:
        raise HTTPException(status_code=404, detail="Research canvas not found")
    nb.is_archived = not nb.is_archived
    nb.archived_at = datetime.datetime.utcnow() if nb.is_archived else None
    db.commit()
    db.refresh(nb)
    return {"status": "success", "is_archived": nb.is_archived}

ARCHIVE_RETENTION_DAYS = 30

def purge_expired_archived_items(db: Session, user_id: Optional[pyuuid.UUID] = None) -> int:
    """Permanently deletes archived threads, vaults (with stored files), and canvases older than 30 days."""
    cutoff = datetime.datetime.utcnow() - datetime.timedelta(days=ARCHIVE_RETENTION_DAYS)
    purged = 0

    t_query = db.query(ChatThread).filter(
        ChatThread.is_archived == True,
        ChatThread.archived_at != None,
        ChatThread.archived_at < cutoff,
    )
    if user_id:
        t_query = t_query.filter(ChatThread.user_id == user_id)
    for t in t_query.all():
        db.delete(t)
        purged += 1

    c_query = db.query(ResearchNotebook).filter(
        ResearchNotebook.is_archived == True,
        ResearchNotebook.archived_at != None,
        ResearchNotebook.archived_at < cutoff,
    )
    if user_id:
        c_query = c_query.filter(ResearchNotebook.user_id == user_id)
    for nb in c_query.all():
        db.delete(nb)
        purged += 1

    kb_query = db.query(CustomKnowledgeBase).filter(
        CustomKnowledgeBase.is_archived == True,
        CustomKnowledgeBase.archived_at != None,
        CustomKnowledgeBase.archived_at < cutoff,
    )
    if user_id:
        kb_query = kb_query.filter(CustomKnowledgeBase.user_id == user_id)
    for kb in kb_query.all():
        docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb.id).all()
        for d in docs:
            delete_kb_file(d.file_path)
        db.delete(kb)
        purged += 1

    if purged > 0:
        db.commit()
    return purged

def _days_until_purge(archived_at: Optional[datetime.datetime]) -> int:
    if not archived_at:
        return ARCHIVE_RETENTION_DAYS
    elapsed = (datetime.datetime.utcnow() - archived_at).days
    return max(0, ARCHIVE_RETENTION_DAYS - elapsed)

@app.get("/api/archive")
def list_archived_items(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    purge_expired_archived_items(db, user_id=current_user.id)

    archived_threads = db.query(ChatThread).filter(
        ChatThread.user_id == current_user.id,
        ChatThread.is_archived == True,
    ).order_by(ChatThread.created_at.desc()).all()

    archived_kbs = db.query(CustomKnowledgeBase).filter(
        CustomKnowledgeBase.user_id == current_user.id,
        CustomKnowledgeBase.is_archived == True,
    ).order_by(CustomKnowledgeBase.created_at.desc()).all()

    archived_canvases = db.query(ResearchNotebook).filter(
        ResearchNotebook.user_id == current_user.id,
        ResearchNotebook.is_archived == True,
    ).order_by(ResearchNotebook.updated_at.desc()).all()

    return {
        "threads": [
            {
                "id": str(t.id),
                "title": t.title,
                "is_pinned": t.is_pinned,
                "is_archived": True,
                "archived_at": t.archived_at.isoformat() if t.archived_at else None,
                "days_remaining": _days_until_purge(t.archived_at),
                "created_at": t.created_at.isoformat(),
            }
            for t in archived_threads
        ],
        "vaults": [
            {
                "id": str(kb.id),
                "name": kb.name,
                "description": kb.description,
                "status": kb.status,
                "is_archived": True,
                "archived_at": kb.archived_at.isoformat() if kb.archived_at else None,
                "days_remaining": _days_until_purge(kb.archived_at),
                "created_at": kb.created_at.isoformat(),
                "documents_count": db.query(CustomDocument).filter(CustomDocument.kb_id == kb.id).count(),
            }
            for kb in archived_kbs
        ],
        "canvases": [
            {
                **_serialize_canvas(
                    nb,
                    clip_count=db.query(ResearchClip).filter(ResearchClip.notebook_id == nb.id).count(),
                ),
                "archived_at": nb.archived_at.isoformat() if nb.archived_at else None,
                "days_remaining": _days_until_purge(nb.archived_at),
            }
            for nb in archived_canvases
        ],
    }

@app.get("/api/canvases/{canvas_id}/clips")
def list_canvas_clips(canvas_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")
    nb = db.query(ResearchNotebook).filter(ResearchNotebook.id == nb_uuid, ResearchNotebook.user_id == current_user.id).first()
    if not nb:
        raise HTTPException(status_code=404, detail="Research canvas not found")
    clips = db.query(ResearchClip).filter(ResearchClip.notebook_id == nb_uuid).order_by(ResearchClip.created_at.desc()).all()
    return [_serialize_clip(c) for c in clips]

@app.post("/api/canvases/{canvas_id}/clips")
def add_canvas_clip(canvas_id: str, payload: CanvasClipCreateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")
    nb = db.query(ResearchNotebook).filter(ResearchNotebook.id == nb_uuid, ResearchNotebook.user_id == current_user.id).first()
    if not nb:
        raise HTTPException(status_code=404, detail="Research canvas not found")

    allowed_types = {"response", "citation", "note", "link", "vault_excerpt"}
    clip_type = payload.clip_type if payload.clip_type in allowed_types else "note"
    clip = ResearchClip(
        notebook_id=nb_uuid,
        user_id=current_user.id,
        clip_type=clip_type,
        title=(payload.title or "Research Clip").strip()[:160],
        content=payload.content.strip(),
        source_meta=payload.source_meta or {},
        tags=[t.strip() for t in (payload.tags or []) if t.strip()][:10],
        notes=(payload.notes or "").strip() or None,
    )
    nb.updated_at = datetime.datetime.utcnow()
    db.add(clip)
    db.commit()
    db.refresh(clip)
    return _serialize_clip(clip)

@app.patch("/api/canvases/{canvas_id}/clips/{clip_id}")
def update_canvas_clip(canvas_id: str, clip_id: str, payload: CanvasClipUpdateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
        clip_uuid = pyuuid.UUID(clip_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
    clip = db.query(ResearchClip).filter(
        ResearchClip.id == clip_uuid,
        ResearchClip.notebook_id == nb_uuid,
        ResearchClip.user_id == current_user.id,
    ).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    if payload.title is not None and payload.title.strip():
        clip.title = payload.title.strip()[:160]
    if payload.notes is not None:
        clip.notes = payload.notes
    if payload.tags is not None:
        clip.tags = [t.strip() for t in payload.tags if t.strip()][:10]
    db.commit()
    db.refresh(clip)
    return _serialize_clip(clip)

@app.delete("/api/canvases/{canvas_id}/clips/{clip_id}")
def delete_canvas_clip(canvas_id: str, clip_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
        clip_uuid = pyuuid.UUID(clip_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
    clip = db.query(ResearchClip).filter(
        ResearchClip.id == clip_uuid,
        ResearchClip.notebook_id == nb_uuid,
        ResearchClip.user_id == current_user.id,
    ).first()
    if not clip:
        raise HTTPException(status_code=404, detail="Clip not found")
    db.delete(clip)
    db.commit()
    return {"status": "success"}

@app.post("/api/canvases/{canvas_id}/synthesize")
async def synthesize_research_canvas(canvas_id: str, payload: CanvasSynthesizeRequest, current_user: User = Depends(get_current_user)):
    try:
        nb_uuid = pyuuid.UUID(canvas_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid canvas_id format")

    db = SessionLocal()
    try:
        nb = db.query(ResearchNotebook).filter(
            ResearchNotebook.id == nb_uuid,
            ResearchNotebook.user_id == current_user.id,
        ).first()
        if not nb:
            raise HTTPException(status_code=404, detail="Research canvas not found")
        clips = db.query(ResearchClip).filter(ResearchClip.notebook_id == nb_uuid).order_by(ResearchClip.created_at.asc()).all()
        if not clips:
            raise HTTPException(status_code=400, detail="Pin at least one response, citation, or note before synthesizing.")
        nb_title = nb.title
        nb_topic = nb.topic_type
        serialized = [_serialize_clip(c) for c in clips]
    finally:
        db.close()

    try:
        draft = await asyncio.to_thread(synthesize_canvas_brief, nb_title, nb_topic, payload.instruction, serialized)
        return {"draft": draft}
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"Synthesis failed: {e}")

def _is_gemini_configured() -> bool:
    return bool(settings.GEMINI_API_KEY and settings.GEMINI_API_KEY != "your_gemini_api_key_here")

def _is_groq_configured() -> bool:
    return bool(settings.GROQ_API_KEY and settings.GROQ_API_KEY != "gsk_your_groq_api_key_here")

def _is_openrouter_configured() -> bool:
    return bool(settings.OPENROUTER_API_KEY and settings.OPENROUTER_API_KEY != "sk-or-your_openrouter_key_here")

def _llm_provider_order() -> List[str]:
    pref = (settings.LLM_PROVIDER or "gemini").strip().lower()
    if pref == "openrouter":
        return ["openrouter", "groq", "gemini"]
    if pref == "groq":
        return ["groq", "openrouter", "gemini"]
    return ["gemini", "openrouter", "groq"]

def _run_short_completion(system_msg: str, user_prompt: str, max_tokens: int = 100, temperature: float = 0.1) -> Optional[str]:
    """Runs a short non-streaming completion across configured providers in priority order."""
    for provider in _llm_provider_order():
        if provider == "gemini" and _is_gemini_configured():
            try:
                from google import genai
                from google.genai import types
                g_client = genai.Client(api_key=settings.GEMINI_API_KEY)
                response = g_client.models.generate_content(
                    model=settings.GEMINI_CHAT_MODEL,
                    contents=user_prompt,
                    config=types.GenerateContentConfig(
                        system_instruction=system_msg,
                        temperature=temperature,
                        max_output_tokens=max_tokens,
                    ),
                )
                if response.text and response.text.strip():
                    return response.text.strip()
            except Exception as e:
                print(f"Gemini short completion failed: {e}")

        elif provider == "groq" and _is_groq_configured():
            try:
                from groq import Groq
                client = Groq(api_key=settings.GROQ_API_KEY)
                completion = client.chat.completions.create(
                    model="openai/gpt-oss-120b",
                    messages=[
                        {"role": "system", "content": system_msg},
                        {"role": "user", "content": user_prompt},
                    ],
                    temperature=temperature,
                    max_tokens=max_tokens,
                )
                val = completion.choices[0].message.content
                if val and val.strip():
                    return val.strip()
            except Exception as e:
                print(f"Groq short completion failed: {e}")

        elif provider == "openrouter" and _is_openrouter_configured():
            try:
                resp = _requests.post(
                    "https://openrouter.ai/api/v1/chat/completions",
                    json={
                        "model": settings.OPENROUTER_MODEL,
                        "messages": [
                            {"role": "system", "content": system_msg},
                            {"role": "user", "content": user_prompt},
                        ],
                        "temperature": temperature,
                        "max_tokens": max_tokens,
                    },
                    headers={
                        "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
                        "Content-Type": "application/json",
                    },
                    timeout=30,
                )
                if resp.status_code == 200:
                    val = resp.json().get("choices", [{}])[0].get("message", {}).get("content")
                    if val and val.strip():
                        return val.strip()
            except Exception as e:
                print(f"OpenRouter short completion failed: {e}")

    return None

def generate_mediator_query(user_query: str, custom_context: str) -> str:
    """
    Generates an optimized statutory search query from the user query and custom vault context.
    """
    prompt = f"""You are a legal assistant. Analyze the user query and the custom document text below:

User Query: "{user_query}"
Custom Document Context:
{custom_context}

Identify any specific Indian acts, sections, rules, or legal provisions mentioned or implied in the Custom Document Context.
Construct a search query optimized for database retrieval.
The query should be a concise phrase of key legal terms and act/section titles.
For example, if the document mentions "Section 106 Transfer of Property Act eviction notice", return "Transfer of Property Act Section 106 eviction notice".
If no specific acts or sections are found, output a keyword query summarizing the legal issue.
Output ONLY the final search query text. Do not write any explanations, preamble, or markdown formatting."""

    val = _run_short_completion("You are a helpful legal query generator.", prompt, max_tokens=100, temperature=0.1)
    if val:
        if val.startswith('"') and val.endswith('"'):
            val = val[1:-1].strip()
        return val
    return user_query

def _fallback_short_title(user_query: str) -> str:
    words = [w for w in user_query.strip().split() if w]
    snippet = " ".join(words[:5])
    return snippet[:60] if snippet else "New Research"

def generate_thread_title(user_query: str, assistant_reply: str) -> str:
    """Generate a concise 4-5 word chat thread title from the first exchange."""
    prompt = (
        "Summarize the following research conversation into a concise, descriptive title of 4 to 5 words.\n"
        "Return ONLY the title text. No quotes, no markdown, no trailing punctuation.\n\n"
        f"User prompt: {user_query[:500]}\n"
        f"Assistant response: {assistant_reply[:800]}"
    )

    val = _run_short_completion(
        "You generate concise 4-5 word conversation titles.",
        prompt,
        max_tokens=32,
        temperature=0.2,
    )
    if val:
        cleaned = val.strip().strip('"\'`*#').rstrip(".:;!?")
        words = [w for w in cleaned.split() if w]
        if words:
            return " ".join(words[:6])[:60]
    return _fallback_short_title(user_query)

async def _iter_sync_stream_async(sync_token_fn):
    """
    Runs a blocking synchronous token generator in a background thread and yields
    tokens asynchronously over an asyncio.Queue so concurrent SSE streams never block
    the FastAPI event loop.
    """
    import threading
    loop = asyncio.get_running_loop()
    queue: asyncio.Queue = asyncio.Queue()
    _SENTINEL = object()

    def _worker():
        try:
            for item in sync_token_fn():
                loop.call_soon_threadsafe(queue.put_nowait, ("item", item))
        except Exception as err:
            loop.call_soon_threadsafe(queue.put_nowait, ("err", err))
        finally:
            loop.call_soon_threadsafe(queue.put_nowait, ("done", _SENTINEL))

    threading.Thread(target=_worker, daemon=True).start()

    while True:
        kind, payload = await queue.get()
        if kind == "done":
            break
        if kind == "err":
            raise payload
        yield payload

async def chat_stream_generator(
    request: ChatRequest,
    current_user_id: pyuuid.UUID,
    active_thread_uuid: Optional[pyuuid.UUID] = None,
    created_thread_payload: Optional[Dict[str, Any]] = None,
    should_generate_title: bool = False,
):
    """
    Asynchronous SSE stream generator.
    Opens a short-lived DB session ONLY for RAG lookup (released before LLM streaming)
    and a short-lived DB session at the end to persist the response and title.
    """
    try:
        if created_thread_payload:
            yield f"event: thread\ndata: {json.dumps(created_thread_payload)}\n\n"

        user_query = request.messages[-1].content
        sources = []
        sources_payload = []
        active_model = None
        search_meta = None
        
        # 1. RAG pipeline (short-lived DB session released before streaming)
        custom_chunks = []
        custom_kb_name = None
        search_query = user_query
        if len(request.messages) > 1:
            search_query = await asyncio.to_thread(
                contextualize_search_query,
                [{"role": m.role, "content": m.content} for m in request.messages],
                user_query,
            )

        has_selected_kb = bool(request.selected_kb_id and request.selected_kb_id != "none")
        effective_augmented_mode = request.augmented_mode or has_selected_kb

        if effective_augmented_mode:
            rag_db = SessionLocal()
            try:
                if has_selected_kb:
                    try:
                        kb_uuid = pyuuid.UUID(request.selected_kb_id)
                        kb = rag_db.query(CustomKnowledgeBase).filter(
                            CustomKnowledgeBase.id == kb_uuid,
                            CustomKnowledgeBase.user_id == current_user_id,
                            CustomKnowledgeBase.is_archived == False,
                        ).first()
                        if kb:
                            custom_kb_name = kb.name
                            yield f"event: status\ndata: {json.dumps(f'Searching custom vault context ({kb.name})...')}\n\n"
                            await asyncio.sleep(0.05)

                            query_vector = await asyncio.to_thread(get_query_embedding, search_query)
                            if not all(v == 0.0 for v in query_vector):
                                sql = text("""
                                    SELECT chunk.content, doc.filename,
                                           (1 - (chunk.embedding <=> CAST(:query_embedding AS vector))) AS score
                                    FROM custom_document_chunks chunk
                                    JOIN custom_documents doc ON doc.id = chunk.document_id
                                    WHERE doc.kb_id = :kb_id AND doc.status = 'completed'
                                      AND chunk.embedding IS NOT NULL
                                    ORDER BY chunk.embedding <=> CAST(:query_embedding AS vector)
                                    LIMIT 6;
                                """)
                                res = rag_db.execute(sql, {"query_embedding": query_vector, "kb_id": kb_uuid})
                                for row in res:
                                    if float(row.score or 0.0) >= 0.28:
                                        custom_chunks.append({
                                            "filename": row.filename,
                                            "content": row.content,
                                            "score": float(row.score or 0.0),
                                        })

                            if custom_chunks:
                                yield f"event: status\ndata: {json.dumps('Extracting key legal concepts from your vault documents...')}\n\n"
                                await asyncio.sleep(0.05)
                                custom_context_text = "\n\n".join([f"[{c['filename']}]: {c['content']}" for c in custom_chunks])
                                search_query = await asyncio.to_thread(generate_mediator_query, search_query, custom_context_text)
                                print(f"Generated mediator search query signature: {search_query}")
                    except Exception as kb_err:
                        print(f"Error querying custom KB: {kb_err}")

                yield f"event: status\ndata: {json.dumps('Querying statutory vector database (Hybrid Search)...')}\n\n"
                await asyncio.sleep(0.05)

                try:
                    search_start = time.time()
                    candidate_sources = await asyncio.to_thread(hybrid_search_rrf, rag_db, search_query, 6)
                    search_time_ms = int((time.time() - search_start) * 1000)
                except Exception as search_err:
                    print(f"RAG search exception: {search_err}")
                    candidate_sources = []
                    search_time_ms = 0
                    yield f"event: status\ndata: {json.dumps('RAG lookup failed. Defaulting to standard inference...')}\n\n"
                    await asyncio.sleep(0.05)
            finally:
                rag_db.close()

            # Pydantic Retrieval Grader Guardrail (filters out irrelevant false positives)
            yield f"event: status\ndata: {json.dumps('Verifying retrieved sources with grounding guardrails...')}\n\n"
            assessment = await asyncio.to_thread(
                grade_retrieved_context,
                user_query,
                candidate_sources,
                custom_chunks,
            )
            sources = [candidate_sources[i - 1] for i in assessment.relevant_source_indices if 1 <= i <= len(candidate_sources)]
            custom_chunks = [custom_chunks[i - 1] for i in assessment.relevant_vault_indices if 1 <= i <= len(custom_chunks)]
            filtered_out = max(0, len(candidate_sources) - len(sources))

            if sources:
                def get_relative_pdf_path(source_file: str) -> str:
                    return os.path.basename(source_file) if source_file else ""

                sources_payload = [
                    {
                        "act_title": s["act_title"],
                        "section_title": s["section_title"],
                        "metadata": s["metadata"],
                        "pdf_name": os.path.basename(s["metadata"].get("source_file", "")) if s["metadata"] else "",
                        "pdf_relative_path": get_relative_pdf_path(s["metadata"].get("source_file", "")) if s["metadata"] else "",
                        "snippets": s["snippets"]
                    }
                    for s in sources
                ]
                yield f"event: sources\ndata: {json.dumps(sources_payload)}\n\n"

            search_meta = {
                "count": len(sources),
                "time_ms": search_time_ms,
                "type": "Hybrid Dense + Sparse (RRF)",
                "grounding_mode": assessment.grounding_mode,
                "grounding_reason": assessment.grounding_reason,
                "verified_citations": assessment.verified_citations,
                "filtered_out": filtered_out,
            }
            yield f"event: search_stats\ndata: {json.dumps(search_meta)}\n\n"
            yield f"event: grounding\ndata: {json.dumps({'mode': assessment.grounding_mode, 'reason': assessment.grounding_reason, 'verified_citations': assessment.verified_citations, 'filtered_out': filtered_out})}\n\n"
        else:
            from app.rag_guardrails import RetrievalAssessment
            assessment = RetrievalAssessment(
                query_intent="general_research",
                relevant_source_indices=[],
                relevant_vault_indices=[],
                grounding_mode="parametric_fallback",
                grounding_reason="Statutory RAG mode disabled by user.",
                verified_citations=[],
            )

        # 2. Build strict Pydantic-guided system prompt
        system_prompt = build_grounded_system_prompt(
            assessment=assessment,
            verified_sources=sources,
            verified_vault_chunks=custom_chunks,
            custom_kb_name=custom_kb_name,
            has_selected_kb=has_selected_kb and custom_kb_name is not None,
            augmented_mode=effective_augmented_mode,
        )

        # 3. Stream Inference (Unified Gemini Primary or Groq, non-blocking async queue)
        yield f"event: status\ndata: {json.dumps('Synthesizing professional legal response...')}\n\n"
        await asyncio.sleep(0.05)

        llm_messages = [{"role": "system", "content": system_prompt}]
        for msg in request.messages:
            role = "user" if msg.role == "user" else "assistant"
            llm_messages.append({"role": role, "content": msg.content})

        response_content = ""
        inference_succeeded = False

        for provider in _llm_provider_order():
            if inference_succeeded:
                break

            if provider == "gemini" and _is_gemini_configured():
                try:
                    from google import genai
                    from google.genai import types

                    gemini_client = genai.Client(
                        api_key=settings.GEMINI_API_KEY,
                        http_options=types.HttpOptions(api_version="v1beta")
                    )

                    contents = []
                    for m in request.messages[:-1]:
                        role = "user" if m.role == "user" else "model"
                        contents.append(
                            types.Content(
                                role=role,
                                parts=[types.Part.from_text(text=m.content)]
                            )
                        )
                    contents.append(
                        types.Content(
                            role="user",
                            parts=[types.Part.from_text(text=user_query)]
                        )
                    )

                    active_model = settings.GEMINI_CHAT_MODEL
                    yield f"event: model\ndata: {json.dumps(active_model)}\n\n"

                    def _sync_gemini():
                        resp = gemini_client.models.generate_content_stream(
                            model=settings.GEMINI_CHAT_MODEL,
                            contents=contents,
                            config=types.GenerateContentConfig(
                                system_instruction=system_prompt,
                                temperature=0.1
                            )
                        )
                        for chunk in resp:
                            if chunk.text:
                                yield chunk.text

                    async for token in _iter_sync_stream_async(_sync_gemini):
                        response_content += token
                        yield f"event: token\ndata: {json.dumps(token)}\n\n"

                    inference_succeeded = True
                except Exception as gemini_err:
                    print(f"Gemini inference failed: {gemini_err}. Trying next fallback...")
                    response_content = ""

            elif provider == "groq" and _is_groq_configured():
                try:
                    from groq import Groq
                    client = Groq(api_key=settings.GROQ_API_KEY)
                    active_model = "openai/gpt-oss-120b"
                    yield f"event: model\ndata: {json.dumps(active_model)}\n\n"

                    def _sync_groq():
                        completion = client.chat.completions.create(
                            model="openai/gpt-oss-120b",
                            messages=llm_messages,
                            temperature=0.1,
                            max_tokens=2048,
                            stream=True
                        )
                        for chunk in completion:
                            token = chunk.choices[0].delta.content or ""
                            if token:
                                yield token

                    async for token in _iter_sync_stream_async(_sync_groq):
                        response_content += token
                        yield f"event: token\ndata: {json.dumps(token)}\n\n"

                    inference_succeeded = True
                except Exception as groq_err:
                    print(f"Groq inference failed: {groq_err}. Trying next fallback...")
                    response_content = ""

            elif provider == "openrouter" and _is_openrouter_configured():
                try:
                    yield f"event: status\ndata: {json.dumps('Connecting to OpenRouter for inference...')}\n\n"
                    active_model = settings.OPENROUTER_MODEL
                    yield f"event: model\ndata: {json.dumps(active_model)}\n\n"

                    def _sync_openrouter():
                        resp = _requests.post(
                            "https://openrouter.ai/api/v1/chat/completions",
                            json={
                                "model": settings.OPENROUTER_MODEL,
                                "messages": llm_messages,
                                "temperature": 0.1,
                                "max_tokens": 2048,
                                "stream": True,
                            },
                            headers={
                                "Authorization": f"Bearer {settings.OPENROUTER_API_KEY}",
                                "Content-Type": "application/json",
                            },
                            timeout=120,
                            stream=True,
                        )
                        if resp.status_code != 200:
                            raise RuntimeError(f"OpenRouter returned {resp.status_code}: {resp.text[:300]}")
                        resp.encoding = "utf-8"
                        for line in resp.iter_lines(decode_unicode=True):
                            if not line or not line.startswith("data:"):
                                continue
                            payload = line[6:].strip()
                            if payload == "[DONE]":
                                break
                            try:
                                chunk = json.loads(payload)
                                token = chunk.get("choices", [{}])[0].get("delta", {}).get("content") or ""
                                if token:
                                    yield token
                            except Exception:
                                continue

                    async for token in _iter_sync_stream_async(_sync_openrouter):
                        response_content += token
                        yield f"event: token\ndata: {json.dumps(token)}\n\n"

                    inference_succeeded = True
                except Exception as or_err:
                    print(f"OpenRouter inference failed: {or_err}. Trying next fallback...")
                    response_content = ""

        if not inference_succeeded:
            yield f"event: error\ndata: {json.dumps('Inference failed. Check your GEMINI_API_KEY (or fallback API keys) in .env.')}\n\n"

        # 4. Open short-lived DB session to save assistant response & generate thread title
        target_thread_uuid = active_thread_uuid
        if not target_thread_uuid and request.thread_id:
            try:
                target_thread_uuid = pyuuid.UUID(request.thread_id)
            except ValueError:
                target_thread_uuid = None

        if target_thread_uuid and response_content.strip():
            save_db = SessionLocal()
            try:
                thread_obj = save_db.query(ChatThread).filter(
                    ChatThread.id == target_thread_uuid,
                    ChatThread.user_id == current_user_id
                ).first()
                if thread_obj:
                    assistant_msg = ChatMessage(
                        thread_id=target_thread_uuid,
                        role="assistant",
                        content=response_content.strip(),
                        sources=sources_payload,
                        model=active_model,
                        search_meta=search_meta
                    )
                    save_db.add(assistant_msg)
                    save_db.commit()

                    if should_generate_title:
                        clean_reply = response_content.split("__KB_UTILIZATION_METADATA__:")[0].strip()
                        generated_title = await asyncio.to_thread(generate_thread_title, user_query, clean_reply)
                        if generated_title:
                            thread_obj.title = generated_title
                            save_db.commit()
                            yield f"event: thread_title\ndata: {json.dumps({'thread_id': str(target_thread_uuid), 'title': generated_title})}\n\n"
            except Exception as db_err:
                print(f"Error saving assistant message to DB: {db_err}")
                save_db.rollback()
            finally:
                save_db.close()

        yield "event: done\ndata: {}\n\n"

    except Exception as e:
        print(f"Critical stream generator crash: {e}")
        yield f"event: error\ndata: {json.dumps(f'Internal server stream error: {str(e)}')}\n\n"

@app.post("/api/chat")
async def chat_endpoint(request: ChatRequest, current_user: User = Depends(get_current_user)):
    """
    Main chat completion endpoint serving a text/event-stream.
    Uses a short-lived DB session so no DB connection is held open during SSE streaming.
    """
    active_thread_uuid: Optional[pyuuid.UUID] = None
    created_thread_payload: Optional[Dict[str, Any]] = None
    should_generate_title = False
    current_user_id = current_user.id

    if request.messages:
        user_query = request.messages[-1].content
        db = SessionLocal()
        try:
            thread_obj = None
            if request.thread_id and request.thread_id.strip():
                try:
                    candidate_uuid = pyuuid.UUID(request.thread_id.strip())
                    thread_obj = db.query(ChatThread).filter(
                        ChatThread.id == candidate_uuid,
                        ChatThread.user_id == current_user_id
                    ).first()
                except ValueError:
                    thread_obj = None

            if not thread_obj:
                thread_obj = ChatThread(
                    user_id=current_user_id,
                    title=_fallback_short_title(user_query)
                )
                db.add(thread_obj)
                db.commit()
                db.refresh(thread_obj)
                created_thread_payload = {
                    "id": str(thread_obj.id),
                    "title": thread_obj.title,
                    "is_pinned": thread_obj.is_pinned,
                    "created_at": thread_obj.created_at.isoformat()
                }
                should_generate_title = True
            else:
                existing_msg_count = db.query(ChatMessage).filter(ChatMessage.thread_id == thread_obj.id).count()
                if existing_msg_count == 0 or not (thread_obj.title or "").strip():
                    should_generate_title = True

            active_thread_uuid = thread_obj.id

            last_msg = db.query(ChatMessage).filter(ChatMessage.thread_id == active_thread_uuid).order_by(ChatMessage.created_at.desc()).first()
            if not last_msg or last_msg.role != "user" or last_msg.content != user_query:
                user_msg = ChatMessage(
                    thread_id=active_thread_uuid,
                    role="user",
                    content=user_query
                )
                db.add(user_msg)
                db.commit()
        except Exception as db_err:
            print(f"Error preparing thread or saving user message to DB: {db_err}")
            db.rollback()
        finally:
            db.close()

    return StreamingResponse(
        chat_stream_generator(
            request,
            current_user_id=current_user_id,
            active_thread_uuid=active_thread_uuid,
            created_thread_payload=created_thread_payload,
            should_generate_title=should_generate_title,
        ),
        media_type="text/event-stream"
    )

# =====================================================================
# CUSTOM KNOWLEDGE BASE VAULT ENDPOINTS
# =====================================================================

@app.post("/api/kb")
def create_knowledge_base(payload: KBCreateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    # Limit to 10 vaults per user
    existing_count = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.user_id == current_user.id).count()
    if existing_count >= 10:
        raise HTTPException(status_code=400, detail="You have reached the maximum limit of 10 custom vaults.")
        
    kb = CustomKnowledgeBase(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description.strip() if payload.description else None,
        status="ready" # Starts as ready until a document is uploaded which triggers "processing"
    )
    db.add(kb)
    db.commit()
    db.refresh(kb)
    
    return {
        "id": str(kb.id),
        "name": kb.name,
        "description": kb.description,
        "status": kb.status,
        "created_at": kb.created_at.isoformat(),
        "documents": []
    }

@app.get("/api/kb")
def list_knowledge_bases(db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    kbs = db.query(CustomKnowledgeBase).filter(
        CustomKnowledgeBase.user_id == current_user.id,
        CustomKnowledgeBase.is_archived == False,
    ).order_by(CustomKnowledgeBase.created_at.desc()).all()
    result = []
    for kb in kbs:
        docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb.id).all()
        result.append({
            "id": str(kb.id),
            "name": kb.name,
            "description": kb.description,
            "status": kb.status,
            "created_at": kb.created_at.isoformat(),
            "documents": [
                {
                    "id": str(d.id),
                    "filename": d.filename,
                    "file_size": d.file_size,
                    "status": d.status,
                    "error_message": d.error_message,
                    "created_at": d.created_at.isoformat()
                }
                for d in docs
            ]
        })
    return result

@app.get("/api/kb/{kb_id}")
def get_knowledge_base(kb_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb.id).all()
    return {
        "id": str(kb.id),
        "name": kb.name,
        "description": kb.description,
        "status": kb.status,
        "created_at": kb.created_at.isoformat(),
        "documents": [
            {
                "id": str(d.id),
                "filename": d.filename,
                "file_size": d.file_size,
                "status": d.status,
                "error_message": d.error_message,
                "created_at": d.created_at.isoformat()
            }
            for d in docs
        ]
    }

@app.patch("/api/kb/{kb_id}")
def update_knowledge_base(kb_id: str, payload: KBUpdateRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=400, detail="Vault name is required")
    kb.name = name[:120]
    if payload.description is not None:
        kb.description = payload.description.strip() or None
    db.commit()
    db.refresh(kb)
    return {
        "id": str(kb.id),
        "name": kb.name,
        "description": kb.description,
        "status": kb.status,
        "created_at": kb.created_at.isoformat(),
    }

@app.put("/api/kb/{kb_id}/archive")
def toggle_archive_knowledge_base(kb_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
    kb.is_archived = not kb.is_archived
    kb.archived_at = datetime.datetime.utcnow() if kb.is_archived else None
    db.commit()
    db.refresh(kb)
    return {"status": "success", "is_archived": kb.is_archived}

@app.delete("/api/kb/{kb_id}")
def delete_knowledge_base(kb_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    # Get all documents to clean up files from storage
    docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb.id).all()
    for d in docs:
        delete_kb_file(d.file_path)
                
    db.delete(kb)
    db.commit()
    
    # Also remove empty vault folder on disk if exists
    upload_dir = os.path.join("uploads", kb_id)
    if os.path.exists(upload_dir):
        try:
            # Delete folder contents recursively just in case
            for f in os.listdir(upload_dir):
                os.remove(os.path.join(upload_dir, f))
            os.rmdir(upload_dir)
        except Exception:
            pass
            
    return {"message": "Vault successfully deleted"}

@app.post("/api/kb/{kb_id}/upload")
def upload_kb_document(
    kb_id: str,
    background_tasks: BackgroundTasks,
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    current_user: User = Depends(get_current_user)
):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    # 1. Limit check: max 5 files per vault
    doc_count = db.query(CustomDocument).filter(CustomDocument.kb_id == kb_uuid).count()
    if doc_count >= 5:
        raise HTTPException(status_code=400, detail="This vault has reached the limit of 5 uploaded files.")
        
    # 2. Format check
    filename = file.filename
    ext = os.path.splitext(filename)[1].lower()
    if ext not in [".pdf", ".docx", ".doc", ".txt"]:
        raise HTTPException(status_code=400, detail="Unsupported format. Only .pdf, .docx, and .txt files are allowed.")
        
    # 3. File size check (20MB per file, 100MB total per vault)
    max_file_bytes = 20 * 1024 * 1024
    max_vault_bytes = 100 * 1024 * 1024
    file.file.seek(0, os.SEEK_END)
    file_size = file.file.tell()
    file.file.seek(0)
    if file_size > max_file_bytes:
        raise HTTPException(status_code=400, detail="File size exceeds the maximum limit of 20MB.")

    existing_docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb_uuid).all()
    current_vault_bytes = sum((d.file_size or 0) for d in existing_docs)
    if current_vault_bytes + file_size > max_vault_bytes:
        remaining_mb = max(0.0, (max_vault_bytes - current_vault_bytes) / (1024 * 1024))
        raise HTTPException(
            status_code=400,
            detail=f"Vault storage limit (100MB) exceeded. {remaining_mb:.1f}MB remaining in this vault.",
        )
        
    # 4. Save to GCS (or local uploads directory in dev)
    safe_filename = "".join(c for c in filename if c.isalnum() or c in "._- ")
    content_bytes = file.file.read()
    file_path = save_kb_file(kb_id, safe_filename, content_bytes)
        
    # 5. Create CustomDocument record
    doc = CustomDocument(
        kb_id=kb_uuid,
        filename=safe_filename,
        file_size=file_size,
        file_path=file_path,
        status="uploaded"
    )
    db.add(doc)
    
    # Force vault status to processing
    kb.status = "processing"
    db.commit()
    db.refresh(doc)
    
    # 6. Trigger background ingestion with its own DB session
    background_tasks.add_task(process_kb_document, None, kb_id, str(doc.id))
    
    return {
        "id": str(doc.id),
        "filename": doc.filename,
        "file_size": doc.file_size,
        "status": doc.status,
        "created_at": doc.created_at.isoformat()
    }

@app.delete("/api/kb/{kb_id}/documents/{doc_id}")
def delete_kb_document(kb_id: str, doc_id: str, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(kb_id)
        doc_uuid = pyuuid.UUID(doc_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_uuid, CustomDocument.kb_id == kb_uuid).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found inside this vault")
        
    # Clean file from storage
    delete_kb_file(doc.file_path)
            
    db.delete(doc)
    db.commit()
    
    # Re-evaluate KB status if remaining docs are completed
    remaining_docs = db.query(CustomDocument).filter(CustomDocument.kb_id == kb_uuid).all()
    if not remaining_docs:
        kb.status = "ready"
    elif all(d.status == "completed" for d in remaining_docs):
        kb.status = "ready"
    else:
        kb.status = "processing"
    db.commit()
    
    return {"message": "Document successfully deleted"}

@app.get("/api/kb/{kb_id}/documents/{doc_id}/download")
def download_kb_document(
    kb_id: str, 
    doc_id: str, 
    token: Optional[str] = None, 
    db: Session = Depends(get_db), 
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(HTTPBearer(auto_error=False))
):
    auth_token = None
    if credentials:
        auth_token = credentials.credentials
    elif token:
        auth_token = token
        
    if not auth_token:
        raise HTTPException(status_code=401, detail="Authentication credentials not provided")
        
    try:
        payload = jwt.decode(auth_token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid token payload")
        user_uuid = pyuuid.UUID(user_id)
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")
        
    current_user = db.query(User).filter(User.id == user_uuid).first()
    if not current_user:
        raise HTTPException(status_code=401, detail="User not found")

    try:
        kb_uuid = pyuuid.UUID(kb_id)
        doc_uuid = pyuuid.UUID(doc_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_uuid, CustomDocument.kb_id == kb_uuid).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found inside this vault")
        
    file_bytes = read_kb_file_bytes(doc.file_path)
    if file_bytes is None:
        raise HTTPException(status_code=404, detail="File not found in storage")

    ext = os.path.splitext(doc.filename.lower())[1]
    if ext == ".pdf":
        media_type = "application/pdf"
    elif ext == ".txt":
        media_type = "text/plain; charset=utf-8"
    elif ext in (".docx", ".doc"):
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    else:
        media_type = "application/octet-stream"

    return StreamingResponse(
        io.BytesIO(file_bytes),
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{_safe_disposition_filename(doc.filename)}"'},
    )

@app.get("/api/kb/preview/{vault_name}/{filename}")
def preview_kb_document_by_name(
    vault_name: str, 
    filename: str, 
    token: Optional[str] = None, 
    db: Session = Depends(get_db), 
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(HTTPBearer(auto_error=False))
):
    auth_token = None
    if credentials:
        auth_token = credentials.credentials
    elif token:
        auth_token = token
        
    if not auth_token:
        raise HTTPException(status_code=401, detail="Authentication credentials not provided")
        
    try:
        payload = jwt.decode(auth_token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        user_id = payload.get("sub")
        if not user_id:
            raise HTTPException(status_code=401, detail="Invalid token payload")
        user_uuid = pyuuid.UUID(user_id)
    except (jwt.PyJWTError, ValueError):
        raise HTTPException(status_code=401, detail="Invalid or expired token")
        
    current_user = db.query(User).filter(User.id == user_uuid).first()
    if not current_user:
        raise HTTPException(status_code=401, detail="User not found")

    kb = db.query(CustomKnowledgeBase).filter(
        CustomKnowledgeBase.name == vault_name, 
        CustomKnowledgeBase.user_id == current_user.id
    ).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    doc = db.query(CustomDocument).filter(
        CustomDocument.filename == filename, 
        CustomDocument.kb_id == kb.id
    ).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found inside this vault")
        
    file_bytes = read_kb_file_bytes(doc.file_path)
    if file_bytes is None:
        raise HTTPException(status_code=404, detail="File not found in storage")
        
    ext = os.path.splitext(doc.filename.lower())[1]
    if ext == ".pdf":
        media_type = "application/pdf"
    elif ext == ".txt":
        media_type = "text/plain; charset=utf-8"
    elif ext in (".docx", ".doc"):
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    else:
        media_type = "application/octet-stream"
        
    return StreamingResponse(
        io.BytesIO(file_bytes),
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{_safe_disposition_filename(doc.filename)}"'},
    )

class TicketRequest(BaseModel):
    kb_id: str
    doc_id: str

@app.post("/api/kb/tickets")
def create_preview_ticket(request: TicketRequest, db: Session = Depends(get_db), current_user: User = Depends(get_current_user)):
    try:
        kb_uuid = pyuuid.UUID(request.kb_id)
        doc_uuid = pyuuid.UUID(request.doc_id)
    except ValueError:
        raise HTTPException(status_code=400, detail="Invalid UUID format")
        
    kb = db.query(CustomKnowledgeBase).filter(CustomKnowledgeBase.id == kb_uuid, CustomKnowledgeBase.user_id == current_user.id).first()
    if not kb:
        raise HTTPException(status_code=404, detail="Vault not found")
        
    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_uuid, CustomDocument.kb_id == kb_uuid).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
        
    ticket_token = jwt.encode(
        {
            "doc_id": str(doc.id),
            "purpose": "kb_preview",
            "exp": datetime.datetime.utcnow() + datetime.timedelta(seconds=60),
        },
        JWT_SECRET,
        algorithm=JWT_ALGORITHM,
    )
    return {"ticket": ticket_token}

@app.get("/api/kb/view-file/{ticket_id}")
def view_file_by_ticket(ticket_id: str, db: Session = Depends(get_db)):
    try:
        ticket_data = jwt.decode(ticket_id, JWT_SECRET, algorithms=[JWT_ALGORITHM])
        if ticket_data.get("purpose") != "kb_preview":
            raise HTTPException(status_code=404, detail="Invalid preview ticket.")
        doc_uuid = pyuuid.UUID(ticket_data["doc_id"])
    except jwt.ExpiredSignatureError:
        raise HTTPException(status_code=410, detail="Preview ticket has expired.")
    except (jwt.PyJWTError, ValueError, KeyError):
        raise HTTPException(status_code=404, detail="Invalid, expired, or used preview ticket.")
    
    doc = db.query(CustomDocument).filter(CustomDocument.id == doc_uuid).first()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found")
        
    file_bytes = read_kb_file_bytes(doc.file_path)
    if file_bytes is None:
        raise HTTPException(status_code=404, detail="File not found in storage")
        
    ext = os.path.splitext(doc.filename.lower())[1]
    if ext == ".pdf":
        media_type = "application/pdf"
    elif ext == ".txt":
        media_type = "text/plain; charset=utf-8"
    elif ext in (".docx", ".doc"):
        media_type = "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    else:
        media_type = "application/octet-stream"
        
    return StreamingResponse(
        io.BytesIO(file_bytes),
        media_type=media_type,
        headers={"Content-Disposition": f'inline; filename="{_safe_disposition_filename(doc.filename)}"'},
    )

if __name__ == "__main__":
    import uvicorn
    uvicorn.run("main:app", host=settings.HOST, port=settings.PORT, reload=True)

