# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Web-based SSH client with SFTP support. Real-time terminal access via WebSocket, session management, and file operations through a React frontend and Node.js backend.

## Development Commands

**Backend (Express + WebSocket server):**
```bash
cd backend
npm install
npm run dev    # Start with file watching (node --watch)
npm start      # Start production server
```

**Frontend (React + Vite):**
```bash
cd frontend
npm install
npm run dev    # Start Vite dev server
npm run build  # Build for production
npm run lint   # Run ESLint
npm run preview  # Preview production build
```

The backend runs on port 3001, frontend uses Vite's default port (5173).

## Architecture

**Monorepo structure** with separate backend and frontend:

- `backend/server.js` - Single Express server handling:
  - REST API for session CRUD (`/api/sessions`)
  - SFTP operations (`/api/sftp/*`)
  - WebSocket server for SSH terminal streams
  - Session persistence via `sessions.json`

- `frontend/src/App.jsx` - Single React component managing:
  - Terminal UI (xterm.js)
  - Session management forms
  - SFTP file browser
  - WebSocket connection lifecycle

**WebSocket Protocol (server.js:129-232):**
- `connect` - Initiate SSH connection with credentials
- `data` - Bidirectional terminal I/O
- `resize` - Terminal window resize (rows/cols)
- `disconnect` - Close SSH session

**Key integration points:**
- Frontend dynamically constructs backend URLs based on `window.location.hostname` (App.jsx:8-19)
- Terminal uses xterm-256color for proper rendering
- Sessions stored as JSON object keyed by session ID
