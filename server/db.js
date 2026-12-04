
const fs = require("fs");
const path = require("path");
const { DatabaseSync } = require("node:sqlite");
require("dotenv").config();
const dbFile = process.env.DATABASE_FILE || "./data/caresuite.sqlite";
const absolute = path.resolve(dbFile);

fs.mkdirSync(path.dirname(absolute), { recursive: true });

const db = new DatabaseSync(absolute);

db.exec("PRAGMA journal_mode = WAL;");
db.exec("PRAGMA foreign_keys = ON;");
db.exec(`
CREATE TABLE IF NOT EXISTS hospitals (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  hospital_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  contact_email TEXT,
  phone TEXT,
  address TEXT,
  status TEXT NOT NULL DEFAULT 'active',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'admin',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS departments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS patients (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  age INTEGER,
  gender TEXT,
  phone TEXT,
  blood TEXT,
  status TEXT NOT NULL DEFAULT 'OPD',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS doctors (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  doctor_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  specialty TEXT NOT NULL,
  phone TEXT,
  fee REAL NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS appointments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  appointment_code TEXT NOT NULL UNIQUE,
  patient TEXT NOT NULL,
  doctor TEXT NOT NULL,
  date TEXT NOT NULL,
  time TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Scheduled',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS bills (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bill_code TEXT NOT NULL UNIQUE,
  patient TEXT NOT NULL,
  date TEXT NOT NULL,
  amount REAL NOT NULL DEFAULT 0,
  paid REAL NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'Unpaid',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS beds (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bed_code TEXT NOT NULL UNIQUE,
  ward TEXT NOT NULL,
  type TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Available',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS pharmacy (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  medicine_code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  stock INTEGER NOT NULL DEFAULT 0,
  price REAL NOT NULL DEFAULT 0,
  expiry TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS lab (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  lab_code TEXT NOT NULL UNIQUE,
  patient TEXT NOT NULL,
  test TEXT NOT NULL,
  date TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'Ordered',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS patient_assignments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  patient_id INTEGER NOT NULL,
  doctor_id INTEGER NOT NULL,
  assigned_by INTEGER,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,

  FOREIGN KEY (patient_id) REFERENCES patients(id) ON DELETE CASCADE,
  FOREIGN KEY (doctor_id) REFERENCES doctors(id) ON DELETE CASCADE,
  FOREIGN KEY (assigned_by) REFERENCES users(id) ON DELETE SET NULL,

  UNIQUE(patient_id, doctor_id)
);
`);
function addColumnIfMissing(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();

  const exists = columns.some(col => col.name === column);

  if (!exists) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
addColumnIfMissing("users", "department_id", "INTEGER");
addColumnIfMissing("users", "doctor_id", "INTEGER");
addColumnIfMissing("users", "is_active", "INTEGER NOT NULL DEFAULT 1");

addColumnIfMissing("doctors", "department_id", "INTEGER");
db.exec(`
CREATE INDEX IF NOT EXISTS idx_patient_assignments_doctor
ON patient_assignments(doctor_id);

CREATE INDEX IF NOT EXISTS idx_patient_assignments_patient
ON patient_assignments(patient_id);
`);
// Create default hospital if it does not exist
let defaultHospital = db.prepare(`
  SELECT id
  FROM hospitals
  WHERE hospital_code = ?
`).get("CARESUITE-DEMO");

if (!defaultHospital) {
  const result = db.prepare(`
    INSERT INTO hospitals (hospital_code, name)
    VALUES (?, ?)
  `).run(
    "CARESUITE-DEMO",
    "CareSuite Demo Hospital"
  );

  defaultHospital = {
    id: Number(result.lastInsertRowid)
  };
}

const defaultHospitalId = defaultHospital.id;

// Add hospital_id to all business tables
const hospitalTables = [
  "users",
  "departments",
  "doctors",
  "patients",
  "appointments",
  "bills",
  "beds",
  "pharmacy",
  "lab",
  "patient_assignments"
];

for (const table of hospitalTables) {
  addColumnIfMissing(table, "hospital_id", "INTEGER");
}

// Assign existing records to the default hospital
for (const table of hospitalTables) {
  db.prepare(`
    UPDATE ${table}
    SET hospital_id = ?
    WHERE hospital_id IS NULL
  `).run(defaultHospitalId);
}

// Create hospital-wise indexes
for (const table of hospitalTables) {
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_${table}_hospital
    ON ${table}(hospital_id)
  `);
}
console.log("CareSuite database initialized.");
console.log("Default hospital ID:", defaultHospitalId);

module.exports = db;
