
require("dotenv").config();

const express = require("express");
const path = require("path");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const helmet = require("helmet");
const cors = require("cors");
const rateLimit = require("express-rate-limit");
const db = require("./db");
const { requireAuth, requireRole } = require("./auth");
if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error("JWT_SECRET must contain at least 32 characters.");
  process.exit(1);
}
const app = express();
app.use(helmet());
app.use(cors({
  origin: process.env.CORS_ORIGIN || "http://localhost:3000"
}));
app.use(express.json({ limit: "1mb" }));
app.use(express.static(path.join(__dirname, "..", "public")));
app.use("/api/auth", rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 30
}));
const defaultHospital = db.prepare(`
  SELECT id
  FROM hospitals
  WHERE hospital_code = ?
`).get("CARESUITE-DEMO");

if (!defaultHospital) {
  console.error("Default hospital not found.");
  process.exit(1);
}

const defaultHospitalId = defaultHospital.id;
const userCount = db.prepare(`
  SELECT COUNT(*) AS count
  FROM users
  WHERE hospital_id = ?
`).get(defaultHospitalId).count;

if (userCount === 0) {
  const email = String(process.env.ADMIN_EMAIL || "").trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password || password.length < 12) {
    console.error("Set ADMIN_EMAIL and ADMIN_PASSWORD in .env.");
    process.exit(1);
  }

  db.prepare(`
    INSERT INTO users
      (name, email, password_hash, role, hospital_id)
    VALUES (?, ?, ?, ?, ?)
  `).run(
    process.env.ADMIN_NAME || "Administrator",
    email,
    bcrypt.hashSync(password, 12),
    "admin",
    defaultHospitalId
  );

  console.log("Initial hospital administrator created.");
}

app.get("/api/health", (req, res) => {
  res.json({ status: "ok" });
});
app.post("/api/auth/login", (req, res) => {
  try {
    const { email, password } = req.body || {};

    if (!email || !password) {
      return res.status(400).json({
        error: "Email and password are required"
      });
    }

    const cleanEmail = String(email).trim().toLowerCase();

    const user = db.prepare(`
      SELECT
        id,
        name,
        email,
        password_hash,
        role,
        hospital_id,
        is_active
      FROM users
      WHERE email = ?
    `).get(cleanEmail);

    if (!user || !bcrypt.compareSync(String(password), user.password_hash)) {
      return res.status(401).json({
        error: "Incorrect email or password"
      });
    }

    if (user.is_active !== 1 || !user.hospital_id) {
      return res.status(403).json({
        error: "Account inactive or not linked to a hospital"
      });
    }

    const hospital = db.prepare(`
      SELECT id, name, status
      FROM hospitals
      WHERE id = ?
    `).get(user.hospital_id);

    if (!hospital || hospital.status !== "active") {
      return res.status(403).json({
        error: "Hospital account is inactive"
      });
    }

    const token = jwt.sign(
      { id: user.id },
      process.env.JWT_SECRET,
      { expiresIn: "8h" }
    );

    res.json({
      token,
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        hospital_id: user.hospital_id,
        hospital_name: hospital.name
      }
    });

  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Login failed" });
  }
});
app.use("/api", requireAuth);
app.get("/api/auth/me", (req, res) => {
  res.json({
    user: {
      id: req.user.id,
      name: req.user.name,
      email: req.user.email,
      role: req.user.role,
      hospital_id: req.user.hospital_id,
      department_id: req.user.department_id,
      doctor_id: req.user.doctor_id
    },
    hospital: req.hospital
  });
});
const allowedRoles = [
  "receptionist",
  "doctor",
  "pharmacy",
  "lab"
];

app.get("/api/users", requireRole("admin"), (req, res) => {
  const users = db.prepare(`
    SELECT
      id,
      name,
      email,
      role,
      department_id,
      doctor_id,
      is_active,
      created_at
    FROM users
    WHERE hospital_id = ?
    ORDER BY id DESC
  `).all(req.user.hospital_id);

  res.json({ data: users });
});

