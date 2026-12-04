# Daily Track: Expense Tracker

A simple, responsive web application to record daily expenses, search and filter them, and see where the money goes. Built for a technical assessment with Flask, SQLite and vanilla JavaScript.

- **Live demo:** `https://daily-track-e81i.onrender.com/`
  Free hosting sleeps after 15 minutes of inactivity, so the first load can take about a minute. Demo data resets whenever the server restarts.
- **Demo video:** `<VIDEO_URL>`

![Dashboard](docs/dashboard.png)

## Features

- Add, view, edit and delete expenses (title, amount, category, date and time)
- Fixed categories: Food, Travel, Bills, Shopping, Other
- Filter by category and date range, and search by title
- Dashboard with total spent, current-month total and per-category cards
- Spending chart with a Bars (stacked by category) / Lines toggle and ranges of 30 days, 3 months, 6 months and 1 year
- Monthly budget with a progress bar, a warning at 80% and an alert when exceeded
- Export all expenses to CSV
- Pop-up confirmations and messages for add, edit, delete and export
- Responsive layout for laptop and mobile

## Tech stack

| Layer | Technology |
|---|---|
| Backend | Python, Flask, Flask-SQLAlchemy |
| Database | SQLite (any SQLAlchemy database via `DATABASE_URL`) |
| Frontend | HTML, CSS, vanilla JavaScript |
| Charts | Chart.js |
| Hosting | Render (Gunicorn) |

## Getting started

```bash
git clone https://github.com/AmanMusthafa/daily-track-expense-tracker.git
cd daily-track-expense-tracker
python -m venv venv
venv\Scripts\activate        # macOS/Linux: source venv/bin/activate
pip install -r requirements.txt
python app.py
```

Open http://127.0.0.1:5000. The SQLite database is created automatically in the `instance/` folder.

To load demo data, set `SEED_DEMO=1` before starting (PowerShell: `$env:SEED_DEMO="1"; python app.py`). Demo data is only added when the database is empty.

## Project structure

```
daily-track/
├── app.py               # Flask app: model, validation, REST API
├── requirements.txt
├── templates/
│   └── index.html       # Page structure
└── static/
    ├── css/style.css    # Styling and responsive layout
    ├── js/app.js        # Dashboard, charts, forms, pop-ups
    └── img/logo and category icons
```

## API reference

Base path: `/api`. All request and response bodies are JSON, except the CSV export.

| Method | Endpoint | Description | Success | Errors |
|---|---|---|---|---|
| GET | `/api/expenses` | List expenses. Optional query: `category`, `start`, `end` (YYYY-MM-DD, end is inclusive), `search` | 200 | 400 |
| POST | `/api/expenses` | Create an expense | 201 | 400 |
| GET | `/api/expenses/<id>` | Get one expense | 200 | 404 |
| PUT | `/api/expenses/<id>` | Update an expense | 200 | 400, 404 |
| DELETE | `/api/expenses/<id>` | Delete an expense | 204 | 404 |
| GET | `/api/summary?range=1m` | All-time total, current-month total, budget, per-category totals and chart data. `range` is `1m`, `3m`, `6m` or `1y` | 200 | 400 |
| GET | `/api/categories` | The fixed category list | 200 | |
| GET | `/api/budget` | Get the monthly budget | 200 | |
| PUT | `/api/budget` | Set the monthly budget | 200 | 400 |
| GET | `/api/expenses/export` | Download all expenses as CSV | 200 | |

**Create / update body**

```json
{
  "title": "Lunch at office",
  "amount": 120.50,
  "category": "Food",
  "spent_at": "2026-12-04T13:30"
}
```

**Validation rules**

- `title`: required, up to 100 characters
- `amount`: a number greater than 0
- `category`: one of Food, Travel, Bills, Shopping, Other
- `spent_at`: a valid date and time (`YYYY-MM-DDTHH:MM`)

**Error format** (status 400)

```json
{ "errors": { "amount": "Amount must be a positive number" } }
```

Unknown ids and routes return 404 with a JSON error body.

## Deployment (Render)

1. Push the repository to GitHub.
2. In Render, create a new **Web Service** from the repository.
3. Build command: `pip install -r requirements.txt`
4. Start command: `gunicorn app:app`
5. Add the environment variable `SEED_DEMO=1` so the demo always starts with sample data.

Render's free filesystem is temporary, so the SQLite file is recreated (and re-seeded) after every restart or redeploy.

## Technical decisions

- **Stacked bars by default.** Overlapping category lines can hide each other when two values are equal, so the default chart shows each category as its own segment.
- **Server-side validation.** The API validates every request, so bad data is rejected even if the form is bypassed.
- **Portable queries.** Chart data is grouped in Python rather than with database-specific date functions, so the app works on SQLite and Postgres.
- **Budget alerts only when a limit is crossed.** The page remembers the previous percentage and alerts once, instead of on every reload.

## Future improvements

- User accounts (login and logout) with per-user data
- Pagination for long expense lists
- Recurring expenses and custom categories
- Persistent hosted database (Postgres)
- Automated tests and a Docker setup

## Author

Built by Aman.
