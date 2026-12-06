# Admin Database Guide (Neon SQL Cheat Sheet)

This guide covers common day-to-day admin tasks directly in **Neon Postgres** (until a dedicated `/admin` UI is built).

## Where to Run These Queries

1. Open the [Neon Console](https://console.neon.tech) and select project **`<your-neon-project-id>`** (`main` branch).
2. Open **SQL Editor** in the left sidebar.
3. Paste any query below, replace the placeholder email/search term, and click **Run**.

> **Tip:** Always run a `SELECT` query first to double-check the exact user row before running an `UPDATE`.

---

## Roles vs. Plans

| Column | Allowed Values | Purpose |
| --- | --- | --- |
| `users.role` | `'user'` (default), `'admin'` | Staff/owner privilege. `'admin'` automatically unlocks all Pro features (even if `plan = 'free'`). |
| `users.plan` | `'free'` (default), `'pro'` | Subscription/membership tier for paying or gifted Pro members. |

---

## 1. Search for Users

### List all users (newest first)
```sql
SELECT id, name, display_name, email, plan, role, created_at
FROM users
ORDER BY created_at DESC
LIMIT 50;
```

### Search by email, name, or display name (case-insensitive)
```sql
SELECT id, name, display_name, email, plan, role, created_at
FROM users
WHERE email ILIKE '%search-term%'
   OR name ILIKE '%search-term%'
   OR display_name ILIKE '%search-term%'
ORDER BY created_at DESC;
```

### List everyone with elevated access (`admin` or `pro`)
```sql
SELECT id, display_name, email, plan, role, updated_at
FROM users
WHERE role = 'admin' OR plan = 'pro'
ORDER BY role ASC, updated_at DESC;
```

---

## 2. Grant or Revoke Admin Access

### Make a user an Admin
```sql
UPDATE users
SET role = 'admin', updated_at = NOW()
WHERE email = 'someone@example.com'
RETURNING id, display_name, email, plan, role;
```

### Remove Admin access (back to normal user)
```sql
UPDATE users
SET role = 'user', updated_at = NOW()
WHERE email = 'someone@example.com'
RETURNING id, display_name, email, plan, role;
```

---

## 3. Grant or Revoke Premium (`pro`) Plan

### Upgrade a user to Pro
```sql
UPDATE users
SET plan = 'pro', updated_at = NOW()
WHERE email = 'member@example.com'
RETURNING id, display_name, email, plan, role;
```

### Downgrade a user back to Free
```sql
UPDATE users
SET plan = 'free', updated_at = NOW()
WHERE email = 'member@example.com'
RETURNING id, display_name, email, plan, role;
```

---

## 4. Refreshing Active Sessions

Because `/api/preferences` and `/api/profile` always read `plan` and `role` directly from Postgres on every request, changes take effect immediately on the next page refresh—no sign-out required.
