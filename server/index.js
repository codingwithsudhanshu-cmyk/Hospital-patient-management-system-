require("dotenv").config();
const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const db = require("./db");
const { requireAuth } = require("./auth");

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("Set JWT_SECRET in .env to a random secret of at least 32 characters.");
  process.exit(1);
}

const app = express();
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || "http://localhost:3000" }));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));
app.use("/api/auth", rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }));

// Create the first administrator from environment variables if no user exists.
const userCount = db.prepare("SELECT COUNT(*) AS count FROM users").get().count;
if (userCount === 0) {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;
  if (!email || !password || password.length < 12) {
    console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD (minimum 12 characters) in .env");
    process.exit(1);
  }
  db.prepare("INSERT INTO users (name,email,password_hash,role) VALUES (?,?,?,?)")
    .run(process.env.ADMIN_NAME || "Administrator", email.toLowerCase(), bcrypt.hashSync(password, 12), "admin");
  console.log(`Initial administrator created: ${email}`);
}

app.post("/api/auth/login", (req, res) => {
  const { email, password } = req.body || {};
  if (!email || !password) return res.status(400).json({ error: "Email and password are required" });
  const user = db.prepare("SELECT * FROM users WHERE email = ?").get(String(email).toLowerCase());
  if (!user || !bcrypt.compareSync(password, user.password_hash)) {
    return res.status(401).json({ error: "Incorrect email or password" });
  }
  const token = jwt.sign({ id: user.id, name: user.name, role: user.role }, process.env.JWT_SECRET, { expiresIn: "8h" });
  res.json({ token, user: { id: user.id, name: user.name, email: user.email, role: user.role } });
});

app.get("/api/auth/me", requireAuth, (req, res) => {
  const user = db.prepare("SELECT id,name,email,role FROM users WHERE id=?").get(req.user.id);
  res.json({ user });
});

const resources = {
  patients: { table: "patients", code: "patient_code", prefix: "PT", fields: ["name","age","gender","phone","blood","status"], required: ["name"] },
  doctors: { table: "doctors", code: "doctor_code", prefix: "DR", fields: ["name","specialty","phone","fee"], required: ["name","specialty"] },
  appointments: { table: "appointments", code: "appointment_code", prefix: "AP", fields: ["patient","doctor","date","time","status"], required: ["patient","doctor","date","time"] },
  bills: { table: "bills", code: "bill_code", prefix: "BL", fields: ["patient","date","amount","paid","status"], required: ["patient","date","amount"] },
  beds: { table: "beds", code: "bed_code", prefix: "BED", fields: ["ward","type","status"], required: ["ward","type"] },
  pharmacy: { table: "pharmacy", code: "medicine_code", prefix: "MED", fields: ["name","stock","price","expiry"], required: ["name"] },
  lab: { table: "lab", code: "lab_code", prefix: "LAB", fields: ["patient","test","date","status"], required: ["patient","test","date"] }
};
const numeric = new Set(["age","fee","amount","paid","stock","price"]);

function cleanInput(resource, body) {
  const out = {};
  for (const field of resource.fields) {
    if (body[field] !== undefined) {
      let value = body[field];
      if (numeric.has(field)) {
        value = Number(value);
        if (!Number.isFinite(value) || value < 0) throw new Error(`Invalid ${field}`);
      } else {
        value = String(value).trim();
      }
      out[field] = value;
    }
  }
  for (const field of resource.required) {
    if (out[field] === undefined || out[field] === "") throw new Error(`${field} is required`);
  }
  if (resource === resources.bills && out.amount !== undefined) {
    const paid = out.paid === undefined ? 0 : out.paid;
    if (paid > out.amount) throw new Error("Paid amount cannot exceed bill amount");
    out.status = paid === out.amount ? "Paid" : paid > 0 ? "Part-paid" : "Unpaid";
  }
  return out;
}

app.use("/api", requireAuth);
app.get("/api/dashboard", (req, res) => {
  const count = table => db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n;
  const due = db.prepare("SELECT COALESCE(SUM(amount-paid),0) AS n FROM bills").get().n;
  const availableBeds = db.prepare("SELECT COUNT(*) AS n FROM beds WHERE status='Available'").get().n;
  res.json({
    patients: count("patients"), doctors: count("doctors"),
    appointments: count("appointments"), bedsAvailable: availableBeds,
    outstanding: due
  });
});

for (const [key, resource] of Object.entries(resources)) {
  app.get(`/api/${key}`, (req, res) => {
    const rows = db.prepare(`SELECT * FROM ${resource.table} ORDER BY id DESC`).all();
    res.json({ data: rows });
  });

  app.post(`/api/${key}`, (req, res) => {
    try {
      const data = cleanInput(resource, req.body || {});
      const columns = [resource.code, ...Object.keys(data)];
      const values = [`${resource.prefix}-${Date.now()}`, ...Object.values(data)];
      const placeholders = columns.map(() => "?").join(",");
      const result = db.prepare(`INSERT INTO ${resource.table} (${columns.join(",")}) VALUES (${placeholders})`).run(...values);
      const row = db.prepare(`SELECT * FROM ${resource.table} WHERE id=?`).get(result.lastInsertRowid);
      res.status(201).json({ data: row });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.put(`/api/${key}/:id`, (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id)) return res.status(400).json({ error: "Invalid record ID" });
      const data = cleanInput(resource, req.body || {});
      const columns = Object.keys(data);
      if (!columns.length) return res.status(400).json({ error: "No fields supplied" });
      const result = db.prepare(`UPDATE ${resource.table} SET ${columns.map(c => `${c}=?`).join(",")} WHERE id=?`)
        .run(...columns.map(c => data[c]), id);
      if (!result.changes) return res.status(404).json({ error: "Record not found" });
      res.json({ data: db.prepare(`SELECT * FROM ${resource.table} WHERE id=?`).get(id) });
    } catch (err) { res.status(400).json({ error: err.message }); }
  });

  app.delete(`/api/${key}/:id`, (req, res) => {
    const result = db.prepare(`DELETE FROM ${resource.table} WHERE id=?`).run(Number(req.params.id));
    if (!result.changes) return res.status(404).json({ error: "Record not found" });
    res.status(204).end();
  });
}

app.get("/api/health", (req, res) => res.json({ status: "ok" }));
app.get("*", (req, res) => res.sendFile(path.join(__dirname, "..", "public", "index.html")));

const port = Number(process.env.PORT || 3000);
app.listen(port, () => console.log(`CareSuite HMS running at http://localhost:${port}`));
