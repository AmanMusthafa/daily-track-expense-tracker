import csv, io, os
from datetime import datetime, timedelta
from flask import Flask, Response, jsonify, render_template, request
from flask_sqlalchemy import SQLAlchemy

CATEGORIES = ["Food", "Travel", "Bills", "Shopping", "Other"]

app = Flask(__name__)
db_url = os.environ.get("DATABASE_URL", "sqlite:///expenses.db")
app.config["SQLALCHEMY_DATABASE_URI"] = db_url.replace("postgres://", "postgresql://", 1)
db = SQLAlchemy(app)


class Expense(db.Model):
    id = db.Column(db.Integer, primary_key=True)
    title = db.Column(db.String(100), nullable=False)
    amount = db.Column(db.Float, nullable=False)
    category = db.Column(db.String(20), nullable=False)
    spent_at = db.Column(db.DateTime, nullable=False, default=datetime.now)

    def to_dict(self):
        return {"id": self.id, "title": self.title, "amount": self.amount,
                "category": self.category,
                "spent_at": self.spent_at.strftime("%Y-%m-%dT%H:%M")}


class Setting(db.Model):
    key = db.Column(db.String(30), primary_key=True)
    value = db.Column(db.String(50))


def seed_demo_data():
    """Insert 24 demo expenses and a ₹10,000 budget if the expense table is empty."""
    if db.session.query(Expense.id).first() is not None:
        return
    now = datetime.now()
    # (title, amount, category, days_ago, hour, minute, this_month)
    demo = [
        # Current calendar month (total ₹6,750 -> ~68% of ₹10,000 budget)
        ("Lunch at office", 240, "Food", 0, 9, 15, True),
        ("Metro card top-up", 500, "Travel", 1, 10, 30, True),
        ("Groceries", 1350, "Food", 2, 18, 20, True),
        ("Electricity bill", 1850, "Bills", 3, 11, 10, True),
        ("Running shoes", 1450, "Shopping", 8, 16, 40, True),
        ("Movie tickets", 620, "Other", 11, 20, 15, True),
        ("Coffee & snacks", 190, "Food", 14, 17, 5, True),
        ("Mobile recharge", 550, "Bills", 18, 12, 45, True),
        # Prior months spread across the last 170 days
        ("Bus pass", 800, "Travel", 32, 9, 0, False),
        ("Dinner with friends", 1120, "Food", 39, 20, 30, False),
        ("Broadband bill", 999, "Bills", 47, 11, 20, False),
        ("Cotton shirts", 1650, "Shopping", 56, 15, 45, False),
        ("Pharmacy medicines", 430, "Other", 65, 18, 10, False),
        ("Train ticket", 760, "Travel", 74, 8, 50, False),
        ("Weekly vegetables", 540, "Food", 83, 10, 15, False),
        ("Water bill", 380, "Bills", 92, 13, 25, False),
        ("Backpack", 1890, "Shopping", 101, 17, 0, False),
        ("Haircut", 250, "Other", 110, 19, 15, False),
        ("Cab to airport", 920, "Travel", 120, 8, 20, False),
        ("South Indian breakfast", 180, "Food", 130, 9, 40, False),
        ("Gas cylinder", 950, "Bills", 141, 14, 5, False),
        ("Headphones", 2200, "Shopping", 151, 16, 30, False),
        ("Birthday gift", 850, "Other", 160, 19, 45, False),
        ("Auto rickshaw fare", 95, "Travel", 168, 11, 55, False),
    ]
    for title, amount, category, days_ago, hour, minute, this_month in demo:
        offset = min(days_ago, now.day - 1) if this_month else days_ago
        dt = (now - timedelta(days=offset)).replace(hour=hour, minute=minute, second=0, microsecond=0)
        if dt > now:
            dt = (now - timedelta(days=1)).replace(hour=hour, minute=minute, second=0, microsecond=0) if now.day > 1 else now - timedelta(minutes=15)
        db.session.add(Expense(title=title, amount=amount, category=category, spent_at=dt))
    if not db.session.get(Setting, "budget"):
        db.session.add(Setting(key="budget", value="10000"))
    db.session.commit()


with app.app_context():
    db.create_all()
    if os.environ.get("SEED_DEMO") == "1":
        seed_demo_data()


