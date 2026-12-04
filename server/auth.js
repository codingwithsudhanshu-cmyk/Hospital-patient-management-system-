
const jwt = require("jsonwebtoken");
const db = require("./db");
function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";

  const token = header.startsWith("Bearer ")
    ? header.slice(7)
    : null;

  if (!token) {
    return res.status(401).json({
      error: "Authentication required"
    });
  }

  try {
    const decoded = jwt.verify(
      token,
      process.env.JWT_SECRET
    );

    if (!decoded.id) {
      return res.status(401).json({
        error: "Invalid session"
      });
    }

    // Always verify the user from database
    const user = db.prepare(`
      SELECT
        id,
        name,
        email,
        role,
        department_id,
        doctor_id,
        hospital_id,
        is_active
      FROM users
      WHERE id = ?
    `).get(decoded.id);

    if (!user || user.is_active !== 1) {
      return res.status(401).json({
        error: "Account inactive or not found"
      });
    }

    // Verify hospital
    if (!user.hospital_id) {
      return res.status(403).json({
        error: "User is not linked to a hospital"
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

    // Attach verified user and hospital to request
    req.user = user;
    req.hospital = hospital;

    next();

  } catch (err) {
    return res.status(401).json({
      error: "Invalid or expired session"
    });
  }
}
function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({
        error: "You do not have permission to access this resource"
      });
    }

    next();
  };
}
module.exports = {
  requireAuth,
  requireRole
};
