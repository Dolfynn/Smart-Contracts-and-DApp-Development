"""
Web2 Event Ticket Booking & Resale — Flask REST API + SQLite

Trust model: a centralized server owns the database and enforces all rules.
Users trust that the server will not tamper with ownership records.

This API serves the shared frontend (../index.html) and exposes JSON endpoints
so the same UI can work in both web2 and web3 mode.
"""

import sqlite3
import os
from flask import Flask, jsonify, request, send_file
from flask_cors import CORS

app = Flask(__name__)
CORS(app)

DB_PATH = os.path.join(os.path.dirname(__file__), "tickets.db")


# ---------------------------------------------------------------------------
# Database setup
# ---------------------------------------------------------------------------

def get_db():
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA foreign_keys = ON")
    return conn


def init_db():
    db = get_db()
    db.executescript("""
        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            username TEXT UNIQUE NOT NULL,
            is_admin INTEGER DEFAULT 0
        );

        CREATE TABLE IF NOT EXISTS events (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            price REAL NOT NULL,
            max_tickets INTEGER NOT NULL,
            tickets_sold INTEGER DEFAULT 0,
            active INTEGER DEFAULT 1
        );

        CREATE TABLE IF NOT EXISTS tickets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            event_id INTEGER NOT NULL,
            owner_id INTEGER NOT NULL,
            for_sale INTEGER DEFAULT 0,
            resale_price REAL DEFAULT 0,
            FOREIGN KEY (event_id) REFERENCES events(id),
            FOREIGN KEY (owner_id) REFERENCES users(id)
        );
    """)

    # Seed data if empty
    if db.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0:
        db.execute("INSERT INTO users (username, is_admin) VALUES ('admin', 1)")
        db.execute("INSERT INTO users (username, is_admin) VALUES ('alice', 0)")
        db.execute("INSERT INTO users (username, is_admin) VALUES ('bob', 0)")
        db.execute(
            "INSERT INTO events (name, price, max_tickets) VALUES ('Blockchain Conference 2025', 50.0, 100)"
        )
        db.execute(
            "INSERT INTO events (name, price, max_tickets) VALUES ('Web3 Hackathon', 25.0, 50)"
        )
        db.commit()
    db.close()


init_db()


# ---------------------------------------------------------------------------
# Serve the shared frontend
# ---------------------------------------------------------------------------

@app.route("/")
def index():
    return send_file(os.path.join(os.path.dirname(__file__), "..", "index.html"))


# ---------------------------------------------------------------------------
# REST API endpoints
# ---------------------------------------------------------------------------

@app.route("/api/users", methods=["GET"])
def get_users():
    db = get_db()
    users = [dict(row) for row in db.execute("SELECT * FROM users").fetchall()]
    db.close()
    return jsonify(users)


@app.route("/api/users/<int:user_id>", methods=["GET"])
def get_user(user_id):
    db = get_db()
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    db.close()
    if not user:
        return jsonify({"error": "User not found"}), 404
    return jsonify(dict(user))


@app.route("/api/events", methods=["GET"])
def get_events():
    db = get_db()
    events = [dict(row) for row in db.execute("SELECT * FROM events").fetchall()]
    db.close()
    return jsonify(events)


@app.route("/api/events", methods=["POST"])
def create_event():
    data = request.json
    user_id = data.get("user_id")

    db = get_db()
    user = db.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
    if not user or not user["is_admin"]:
        db.close()
        return jsonify({"error": "Only admins can create events"}), 403

    name = data.get("name")
    price = float(data.get("price", 0))
    max_tickets = int(data.get("max_tickets", 0))

    if not name or price <= 0 or max_tickets <= 0:
        db.close()
        return jsonify({"error": "Invalid event data"}), 400

    db.execute(
        "INSERT INTO events (name, price, max_tickets) VALUES (?, ?, ?)",
        (name, price, max_tickets),
    )
    db.commit()
    event_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
    db.close()
    return jsonify({"message": f"Event '{name}' created", "event_id": event_id}), 201


@app.route("/api/tickets/buy", methods=["POST"])
def buy_ticket():
    data = request.json
    user_id = data.get("user_id")
    event_id = data.get("event_id")

    db = get_db()
    event = db.execute("SELECT * FROM events WHERE id = ?", (event_id,)).fetchone()
    if not event:
        db.close()
        return jsonify({"error": "Event not found"}), 404
    if not event["active"]:
        db.close()
        return jsonify({"error": "Event is not active"}), 400
    if event["tickets_sold"] >= event["max_tickets"]:
        db.close()
        return jsonify({"error": "Event is sold out"}), 400

    db.execute("UPDATE events SET tickets_sold = tickets_sold + 1 WHERE id = ?", (event_id,))
    db.execute(
        "INSERT INTO tickets (event_id, owner_id) VALUES (?, ?)",
        (event_id, user_id),
    )
    db.commit()
    ticket_id = db.execute("SELECT last_insert_rowid()").fetchone()[0]
    db.close()
    return jsonify({"message": "Ticket purchased", "ticket_id": ticket_id}), 201


