#!/usr/bin/env python3
"""
Health check script for deployment verification
Run this before deploying to ensure everything is configured correctly
"""

import os
import sys
from pathlib import Path

def check_env_file(env_path: Path, required_vars: list[str]) -> tuple[bool, list[str]]:
    """Check if environment file exists and has required variables"""
    if not env_path.exists():
        return False, [f"File not found: {env_path}"]
    
    missing = []
    with open(env_path, 'r') as f:
        content = f.read()
        for var in required_vars:
            if f"{var}=" not in content:
                missing.append(var)
    
    return len(missing) == 0, missing

def main():
    print("🔍 Deployment Readiness Check\n")
    print("=" * 60)
    
    all_good = True
    
    # Check backend .env
    print("\n📋 Backend Environment Variables:")
    backend_env = Path("backend/.env")
    backend_required = [
        "DATABASE_URL",
        "OPENROUTER_API_KEY",
        "GMAIL_USER",
        "GMAIL_APP_PASSWORD",
        "GOOGLE_CLIENT_ID",
        "GOOGLE_CLIENT_SECRET"
    ]
    
    ok, missing = check_env_file(backend_env, backend_required)
    if ok:
        print("   ✅ All required variables present")
    else:
        print(f"   ❌ Missing variables: {', '.join(missing)}")
        all_good = False
    
    # Check frontend .env.local
    print("\n📋 Frontend Environment Variables:")
    frontend_env = Path(".env.local")
    frontend_required = [
        "NEXT_PUBLIC_GOOGLE_CLIENT_ID",
        "NEXT_PUBLIC_BACKEND_URL"
    ]
    
    ok, missing = check_env_file(frontend_env, frontend_required)
    if ok:
        print("   ✅ All required variables present")
    else:
        print(f"   ❌ Missing variables: {', '.join(missing)}")
        all_good = False
    
    # Check Dockerfiles
    print("\n🐳 Docker Configuration:")
    backend_dockerfile = Path("backend/Dockerfile")
    frontend_dockerfile = Path("Dockerfile")
    
    if backend_dockerfile.exists():
        print("   ✅ Backend Dockerfile exists")
    else:
        print("   ❌ Backend Dockerfile missing")
        all_good = False
    
    if frontend_dockerfile.exists():
        print("   ✅ Frontend Dockerfile exists")
    else:
        print("   ❌ Frontend Dockerfile missing")
        all_good = False
    
    # Check .gitignore
    print("\n🔒 Security Check:")
    gitignore = Path(".gitignore")
    if gitignore.exists():
        with open(gitignore, 'r') as f:
            content = f.read()
            if ".env" in content and "backend/.env" in content:
                print("   ✅ .gitignore properly configured")
            else:
                print("   ⚠️  .gitignore may not exclude sensitive files")
                all_good = False
    else:
        print("   ❌ .gitignore missing")
        all_good = False
    
    # Check dependencies
    print("\n📦 Dependencies:")
    if Path("package.json").exists():
        print("   ✅ Frontend package.json exists")
    else:
        print("   ❌ Frontend package.json missing")
        all_good = False
    
    if Path("backend/requirements.txt").exists():
        print("   ✅ Backend requirements.txt exists")
    else:
        print("   ❌ Backend requirements.txt missing")
        all_good = False
    
    # Final verdict
    print("\n" + "=" * 60)
    if all_good:
        print("✅ All checks passed! Ready to deploy to DigitalOcean")
        print("\nNext steps:")
        print("1. Push code to GitHub")
        print("2. Follow DIGITALOCEAN_DEPLOYMENT.md guide")
        return 0
    else:
        print("❌ Some checks failed. Fix issues before deploying")
        print("\nSee DIGITALOCEAN_DEPLOYMENT.md for detailed setup")
        return 1

if __name__ == "__main__":
    sys.exit(main())