def positive(value, name="Amount"):
    """Return value as a float if it is a positive number, else raise ValueError."""
    number = float(value)
    if not 0 < number < 1e9:  # also rejects NaN
        raise ValueError(f"{name} must be a positive number")
    return round(number, 2)


def validate(data):
    clean, errors = {}, {}
    title = str(data.get("title") or "").strip()
    if not title or len(title) > 100:
        errors["title"] = "Title is required (max 100 characters)"
    clean["title"] = title
    try:
        clean["amount"] = positive(data.get("amount"))
    except (TypeError, ValueError):
        errors["amount"] = "Amount must be a positive number"
    if data.get("category") not in CATEGORIES:
        errors["category"] = "Category must be one of: " + ", ".join(CATEGORIES)
    clean["category"] = data.get("category")
    try:
        spent_at = datetime.fromisoformat(data.get("spent_at"))
        if spent_at.tzinfo is not None:
            spent_at = spent_at.astimezone().replace(tzinfo=None)
        if spent_at > datetime.now() + timedelta(minutes=5):
            errors["spent_at"] = "Date can't be in the future"
        clean["spent_at"] = spent_at
    except (TypeError, ValueError):
        errors["spent_at"] = "Date must be valid (YYYY-MM-DD)"
    return clean, errors


@app.errorhandler(404)
def not_found(_):
    return jsonify(errors={"request": "Not found"}), 404


@app.errorhandler(405)
def method_not_allowed(_):
    return jsonify(errors={"request": "Method not allowed"}), 405


@app.get("/")
def index():
    return render_template("index.html")


@app.get("/api/categories")
def categories():
    return jsonify(CATEGORIES)


@app.get("/api/expenses")
def list_expenses():
    q = Expense.query
    if request.args.get("category"):
        q = q.filter_by(category=request.args["category"])
    try:
        if request.args.get("start"):
            q = q.filter(Expense.spent_at >= datetime.fromisoformat(request.args["start"]))
        if request.args.get("end"):  # end date is inclusive
            q = q.filter(Expense.spent_at < datetime.fromisoformat(request.args["end"]) + timedelta(days=1))
    except ValueError:
        return jsonify(errors={"date": "Use YYYY-MM-DD"}), 400
    search = request.args.get("search", "").strip()
    if search:
        q = q.filter(Expense.title.ilike(f"%{search}%"))
    return jsonify([e.to_dict() for e in q.order_by(Expense.spent_at.desc())])


@app.post("/api/expenses")
def create_expense():
    clean, errors = validate(request.get_json(silent=True) or {})
    if errors:
        return jsonify(errors=errors), 400
    expense = Expense(**clean)
    db.session.add(expense)
    db.session.commit()
    return jsonify(expense.to_dict()), 201


@app.get("/api/expenses/<int:id>")
def get_expense(id):
    return jsonify(db.get_or_404(Expense, id).to_dict())


@app.put("/api/expenses/<int:id>")
def update_expense(id):
    expense = db.get_or_404(Expense, id)
    clean, errors = validate(request.get_json(silent=True) or {})
    if errors:
        return jsonify(errors=errors), 400
    for key, value in clean.items():
        setattr(expense, key, value)
    db.session.commit()
    return jsonify(expense.to_dict())


@app.delete("/api/expenses/<int:id>")
def delete_expense(id):
    db.session.delete(db.get_or_404(Expense, id))
    db.session.commit()
    return "", 204


def get_budget():
    row = db.session.get(Setting, "budget")
    return float(row.value) if row else None


@app.route("/api/budget", methods=["GET", "PUT"])
def budget():
    if request.method == "PUT":
        try:
            value = positive((request.get_json(silent=True) or {}).get("budget"), "Budget")
        except (TypeError, ValueError):
            return jsonify(errors={"budget": "Budget must be a positive number"}), 400
        row = db.session.get(Setting, "budget") or Setting(key="budget")
        row.value = str(value)
        db.session.add(row)
        db.session.commit()
    return jsonify(budget=get_budget())


