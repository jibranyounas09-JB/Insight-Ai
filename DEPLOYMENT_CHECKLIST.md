# Deployment Checklist

## Before Pushing to GitHub

- [ ] Verify `.gitignore` excludes `.env` and `.env.local`
- [ ] Verify `backend/.env` is NOT committed (contains secrets)
- [ ] Verify `backend/core/data/` folders are NOT committed (user uploads)
- [ ] Test locally with `npm run dev` and `python backend/main.py`

## Push to GitHub

```bash
git init
git add .
git commit -m "Ready for deployment"
git remote add origin https://github.com/YOUR_USERNAME/fypinsightai.git
git branch -M main
git push -u origin main
```

## DigitalOcean Setup

### 1. Create App
- [ ] Go to DigitalOcean App Platform
- [ ] Connect GitHub repository
- [ ] Select `main` branch

### 2. Backend Service
- [ ] Source: `/backend`
- [ ] Port: `8000`
- [ ] Route: `/api`
- [ ] Add all environment variables from `backend/.env.template`
- [ ] Note the backend URL after deployment

### 3. Frontend Service
- [ ] Source: `/`
- [ ] Port: `3000`
- [ ] Route: `/`
- [ ] Add all environment variables from `.env.local.template`
- [ ] Note the frontend URL after deployment

### 4. Update Environment Variables
- [ ] Update backend `ALLOWED_ORIGINS` with actual frontend URL
- [ ] Update frontend `NEXT_PUBLIC_BACKEND_URL` with actual backend URL
- [ ] Redeploy both services

## Google OAuth Update

- [ ] Go to Google Cloud Console
- [ ] Add production URLs to Authorized JavaScript origins
- [ ] Add production URLs to Authorized redirect URIs
- [ ] Save changes

## Test Production

- [ ] Visit frontend URL
- [ ] Test signup with email
- [ ] Test Google OAuth login
- [ ] Upload a test dataset
- [ ] Check dashboard loads
- [ ] Test chat functionality
- [ ] Test model training

## Files Created for Deployment

✅ `backend/Dockerfile` - Backend container config
✅ `backend/.dockerignore` - Backend build exclusions
✅ `backend/.env.template` - Backend env vars template
✅ `Dockerfile` - Frontend container config
✅ `.dockerignore` - Frontend build exclusions
✅ `.env.local.template` - Frontend env vars template
✅ `docker-compose.yml` - Local testing
✅ `DIGITALOCEAN_DEPLOYMENT.md` - Full deployment guide
✅ `.gitignore` - Updated with backend exclusions
✅ `next.config.ts` - Updated with standalone output

## Estimated Cost

- Backend: $5-12/month
- Frontend: $5-12/month
- Total: ~$10-24/month

## Support

- Full guide: `DIGITALOCEAN_DEPLOYMENT.md`
- DigitalOcean Docs: https://docs.digitalocean.com/products/app-platform/
