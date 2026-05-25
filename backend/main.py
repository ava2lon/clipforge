import logging
from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from backend.config import settings
from backend.core.exceptions import PipelineError

# Initialize system logger
logging.basicConfig(level=settings.LOG_LEVEL)
logger = logging.getLogger("clipforge.core")

app = FastAPI(
    title=settings.PROJECT_NAME,
    version="1.0.0",
    debug=settings.DEBUG
)

# ---------------------------------------------------------
# CROSS-ORIGIN RESOURCE SHARING (CORS) SECURITY BOUNDARIES
# ---------------------------------------------------------
# Define origins authorized to call the backend APIs
origins = [
    "http://localhost:3000",    # React / Next.js local development node
    "http://localhost:5173",    # Vite local dev node
    "https://your-production-app.vercel.app" 
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=["*"],        # Allow GET, POST, OPTIONS, DELETE, etc.
    allow_headers=["*"],
)

# ---------------------------------------------------------
# GLOBAL PIPELINE EXCEPTION HANDLER
# ---------------------------------------------------------
@app.exception_handler(PipelineError)
async def pipeline_error_handler(request: Request, exc: PipelineError):
    """Intercepts internal engine exceptions and maps them to clean API contracts."""
    logger.error(f"Pipeline disruption caught on {request.url.path} during [{exc.stage}]: {exc.message}")
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={
            "success": False,
            "stage": exc.stage,
            "error": exc.message
        }
    )

# ---------------------------------------------------------
# CORE COMPONENT ROUTING ENDPOINTS
# ---------------------------------------------------------
@app.get("/health", status_code=status.HTTP_200_OK)
async def health_check():
    return {"status": "operational", "environment": settings.ENVIRONMENT}

@app.post("/api/v1/clips/upload", status_code=status.HTTP_201_CREATED)
async def process_incoming_asset(payload: dict):
    """
    Example ingestion target called by your frontend (/src) or automation engines.
    """
    logger.info(f"Asset ingestion event initialized: {payload.get('job_id')}")
    # Integration logic maps here (e.g., calling backend.storage.uploader)
    return {"success": True, "message": "Asset processing job added to distributed worker queue."}
  