app.post("/api/users", requireRole("admin"), (req, res) => {
  try {
    const {
      name,
      email,
      password,
      role,
      department_id,
      doctor_id
    } = req.body || {};

    if (!name || !email || !password || !role) {
      return res.status(400).json({
        error: "Name, email, password and role are required"
      });
    }

    const cleanName = String(name).trim();
    const cleanEmail = String(email).trim().toLowerCase();
    const cleanRole = String(role).trim().toLowerCase();

    if (!cleanName || cleanName.length > 100) {
      return res.status(400).json({
        error: "Invalid employee name"
      });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return res.status(400).json({
        error: "Invalid email address"
      });
    }

    if (String(password).length < 12) {
      return res.status(400).json({
        error: "Password must contain at least 12 characters"
      });
    }

    if (!allowedRoles.includes(cleanRole)) {
      return res.status(400).json({
        error: "Invalid employee role"
      });
    }

    const existing = db.prepare(`
      SELECT id
      FROM users
      WHERE email = ?
    `).get(cleanEmail);

    if (existing) {
      return res.status(409).json({
        error: "This email is already registered"
      });
    }

    let linkedDoctorId = null;
    let departmentId = null;

    if (cleanRole === "doctor") {
      linkedDoctorId = Number(doctor_id);

      if (!Number.isInteger(linkedDoctorId) || linkedDoctorId <= 0) {
        return res.status(400).json({
          error: "A valid doctor profile is required"
        });
      }

      const doctor = db.prepare(`
        SELECT id
        FROM doctors
        WHERE id = ? AND hospital_id = ?
      `).get(linkedDoctorId, req.user.hospital_id);

      if (!doctor) {
        return res.status(400).json({
          error: "Doctor profile not found in this hospital"
        });
      }

      const linkedUser = db.prepare(`
        SELECT id
        FROM users
        WHERE doctor_id = ?
          AND hospital_id = ?
          AND is_active = 1
      `).get(linkedDoctorId, req.user.hospital_id);

      if (linkedUser) {
        return res.status(409).json({
          error: "This doctor already has an active login account"
        });
      }
    }

    if (
      department_id !== undefined &&
      department_id !== null &&
      department_id !== ""
    ) {
      departmentId = Number(department_id);

      if (!Number.isInteger(departmentId) || departmentId <= 0) {
        return res.status(400).json({
          error: "Invalid department"
        });
      }

      const department = db.prepare(`
        SELECT id
        FROM departments
        WHERE id = ? AND hospital_id = ?
      `).get(departmentId, req.user.hospital_id);

      if (!department) {
        return res.status(400).json({
          error: "Department not found in this hospital"
        });
      }
    }

    const passwordHash = bcrypt.hashSync(String(password), 12);

    const result = db.prepare(`
      INSERT INTO users (
        name,
        email,
        password_hash,
        role,
        department_id,
        doctor_id,
        hospital_id
      )
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      cleanName,
      cleanEmail,
      passwordHash,
      cleanRole,
      departmentId,
      linkedDoctorId,
      req.user.hospital_id
    );

    res.status(201).json({
      message: "Employee account created successfully",
      user: {
        id: Number(result.lastInsertRowid),
        name: cleanName,
        email: cleanEmail,
        role: cleanRole,
        department_id: departmentId,
        doctor_id: linkedDoctorId,
        hospital_id: req.user.hospital_id
      }
    });

  } catch (err) {
    console.error("User creation error:", err.message);

    res.status(500).json({
      error: "Unable to create employee account"
    });
  }
});
app.patch("/api/users/:id/status", requireRole("admin"), (req, res) => {
  const id = Number(req.params.id);
  const isActive = req.body?.is_active;

  if (!Number.isInteger(id) || ![0, 1].includes(isActive)) {
    return res.status(400).json({
      error: "Invalid user ID or account status"
    });
  }

  if (id === req.user.id && isActive === 0) {
    return res.status(400).json({
      error: "You cannot deactivate your own account"
    });
  }

  const result = db.prepare(`
    UPDATE users
    SET is_active = ?
    WHERE id = ? AND hospital_id = ?
  `).run(isActive, id, req.user.hospital_id);

  if (!result.changes) {
    return res.status(404).json({
      error: "Employee not found"
    });
  }

  res.json({
    message: "Employee account status updated"
  });
});
const resources = {
  patients: {
    table: "patients",
    code: "patient_code",
    prefix: "PT",
    fields: ["name", "age", "gender", "phone", "blood", "status"],
    required: ["name"],
    permissions: {
      receptionist: ["GET", "POST", "PUT"],
      doctor: ["GET"]
    }
  },

  doctors: {
    table: "doctors",
    code: "doctor_code",
    prefix: "DR",
    fields: ["name", "specialty", "phone", "fee"],
    required: ["name", "specialty"],
    permissions: {
      receptionist: ["GET"]
    }
  },

  appointments: {
    table: "appointments",
    code: "appointment_code",
    prefix: "AP",
    fields: ["patient", "doctor", "date", "time", "status"],
    required: ["patient", "doctor", "date", "time"],
    permissions: {
      receptionist: ["GET", "POST", "PUT"],
      doctor: ["GET"]
    }
  },

  bills: {
    table: "bills",
    code: "bill_code",
    prefix: "BL",
    fields: ["patient", "date", "amount", "paid", "status"],
    required: ["patient", "date", "amount"],
    permissions: {}
  },

  beds: {
    table: "beds",
    code: "bed_code",
    prefix: "BED",
    fields: ["ward", "type", "status"],
    required: ["ward", "type"],
    permissions: {}
  },

  pharmacy: {
    table: "pharmacy",
    code: "medicine_code",
    prefix: "MED",
    fields: ["name", "stock", "price", "expiry"],
    required: ["name"],
    permissions: {
      pharmacy: ["GET", "POST", "PUT"]
    }
  },

  lab: {
    table: "lab",
    code: "lab_code",
    prefix: "LAB",
    fields: ["patient", "test", "date", "status"],
    required: ["patient", "test", "date"],
    permissions: {
      receptionist: ["GET"],
      doctor: ["GET"],
      lab: ["GET", "POST", "PUT"]
    }
  }
};

const numeric = new Set([
  "age",
  "fee",
  "amount",
  "paid",
  "stock",
  "price"
]);
function canAccess(resource, role, method) {
  if (role === "admin") return true;

  const permissions = resource.permissions[role] || [];

  return permissions.includes(method);
}

function ensureAccess(resource, method) {
  return (req, res, next) => {
    if (!canAccess(resource, req.user.role, method)) {
      return res.status(403).json({
        error: "You do not have permission to access this resource"
      });
    }

    next();
  };
}
function cleanInput(resource, body) {
  const out = {};

  for (const field of resource.fields) {
    if (body[field] !== undefined) {
      let value = body[field];

      if (numeric.has(field)) {
        value = Number(value);

        if (!Number.isFinite(value) || value < 0) {
          throw new Error(`Invalid ${field}`);
        }
      } else {
        value = String(value).trim();
      }

      out[field] = value;
    }
  }

  for (const field of resource.required) {
    if (out[field] === undefined || out[field] === "") {
      throw new Error(`${field} is required`);
    }
  }

  if (resource === resources.bills && out.amount !== undefined) {
    const paid = out.paid === undefined ? 0 : out.paid;

    if (paid > out.amount) {
      throw new Error("Paid amount cannot exceed bill amount");
    }

    out.status =
      paid === out.amount
        ? "Paid"
        : paid > 0
          ? "Part-paid"
          : "Unpaid";
  }

  return out;
}

function getAssignedPatientNames(req) {
  if (!req.user.doctor_id) return [];

  return db.prepare(`
    SELECT p.name
    FROM patient_assignments pa
    INNER JOIN patients p ON p.id = pa.patient_id
    WHERE pa.doctor_id = ?
      AND pa.hospital_id = ?
      AND p.hospital_id = ?
  `).all(
    req.user.doctor_id,
    req.user.hospital_id,
    req.user.hospital_id
  ).map(row => row.name);
}

app.get("/api/dashboard", (req, res) => {
  const hospitalId = req.user.hospital_id;
  const role = req.user.role;

  const count = (table, extra = "", params = []) => {
    return db.prepare(`
      SELECT COUNT(*) AS n
      FROM ${table}
      WHERE hospital_id = ? ${extra}
    `).get(hospitalId, ...params).n;
  };

  if (role === "admin") {
    const due = db.prepare(`
      SELECT COALESCE(SUM(amount - paid), 0) AS n
      FROM bills
      WHERE hospital_id = ?
    `).get(hospitalId).n;

    res.json({
      patients: count("patients"),
      doctors: count("doctors"),
      appointments: count("appointments"),
      bedsAvailable: count("beds", "AND status = 'Available'"),
      outstanding: due
    });

    return;
  }

  if (role === "receptionist") {
    res.json({
      patients: count("patients"),
      doctors: count("doctors"),
      appointments: count("appointments"),
      labReports: count("lab")
    });

    return;
  }

  if (role === "doctor") {
    const patients = getAssignedPatientNames(req);

    res.json({
      patients: patients.length,
      appointments: patients.length
        ? db.prepare(`
            SELECT COUNT(*) AS n
            FROM appointments
            WHERE hospital_id = ?
              AND doctor = (
                SELECT name FROM doctors
                WHERE id = ? AND hospital_id = ?
              )
              AND patient IN (${patients.map(() => "?").join(",")})
          `).get(
            hospitalId,
            req.user.doctor_id,
            hospitalId,
            ...patients
          ).n
        : 0
    });

    return;
  }

  if (role === "pharmacy") {
    res.json({
      medicines: count("pharmacy")
    });

    return;
  }

  if (role === "lab") {
    res.json({
      labReports: count("lab")
    });

    return;
  }

  res.status(403).json({
    error: "Dashboard access denied"
  });
});

// ======================================
// HOSPITAL-WISE RESOURCE APIs
// ======================================

for (const [key, resource] of Object.entries(resources)) {

  // READ
  app.get(
    `/api/${key}`,
    ensureAccess(resource, "GET"),
    (req, res) => {
      const hospitalId = req.user.hospital_id;
      const role = req.user.role;

      let rows;

      if (key === "patients" && role === "doctor") {
        if (!req.user.doctor_id) {
          return res.json({ data: [] });
        }

        rows = db.prepare(`
          SELECT p.*
          FROM patients p
          INNER JOIN patient_assignments pa
            ON pa.patient_id = p.id
          WHERE p.hospital_id = ?
            AND pa.hospital_id = ?
            AND pa.doctor_id = ?
          ORDER BY p.id DESC
        `).all(
          hospitalId,
          hospitalId,
          req.user.doctor_id
        );

      } else if (key === "appointments" && role === "doctor") {
        const patients = getAssignedPatientNames(req);

        if (!req.user.doctor_id || !patients.length) {
          return res.json({ data: [] });
        }

        const doctor = db.prepare(`
          SELECT name
          FROM doctors
          WHERE id = ? AND hospital_id = ?
        `).get(req.user.doctor_id, hospitalId);

        if (!doctor) {
          return res.json({ data: [] });
        }

        rows = db.prepare(`
          SELECT *
          FROM appointments
          WHERE hospital_id = ?
            AND doctor = ?
            AND patient IN (${patients.map(() => "?").join(",")})
          ORDER BY id DESC
        `).all(hospitalId, doctor.name, ...patients);

      } else if (key === "lab" && role === "doctor") {
        const patients = getAssignedPatientNames(req);

        if (!patients.length) {
          return res.json({ data: [] });
        }

        rows = db.prepare(`
          SELECT id, lab_code, patient, test, date, status, created_at
          FROM lab
          WHERE hospital_id = ?
            AND patient IN (${patients.map(() => "?").join(",")})
          ORDER BY id DESC
        `).all(hospitalId, ...patients);

      } else if (key === "lab" && role === "receptionist") {
        rows = db.prepare(`
          SELECT id, lab_code, patient, test, date, status, created_at
          FROM lab
          WHERE hospital_id = ?
          ORDER BY id DESC
        `).all(hospitalId);
         } else if (key === "patients" && role === "receptionist") {
  rows = db.prepare(`
    SELECT id, patient_code, name, age, gender, phone, blood, status
    FROM patients
    WHERE hospital_id = ?
    ORDER BY id DESC
  `).all(hospitalId);                 
      } else {
        rows = db.prepare(`
          SELECT *
          FROM ${resource.table}
          WHERE hospital_id = ?
          ORDER BY id DESC
        `).all(hospitalId);
      }

      res.json({ data: rows });
    }
  );

  // CREATE
  app.post(
    `/api/${key}`,
    ensureAccess(resource, "POST"),
    (req, res) => {
      try {
        const data = cleanInput(resource, req.body || {});

        const columns = [
          resource.code,
          ...Object.keys(data),
          "hospital_id"
        ];

        const values = [
          `${resource.prefix}-${Date.now()}`,
          ...Object.values(data),
          req.user.hospital_id
        ];

        const placeholders = columns.map(() => "?").join(",");

        const result = db.prepare(`
          INSERT INTO ${resource.table}
            (${columns.join(",")})
          VALUES (${placeholders})
        `).run(...values);

        let row;

if (key === "patients" && req.user.role === "receptionist") {
  row = db.prepare(`
    SELECT id, patient_code, name, age, gender, phone, blood, status
    FROM patients
    WHERE id = ? AND hospital_id = ?
  `).get(id, req.user.hospital_id);
} else {
  row = db.prepare(`
    SELECT *
    FROM ${resource.table}
    WHERE id = ? AND hospital_id = ?
  `).get(id, req.user.hospital_id);
}

        res.status(201).json({ data: row });

      } catch (err) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // UPDATE
  app.put(
    `/api/${key}/:id`,
    ensureAccess(resource, "PUT"),
    (req, res) => {
      try {
        const id = Number(req.params.id);

        if (!Number.isInteger(id) || id <= 0) {
          return res.status(400).json({
            error: "Invalid record ID"
          });
        }

        const data = cleanInput(resource, req.body || {});
        const columns = Object.keys(data);

        if (!columns.length) {
          return res.status(400).json({
            error: "No fields supplied"
          });
        }

        const result = db.prepare(`
          UPDATE ${resource.table}
          SET ${columns.map(c => `${c} = ?`).join(",")}
          WHERE id = ? AND hospital_id = ?
        `).run(
          ...columns.map(c => data[c]),
          id,
          req.user.hospital_id
        );

        if (!result.changes) {
          return res.status(404).json({
            error: "Record not found"
          });
        }

        let row;

if (key === "patients" && req.user.role === "receptionist") {
  row = db.prepare(`
    SELECT id, patient_code, name, age, gender, phone, blood, status
    FROM patients
    WHERE id = ? AND hospital_id = ?
  `).get(id, req.user.hospital_id);
} else {
  row = db.prepare(`
    SELECT *
    FROM ${resource.table}
    WHERE id = ? AND hospital_id = ?
  `).get(id, req.user.hospital_id);
}

        res.json({ data: row });

      } catch (err) {
        res.status(400).json({ error: err.message });
      }
    }
  );

  // DELETE - ADMIN ONLY
  app.delete(
    `/api/${key}/:id`,
    requireRole("admin"),
    (req, res) => {
      const id = Number(req.params.id);

      if (!Number.isInteger(id) || id <= 0) {
        return res.status(400).json({
          error: "Invalid record ID"
        });
      }

      const result = db.prepare(`
        DELETE FROM ${resource.table}
        WHERE id = ? AND hospital_id = ?
      `).run(id, req.user.hospital_id);

      if (!result.changes) {
        return res.status(404).json({
          error: "Record not found"
        });
      }

      res.status(204).end();
    }
  );
}

// ======================================
// ADMIN: ASSIGN PATIENT TO DOCTOR
// ======================================

app.post(
  "/api/patients/:id/assign-doctor",
  requireRole("admin"),
  (req, res) => {
    try {
      const patientId = Number(req.params.id);
      const doctorId = Number(req.body?.doctor_id);

      if (
        !Number.isInteger(patientId) ||
        patientId <= 0 ||
        !Number.isInteger(doctorId) ||
        doctorId <= 0
      ) {
        return res.status(400).json({
          error: "Valid patient ID and doctor ID are required"
        });
      }

      const hospitalId = req.user.hospital_id;

      const patient = db.prepare(`
        SELECT id
        FROM patients
        WHERE id = ? AND hospital_id = ?
      `).get(patientId, hospitalId);

      const doctor = db.prepare(`
        SELECT id
        FROM doctors
        WHERE id = ? AND hospital_id = ?
      `).get(doctorId, hospitalId);

      if (!patient || !doctor) {
        return res.status(404).json({
          error: "Patient or doctor not found in this hospital"
        });
      }

      db.prepare(`
        INSERT OR IGNORE INTO patient_assignments
          (patient_id, doctor_id, assigned_by, hospital_id)
        VALUES (?, ?, ?, ?)
      `).run(
        patientId,
        doctorId,
        req.user.id,
        hospitalId
      );

      res.json({
        message: "Patient assigned to doctor successfully"
      });

    } catch (err) {
      console.error("Patient assignment error:", err.message);

      res.status(500).json({
        error: "Unable to assign patient"
      });
    }
  }
);

// ======================================
// FRONTEND FALLBACK
// ======================================

app.get(/.*/, (req, res) => {
  res.sendFile(
    path.join(__dirname, "..", "public", "index.html")
  );
});

// ======================================
// SERVER START
// ======================================

const port = Number(process.env.PORT || 3000);

app.listen(port, () => {
  console.log(`CareSuite HMS running at http://localhost:${port}`);
});