@app.route("/api/tickets/by-owner/<int:user_id>", methods=["GET"])
def get_tickets_by_owner(user_id):
    db = get_db()
    tickets = [dict(row) for row in db.execute("""
        SELECT t.id, t.event_id, e.name as event_name, t.for_sale, t.resale_price
        FROM tickets t JOIN events e ON t.event_id = e.id
        WHERE t.owner_id = ?
    """, (user_id,)).fetchall()]
    db.close()
    return jsonify(tickets)


@app.route("/api/tickets/<int:ticket_id>/transfer", methods=["POST"])
def transfer_ticket(ticket_id):
    data = request.json
    user_id = data.get("user_id")
    to_user_id = data.get("to_user_id")

    db = get_db()
    ticket = db.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not ticket:
        db.close()
        return jsonify({"error": "Ticket not found"}), 404
    if ticket["owner_id"] != user_id:
        db.close()
        return jsonify({"error": "You do not own this ticket"}), 403
    if ticket["for_sale"]:
        db.close()
        return jsonify({"error": "Cancel resale listing first"}), 400

    db.execute("UPDATE tickets SET owner_id = ? WHERE id = ?", (to_user_id, ticket_id))
    db.commit()
    db.close()
    return jsonify({"message": "Ticket transferred"})


@app.route("/api/tickets/<int:ticket_id>/list-resale", methods=["POST"])
def list_resale(ticket_id):
    data = request.json
    user_id = data.get("user_id")
    price = float(data.get("price", 0))

    db = get_db()
    ticket = db.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not ticket:
        db.close()
        return jsonify({"error": "Ticket not found"}), 404
    if ticket["owner_id"] != user_id:
        db.close()
        return jsonify({"error": "You do not own this ticket"}), 403
    if ticket["for_sale"]:
        db.close()
        return jsonify({"error": "Already listed for resale"}), 400
    if price <= 0:
        db.close()
        return jsonify({"error": "Price must be greater than 0"}), 400

    db.execute("UPDATE tickets SET for_sale = 1, resale_price = ? WHERE id = ?", (price, ticket_id))
    db.commit()
    db.close()
    return jsonify({"message": f"Listed for resale at ${price:.2f}"})


@app.route("/api/tickets/<int:ticket_id>/cancel-resale", methods=["POST"])
def cancel_resale(ticket_id):
    data = request.json
    user_id = data.get("user_id")

    db = get_db()
    ticket = db.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not ticket:
        db.close()
        return jsonify({"error": "Ticket not found"}), 404
    if ticket["owner_id"] != user_id:
        db.close()
        return jsonify({"error": "You do not own this ticket"}), 403

    db.execute("UPDATE tickets SET for_sale = 0, resale_price = 0 WHERE id = ?", (ticket_id,))
    db.commit()
    db.close()
    return jsonify({"message": "Resale listing cancelled"})


@app.route("/api/marketplace", methods=["GET"])
def marketplace():
    db = get_db()
    tickets = [dict(row) for row in db.execute("""
        SELECT t.id, e.name as event_name, t.resale_price, u.username as seller, t.owner_id
        FROM tickets t
        JOIN events e ON t.event_id = e.id
        JOIN users u ON t.owner_id = u.id
        WHERE t.for_sale = 1
    """).fetchall()]
    db.close()
    return jsonify(tickets)


@app.route("/api/tickets/<int:ticket_id>/buy-resale", methods=["POST"])
def buy_resale(ticket_id):
    data = request.json
    user_id = data.get("user_id")

    db = get_db()
    ticket = db.execute("SELECT * FROM tickets WHERE id = ?", (ticket_id,)).fetchone()
    if not ticket:
        db.close()
        return jsonify({"error": "Ticket not found"}), 404
    if not ticket["for_sale"]:
        db.close()
        return jsonify({"error": "Ticket is not for sale"}), 400
    if ticket["owner_id"] == user_id:
        db.close()
        return jsonify({"error": "You already own this ticket"}), 400

    db.execute(
        "UPDATE tickets SET owner_id = ?, for_sale = 0, resale_price = 0 WHERE id = ?",
        (user_id, ticket_id),
    )
    db.commit()
    db.close()
    return jsonify({"message": "Ticket purchased from resale marketplace"})


if __name__ == "__main__":
    app.run(debug=True, port=5000)
