# Quick Start Guide - Using the AI Chat Feature

## \ud83d\ude80 Getting Started

### Step 1: Upload Your Dataset
1. Open your browser and go to: `http://localhost:3000/dashboard`
2. Click the "Upload Dataset" button
3. Select your CSV or Excel file
4. Wait for the upload and processing to complete

### Step 2: Generate Dashboard
1. Once processing is complete, you'll see your dataset listed
2. Click "Generate Dashboard" or "View Analysis"
3. You'll be redirected to: `http://localhost:3000/analysis?job_id=YOUR_JOB_ID`

### Step 3: Use the Chat
1. Look for the chat panel on the left side of the screen
2. Type your question about the data
3. Press Enter or click Send
4. The AI will analyze your data and respond!

## \u26a0\ufe0f Common Issues

### "No dataset is currently loaded" Error
**Problem**: You're trying to use chat without uploading a dataset first.

**Solution**: Follow Steps 1-2 above to upload and process your dataset.

### "Unable to connect to the backend server" Error
**Problem**: The backend API is not running.

**Solution**: 
1. Open a terminal
2. Navigate to your backend directory
3. Run: `python main.py` or `uvicorn main:app --reload`
4. Ensure it's running on `http://localhost:8000`

### Chat Shows Welcome Message
**Problem**: The URL doesn't have a `job_id` parameter.

**Solution**: Don't access `/analysis` directly. Always go through the dashboard workflow.

## \ud83d\udca1 Tips

- **Bookmark Your Dashboard**: After generating a dashboard, bookmark the URL with the job_id to return to it later
- **Ask Specific Questions**: The AI works best with specific questions like "What's the average revenue?" or "Show me sales by region"
- **Check Your Data**: Make sure your CSV/Excel file is properly formatted before uploading

## \ud83d\udd27 For Developers

### Backend Requirements
- Backend must be running on `http://localhost:8000`
- Endpoint: `POST /dashboard_chat`
- Required: `job_id` parameter

### Frontend URL Structure
```
http://localhost:3000/analysis?job_id=<YOUR_JOB_ID>&model=<MODEL_TYPE>
```

### Environment Variables
```env
NEXT_PUBLIC_PROCESSING_API_URL=http://localhost:8000
```

## \ud83d\udc1b Troubleshooting

### Check if Backend is Running
```bash
curl http://localhost:8000/health
```

### Check if Dataset Exists
```bash
curl http://localhost:8000/jobs/<YOUR_JOB_ID>/preview
```

### View Browser Console
1. Press F12 in your browser
2. Go to Console tab
3. Look for any error messages
4. Check Network tab for failed API calls

## \ud83d\udcde Need Help?

If you're still experiencing issues:
1. Check the backend logs for errors
2. Verify your dataset was processed successfully
3. Ensure the job_id in the URL is valid
4. Try uploading a new dataset

---

**Last Updated**: 2025
**Version**: 1.0
