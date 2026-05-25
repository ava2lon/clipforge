# ==============================================================================
# CLIPFORGE AI WORKFLOW ARCHITECTURE SYSTEM CONFIGURATION
# ==============================================================================
import os
from pathlib import Path
from typing import Dict, Any, List
from pydantic_settings import BaseSettings, SettingsConfigDict

class Settings(BaseSettings):
    """
    Production-Grade Configuration Management System for the AI Clipping SaaS.
    Enforces strict structural typing, environment segregation, and safe fallback systems.
    """
    
    # --------------------------------------------------------------------------
    # CORE ENVIRONMENT CONFIGURATIONS
    # --------------------------------------------------------------------------
    PROJECT_NAME: str = "ClipForge AI Core Engine"
    ENVIRONMENT: str = os.getenv("ENVIRONMENT", "production")  # production, staging, development
    DEBUG: bool = False
    SECRET_KEY: str  # Enforced via system secrets orchestration injection
    
    # --------------------------------------------------------------------------
    # NETWORK BOUNDARY BINDINGS
    # --------------------------------------------------------------------------
    HOST: str = "0.0.0.0"
    PORT: int = 7860
    
    # --------------------------------------------------------------------------
    # LOCAL PARTITION WORKSPACE PATHS
    # --------------------------------------------------------------------------
    LOCAL_STORAGE_DIR: Path = Path("/tmp/clipforge")
    
    @property
    def AUDIO_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "audio"
        
    @property
    def VIDEO_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "video"
        
    @property
    def CLIP_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "clips"
        
    @property
    def RENDER_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "renders"
        
    @property
    def TEMP_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "temp"
        
    @property
    def CACHE_DIR(self) -> Path:
        return self.LOCAL_STORAGE_DIR / "cache"

    # --------------------------------------------------------------------------
    # FASTER-WHISPER ML HARDWARE SETTINGS
    # --------------------------------------------------------------------------
    WHISPER_MODEL: str = "base"             # base, small, medium, large-v3
    WHISPER_DEVICE: str = "cpu"             # cpu, cuda (GPU passthrough enabled)
    WHISPER_COMPUTE_TYPE: str = "int8"      # int8, float16 (for hardware execution acceleration)
    
    # --------------------------------------------------------------------------
    # PIPELINE BUSINESS LOGIC RULES
    # --------------------------------------------------------------------------
    MAX_CLIPS_PER_JOB: int = 15
    TEMP_RENDER_DIR: str = "/tmp/clipforge/renders"
    TEMP_AUDIO_DIR: str = "/tmp/clipforge/audio"
    
    # --------------------------------------------------------------------------
    # SUPABASE DATABASE & OBJECT STORAGE SETS
    # --------------------------------------------------------------------------
    SUPABASE_URL: str
    SUPABASE_SERVICE_ROLE_KEY: str          # Required for security administrative RLS bypass
    SUPABASE_STORAGE_BUCKET: str = "clips"
    
    # --------------------------------------------------------------------------
    # METRIC LOGGING PLATFORM LEVELS
    # --------------------------------------------------------------------------
    LOG_LEVEL: str = "INFO"
    
    # Pydantic Settings internal tracking rules
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=True,
        extra="ignore"
    )

# Instantiate as a globally shared operational state container singleton
settings = Settings()
