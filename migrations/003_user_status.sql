-- Migration 003: User status for signup approval flow
-- Run in Supabase SQL editor after 002_password_auth.sql

-- 1. Add status column (pending = awaiting approval, active = approved, suspended = disabled)
ALTER TABLE users ADD COLUMN IF NOT EXISTS
  status TEXT CHECK (status IN ('pending', 'active', 'suspended')) DEFAULT 'active';

-- 2. Existing users are already active — new signups will default to 'pending'
-- (The application sets status='pending' on signup, so DEFAULT 'active' is
--  intentional for users created directly by admins via POST /users)

-- 3. Index for fast pending lookups
CREATE INDEX IF NOT EXISTS idx_users_status ON users(status);
