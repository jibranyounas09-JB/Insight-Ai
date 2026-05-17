# DigitalOcean Deployment Guide

## Prerequisites
- DigitalOcean account
- GitHub account with your code pushed
- All API keys ready (Fireworks AI, Google OAuth, Gmail, Neon DB)

---

## Step 1: Push Code to GitHub

```bash
# Initialize git (if not already done)
git init

# Add all files
git add .

# Commit
git commit -m "Ready for DigitalOcean deployment"

# Add remote (replace with your repo URL)
git remote add origin https://github.com/YOUR_USERNAME/fypinsightai.git

# Push
git branch -M main
git push -u origin main
```

---

## Step 2: Create App on DigitalOcean

1. Go to [DigitalOcean App Platform](https://cloud.digitalocean.com/apps)
2. Click **Create App**
3. Select **GitHub** as source
4. Authorize DigitalOcean to access your GitHub
5. Select your repository: `fypinsightai`
6. Select branch: `main`

---

## Step 3: Configure Backend Service

### Detection
- DigitalOcean should auto-detect the `backend/Dockerfile`
- If not, manually set:
  - **Type**: Web Service
  - **Source Directory**: `/backend`
  - **Dockerfile Path**: `/backend/Dockerfile`

### Settings
- **Name**: `backend`
- **HTTP Port**: `8000`
- **HTTP Request Routes**: `/api`
- **Instance Size**: Basic ($5/month) or Professional ($12/month)
- **Instance Count**: 1

### Environment Variables
Click **Edit** → Add all variables from `backend/.env.template`:

```
GEMINI_API_KEY=<your_key>
OPENROUTER_API_KEY=<your_key>
GMAIL_USER=<your_email>
GMAIL_APP_PASSWORD=<your_password>
GOOGLE_CLIENT_ID=<your_id>
GOOGLE_CLIENT_SECRET=<your_secret>
DATABASE_URL=<your_neon_db_url>
ALLOWED_ORIGINS=https://your-frontend-name.ondigitalocean.app
```

**Important**: Set `ALLOWED_ORIGINS` after you know your frontend URL (Step 4)

---

## Step 4: Configure Frontend Service

### Detection
- DigitalOcean should auto-detect the root `Dockerfile`
- If not, manually set:
  - **Type**: Web Service
  - **Source Directory**: `/`
  - **Dockerfile Path**: `/Dockerfile`

### Settings
- **Name**: `frontend`
- **HTTP Port**: `3000`
- **HTTP Request Routes**: `/`
- **Instance Size**: Basic ($5/month) or Professional ($12/month)
- **Instance Count**: 1

### Environment Variables
Click **Edit** → Add all variables from `.env.local.template`:

```
NEXT_PUBLIC_GOOGLE_CLIENT_ID=<your_google_client_id>
NEXT_PUBLIC_GOOGLE_REDIRECT_URI=/dashboard
NEXT_PUBLIC_BACKEND_URL=https://your-backend-name.ondigitalocean.app
NEXT_PUBLIC_PROCESSING_API_URL=https://your-backend-name.ondigitalocean.app
```

**Important**: Update backend URLs after backend is deployed

---

## Step 5: Deploy

1. Review your configuration
2. Click **Create Resources**
3. Wait 5-10 minutes for build and deployment
4. Note your app URLs:
   - Frontend: `https://your-frontend-name.ondigitalocean.app`
   - Backend: `https://your-backend-name.ondigitalocean.app`

---

## Step 6: Update Environment Variables

### Update Backend CORS
1. Go to backend service → **Settings** → **Environment Variables**
2. Update `ALLOWED_ORIGINS` with your actual frontend URL:
   ```
   ALLOWED_ORIGINS=https://your-actual-frontend.ondigitalocean.app
   ```
3. Save and redeploy

### Update Frontend API URLs
1. Go to frontend service → **Settings** → **Environment Variables**
2. Update backend URLs:
   ```
   NEXT_PUBLIC_BACKEND_URL=https://your-actual-backend.ondigitalocean.app
   NEXT_PUBLIC_PROCESSING_API_URL=https://your-actual-backend.ondigitalocean.app
   ```
3. Save and redeploy

---

## Step 7: Update Google OAuth

1. Go to [Google Cloud Console](https://console.cloud.google.com)
2. Navigate to **APIs & Services** → **Credentials**
3. Click your OAuth 2.0 Client ID
4. Add to **Authorized JavaScript origins**:
   ```
   https://your-actual-frontend.ondigitalocean.app
   ```
5. Add to **Authorized redirect URIs**:
   ```
   https://your-actual-frontend.ondigitalocean.app/auth/callback
   https://your-actual-frontend.ondigitalocean.app/dashboard
   https://your-actual-frontend.ondigitalocean.app/login
   ```
6. Save

---

## Step 8: Test Your Deployment

1. Visit your frontend URL
2. Test signup/login
3. Test Google OAuth login
4. Upload a dataset
5. Check dashboard functionality

---

## Troubleshooting

### Build Fails
- Check build logs in DigitalOcean dashboard
- Verify Dockerfile paths are correct
- Ensure all dependencies are in package.json/requirements.txt

### CORS Errors
- Verify `ALLOWED_ORIGINS` in backend matches frontend URL exactly
- Check browser console for specific CORS error messages

### OAuth Errors
- Verify redirect URIs in Google Cloud Console match exactly
- Check `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` are correct

### Database Connection Errors
- Verify `DATABASE_URL` is correct
- Check Neon DB is accessible from DigitalOcean IPs
- Ensure `?sslmode=require` is in connection string

---

## Cost Estimate

- **Backend**: $5-12/month (Basic to Professional)
- **Frontend**: $5-12/month (Basic to Professional)
- **Total**: ~$10-24/month

Plus:
- Neon DB: Free tier or $19/month
- Bandwidth: Included up to 1TB/month

---

## Custom Domain (Optional)

1. Go to **Settings** → **Domains**
2. Add your custom domain
3. Update DNS records as instructed
4. Update all environment variables and Google OAuth with new domain

---

## Auto-Deploy on Git Push

DigitalOcean automatically redeploys when you push to your main branch:

```bash
git add .
git commit -m "Update feature"
git push
```

Wait 5-10 minutes for automatic redeployment.

---

## Monitoring

- **Logs**: App Platform → Your App → Runtime Logs
- **Metrics**: App Platform → Your App → Insights
- **Alerts**: Settings → Alerts

---

## Need Help?

- DigitalOcean Docs: https://docs.digitalocean.com/products/app-platform/
- Community: https://www.digitalocean.com/community/
