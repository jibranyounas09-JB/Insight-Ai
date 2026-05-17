import os
import uvicorn
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from dotenv import load_dotenv

# Load environment variables
load_dotenv(override=True)

# Import our modular routes
from api.routes.auth_routes import router as auth_router
from api.routes.data_routes import router as data_router
from api.routes.dashboard_routes import router as dashboard_router

app = FastAPI(
    title="Insight AI Backend",
    description="Unified backend with Service Layer Architecture",
    version="2.0.0",
)

# Health check endpoint
@app.get("/health")
def health_check():
    return {"status": "healthy", "service": "insight-ai-backend"}

@app.get("/")
def root():
    return {"message": "Insight AI Backend API", "docs": "/docs"}

# Set up CORS - Configure for production
allowed_origins = os.environ.get("ALLOWED_ORIGINS", "*").split(",")
origins = [origin.strip() for origin in allowed_origins]

app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=False if "*" in origins else True,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["*"],
)

# Register Routers
app.include_router(auth_router)
app.include_router(data_router)
app.include_router(dashboard_router)

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 8000))
    print(f"\n{'='*60}")
    print(f"Starting Insight AI Backend Server")
    print(f"{'='*60}")
    print(f"Port: {port}")
    print(f"Host: 0.0.0.0 (accessible from localhost and 127.0.0.1)")
    print(f"API Docs: http://localhost:{port}/docs")
    print(f"Health Check: http://localhost:{port}/health")
    print(f"{'='*60}\n")
    uvicorn.run("main:app", host="0.0.0.0", port=port, reload=True, log_level="info")
