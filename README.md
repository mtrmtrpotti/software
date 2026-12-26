# SCAN IT — React + Tailwind + Neon PostgreSQL

## Stack
- React + Vite + Tailwind CSS v4
- Express API
- Neon PostgreSQL + Prisma
- JWT authentication + bcrypt
- QR code generation

## 1. Install
```bash
npm install
npm install --prefix server
npm install --prefix client
```

## 2. Configure Neon
Create a Neon project and copy its connection string.
Create `server/.env` from `server/.env.example`:
```env
DATABASE_URL="postgresql://USER:PASSWORD@HOST/DB?sslmode=require"
JWT_SECRET="replace-with-a-long-random-secret"
CLIENT_URL="http://localhost:5173"
PORT=5000
```
Never put the Neon connection string in the React `client` folder or any `VITE_` variable.

## 3. Create tables
```bash
npm run db:generate --prefix server
npm run db:migrate --prefix server
```
When prompted for a migration name, use `init`.

## 4. Run
```bash
npm run dev
```
Frontend: http://localhost:5173  
API: http://localhost:5000/api/health

## Included
- Landing page
- Shop owner registration and login
- JWT-protected dashboard
- Shop profile + unique public QR check-in URL
- Record completed sale
- Customers and visits lists
- Public QR check-in with one star per shop/customer/day
- Separate loyalty and marketing consent fields

## Important before production
This is a functional starter, not a production-certified deployment. Add email/phone verification, rate limiting, robust input validation, database backup, privacy/retention policy, and review Prisma migrations and authorization. WhatsApp automation is intentionally not enabled yet; it requires an approved WhatsApp Business Platform setup, server-side secrets, approved templates, a durable job queue and opt-out checks. Do not send marketing messages without explicit consent.
