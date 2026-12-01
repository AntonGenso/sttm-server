const jwt = require("jsonwebtoken");

const JWT_SECRET = process.env.JWT_SECRET || "dev-secret-change-me";
// Short-lived on purpose: the access token is a cache of the user's roles, and
// /auth/refresh re-reads roles from the DB every time it mints a new one. Keep
// this small so a role change (e.g. granting a teacher) takes effect quickly.
const JWT_EXPIRES_IN = process.env.JWT_ACCESS_EXPIRES_IN || "15m";

/** Access token for an auth user (`{ id, name, roles }`). */
const signToken = (user) =>
  jwt.sign(
    { sub: user.id, name: user.name, roles: user.roles ?? [] },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES_IN },
  );

module.exports = { signToken };