def build_buckets(rng, now):
    """Return (range_start_dt, keys, labels, tooltip_labels, key_fn) for the selected chart range."""
    today = now.date()
    if rng == "1m":
        start = today - timedelta(days=29)
        dates = [start + timedelta(days=i) for i in range(30)]
        return (datetime.combine(start, datetime.min.time()),
                dates,
                [f"{d.day} {d.strftime('%b')}" for d in dates],
                [f"{d.day} {d.strftime('%b %Y')}" for d in dates],
                lambda dt: dt.date())
    if rng == "3m":
        this_monday = today - timedelta(days=today.weekday())
        start = this_monday - timedelta(weeks=12)
        weeks = [start + timedelta(weeks=i) for i in range(13)]
        tip_labels = [
            f"{w.day} {w.strftime('%b')} – {(w + timedelta(days=6)).day} {(w + timedelta(days=6)).strftime('%b %Y')}"
            for w in weeks
        ]
        return (datetime.combine(start, datetime.min.time()),
                weeks,
                [f"{w.day} {w.strftime('%b')}" for w in weeks],
                tip_labels,
                lambda dt: dt.date() - timedelta(days=dt.weekday()))
    months_count = 6 if rng == "6m" else 12
    ym = now.year * 12 + (now.month - 1)
    keys = []
    for i in range(months_count - 1, -1, -1):
        y, m0 = divmod(ym - i, 12)
        keys.append((y, m0 + 1))
    labels = [datetime(y, m, 1).strftime("%b %Y") for y, m in keys]
    tip_labels = [datetime(y, m, 1).strftime("%B %Y") for y, m in keys]
    return datetime(keys[0][0], keys[0][1], 1), keys, labels, tip_labels, lambda dt: (dt.year, dt.month)


@app.get("/api/summary")
def summary():
    rng = request.args.get("range", "1m")
    if rng not in ("1m", "3m", "6m", "1y"):
        return jsonify(errors={"range": "Use 1m, 3m, 6m or 1y"}), 400

    now = datetime.now()
    month_start = now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    total = db.session.query(db.func.coalesce(db.func.sum(Expense.amount), 0)).scalar()
    month_total = db.session.query(db.func.coalesce(db.func.sum(Expense.amount), 0)).filter(
        Expense.spent_at >= month_start
    ).scalar()

    range_start, keys, labels, tip_labels, key_fn = build_buckets(rng, now)
    idx = {k: i for i, k in enumerate(keys)}
    series = {c: [0.0] * len(keys) for c in CATEGORIES}
    bucket_totals = [0.0] * len(keys)
    cat_totals = {c: 0.0 for c in CATEGORIES}
    cat_counts = {c: 0 for c in CATEGORIES}

    # Group expenses in plain Python so the same logic works across SQLite and Postgres.
    for e in Expense.query.filter(Expense.spent_at >= range_start).all():
        i = idx.get(key_fn(e.spent_at))
        if i is None or e.category not in series:
            continue
        series[e.category][i] += e.amount
        bucket_totals[i] += e.amount
        cat_totals[e.category] += e.amount
        cat_counts[e.category] += 1

    range_total = sum(cat_totals.values())
    by_category = [
        {
            "category": c,
            "total": round(cat_totals[c], 2),
            "count": cat_counts[c],
            "percent": round(cat_totals[c] / range_total * 100) if range_total else 0,
        }
        for c in CATEGORIES
    ]
    chart = {
        "labels": labels,
        "tooltip_labels": tip_labels,
        "series": {c: [round(v, 2) for v in series[c]] for c in CATEGORIES},
        "total": [round(v, 2) for v in bucket_totals],
    }
    return jsonify(total=round(total, 2), month_total=round(month_total, 2),
                   budget=get_budget(), by_category=by_category, chart=chart,
                   period_start=range_start.date().isoformat(),
                   period_end=now.date().isoformat())


@app.get("/api/expenses/export")
def export_csv():
    out = io.StringIO()
    writer = csv.writer(out)
    writer.writerow(["Title", "Amount", "Category", "Date"])
    for e in Expense.query.order_by(Expense.spent_at.desc()):
        writer.writerow([e.title, e.amount, e.category, e.spent_at.strftime("%Y-%m-%d")])
    return Response(out.getvalue(), mimetype="text/csv",
                    headers={"Content-Disposition": "attachment; filename=expenses.csv"})


if __name__ == "__main__":
    app.run(debug=True)
