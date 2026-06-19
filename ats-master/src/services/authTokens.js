'use strict';

const jwt = require('jsonwebtoken');

function issueAuthToken(user) {
  return jwt.sign(
    {
      sub: user.id,
      role: user.role,
      status: user.status,
      email: user.email,
    },
    process.env.JWT_SECRET,
    { expiresIn: '8h' }
  );
}

module.exports = { issueAuthToken };
