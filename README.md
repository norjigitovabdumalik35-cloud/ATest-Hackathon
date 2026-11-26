# ATest — Online Testing & Quiz Platform

**A modern platform for creating, managing, and participating in individual and multiplayer online quizzes.**

<p align="center">
  <a href="https://atestuz.netlify.app/">
    <strong>🚀 LIVE DEMO — TRY ATEST</strong>
  </a>
</p>

<p align="center">
  <a href="https://github.com/norjigitovabdumalik35-cloud/ATest-Hackathon">GitHub Repository</a> •
  <a href="https://atestuz.netlify.app/">Live Application</a>
</p>

---

## 📌 About the Project

**ATest** is an online testing platform designed to make knowledge assessment more interactive, accessible, and engaging.

The platform allows users to create their own tests, participate in individual assessments, organize multiplayer quiz sessions, and monitor results in real time.

ATest combines a flexible test constructor, real-time communication, user profiles, and performance statistics in one platform.

## ✨ Key Features

### 1. Test Creation
- Create custom quizzes and questions.
- Add 2–10 answer options per question.
- Select correct answers.
- Automatically save unfinished tests.
- Import questions from DOCX, PDF, and TXT files.

### 2. Individual Testing (Solo Mode)
- Take tests independently.
- Configure question timers.
- Randomize questions and answer options.
- Review results and answer analysis.
- Track personal testing history.

### 3. Multiplayer Online Testing
- Create online test rooms.
- Join using a 6-digit PIN.
- Join instantly through QR codes.
- Invite friends directly.
- Synchronize questions and test sessions in real time.
- Support up to 35 participants per room.

### 4. Real-Time Ranking
- Live participant monitoring.
- Automatic answer evaluation.
- Real-time leaderboard.
- Performance statistics.
- Winner ranking and results analysis.

### 5. User Profiles & Social Features
- User profiles and nicknames.
- Friend requests and invitations.
- Notifications.
- Personal statistics and test history.

### 6. Administration
- User management and moderation.
- Announcement management.
- Platform diagnostics.
- Online room monitoring.

## 🛠 Technology Stack

| Technology | Purpose |
|---|---|
| HTML5 | Application structure |
| CSS3 | Responsive user interface |
| JavaScript | Application logic |
| Supabase | Backend and database |
| PostgreSQL | Data storage |
| Supabase Realtime | Live multiplayer synchronization |
| Netlify | Application hosting |

## 📂 Project Structure

```text
ATest/
│
├── index.html
├── css/
│   ├── style.css
│   └── .gitignore
│
├── js/
│   ├── app.js
│   ├── config.js
│   ├── importer.js
│   ├── sound.js
│   ├── state.js
│   └── storage.js
│
├── supabase/
│   └── migrations/
│
├── CHANGELOG.md
├── PROJECT_STATE.md
├── QOLLANMA.md
├── TECHNICAL_NOTES.md
├── TECHNICAL_NOTES_v9.3.md
├── UPGRADE_CHECKLIST.md
├── atest_complete_update.sql
├── netlify.toml
├── sw.js
└── _redirects
```

## 🚀 Live Demo

**Try the platform:**

https://atestuz.netlify.app/

You can explore the interface, create tests, and try the available testing features.

## 💻 Running Locally

1. Clone the repository:

```bash
git clone https://github.com/norjigitovabdumalik35-cloud/ATest-Hackathon.git
```

2. Open the project folder:

```bash
cd ATest-Hackathon
```

3. Configure the Supabase connection in `js/config.js` using your own project credentials.

4. Run the project using VS Code Live Server or another local web server.

## 🔐 Security

- Supabase credentials are configured separately from public documentation.
- Database access is managed through Supabase security policies.
- Sensitive server-side credentials must never be exposed in frontend code.

## 📚 Documentation

Additional technical documentation is available in the repository:

- `QOLLANMA.md` — User guide.
- `CHANGELOG.md` — Project updates.
- `PROJECT_STATE.md` — Project status.
- `TECHNICAL_NOTES.md` — Technical documentation.
- `UPGRADE_CHECKLIST.md` — Upgrade checklist.

## 👨‍💻 Project

**Project Name:** ATest  
**Category:** EdTech / Online Education  
**Type:** Web Application  
**Deployment:** Netlify  
**Backend:** Supabase

## 🎯 Vision

Our goal is to make knowledge assessment more accessible, interactive, and collaborative through technology.

**ATest — Learn, Test, Compete, Improve.**
